// The only file that runs git. Reading only: the repository, its log, status, changed files and diffs.
// Every call goes through exec with an argument list, on the space's own machine; --no-optional-locks,
// core.fsmonitor=false, --no-pager, --no-ext-diff and --no-textconv keep reading from changing the repository or
// running anything of it, and every configured filter driver is cleared (clean, smudge, process, required), so
// a repository's own scripts (Git LFS's clean filter among them) never run. A path is always after "--" and
// given as a literal pathspec, so a name is never read as an option. Nothing here writes, fetches, switches or
// installs hooks.
import { exec, readTextFile } from "herdr";
import {
  attachLabels, fileRows, parseBranchRefs, parseDiff, parseForEachRef, parseLog, parseNameStatusZ, parseNumstatZ, parseStatusZ,
  parseWorktrees, reflogTime, repoNameFromRemote, untrackedFilesFromZ,
} from "./git-model.js";
import {
  WRITE_TIMEOUTS, conflictSentence, fetchCommand, isHash, lsRemoteCommand, pathInside, pullCommand, pushCommand, safeName,
  stashApplyCommand, stashDropCommand, stashPushCommand, stashStoreCommand, switchLocalCommand, switchRemoteCommand,
  writeBlocker, writeFailure, writePrefix, writeTimeout,
} from "./git-write-model.js";

const GIT = ["--no-optional-locks", "--no-pager", "-c", "core.fsmonitor=false", "-c", "core.quotePath=false", "-c", "color.ui=false", "-c", "log.showSignature=false"];

/** Time limits in ms. GRACE is how long past Herdr's limit we wait ourselves: Herdr answers at its limit when it
 *  has to stop the child itself, but when the child ended by itself and a program it started still holds its
 *  output open, Herdr's call joins the readers with no limit. At the limit plus GRACE we stop waiting with the
 *  same honest time-out; tests lower these so a held output is proven in milliseconds, never in seconds. */
export const GIT_LIMITS = { read: 15_000, quick: 5_000, status: 20_000, grace: 10_000 };

/** Runs Herdr's exec with an own upper limit: Herdr answers at its limit when it has to stop the child itself,
 *  but when the child ended by itself and a program it started still holds its output open, Herdr's call joins
 *  the readers with no limit. At the limit plus GRACE we stop waiting with the same honest time-out. The timer
 *  is the caller's own (`cx.timer`): the mod runtime has no global setTimeout; when the caller's timer is dead
 *  we fall back to Node's for tests, and when there is none we fail honestly at once instead of hanging. A late
 *  answer of an exec we gave up on is dropped: it can never overwrite anything newer, open a lock, or go
 *  unhandled. */
function ownLimitError(command, upper) {
  const e = new Error(`${command} timed out waiting for its output after ${Math.round(upper / 100) / 10} s: it may have finished and a program it started still holds its output`);
  e.ownLimit = true;
  return e;
}
function afterMs(timer, ms, fn) {
  if (timer && typeof timer.after === "function") {
    try { return timer.after(ms, () => fn()); } catch { /* a dead cx: fall through */ }
  }
  try {
    if (typeof setTimeout === "function") { const t = setTimeout(fn, ms); return { cancel() { try { if (typeof clearTimeout === "function") clearTimeout(t); } catch { /* none */ } } }; } // Node tests only; Herdr throws here
  } catch { /* the Herdr runtime has no setTimeout: handled as no timer below */ }
  return null;
}
function cancelAfter(handle) {
  if (handle == null) return;
  try { if (typeof handle.cancel === "function") handle.cancel(); } catch { /* gone */ }
}
export function boundedExec(command, args, options = {}) {
  const timeout = Number(options?.timeout);
  const limit = Number.isFinite(timeout) && timeout > 0 ? timeout : 30_000;
  const upper = limit + GIT_LIMITS.grace;
  const timer = options?.timer ?? null;
  // The host call takes plain data only: never hand it our timer object (it holds functions).
  const { timer: _timer, ...hostOptions } = options ?? {};
  const answer = exec(command, args, hostOptions);
  answer.catch(() => { /* a late failure after our limit is dropped */ });
  let handle = null;
  const own = new Promise((_, reject) => {
    const fail = () => reject(ownLimitError(command, upper));
    handle = afterMs(timer, upper, fail);
    if (handle == null) fail();
  });
  return Promise.race([answer, own]).finally(() => cancelAfter(handle));
}

/** Whether a host error is a time limit: Herdr's own sentence or our own limit's marker, nothing else. */
const isTimeLimit = (e) => {
  if (e?.ownLimit === true) return true;
  const msg = typeof e === "string" ? e : String(e?.message ?? "");
  return /^git took longer than [0-9.]+ s(?: on .+)? and was stopped$/.test(msg.trim());
};

export const NO_GIT = "Git is not installed here, or not in the PATH. Install git and try again.";
export const NO_REPO = "No repository here. Open a terminal in a project folder, or make one with git init.";
export const UNTRUSTED = "Git does not trust this folder's owner (dubious ownership). Ask your administrator about the folder's owner; Meoworc adds no exception.";
export const TOO_OLD = "Git is too old for this panel. Update git and try again.";
export const NO_FOLDER = "That folder is not there any more.";
export const DIFF_CAP = 8 * 1024 * 1024; // Herdr's exec returns at most 8 MiB; a diff near it is a cut piece.

const base = (p) => String(p).replaceAll("\\", "/").split("/").filter(Boolean).pop() ?? String(p);
const slashPath = (p) => String(p ?? "").replaceAll("\\", "/");
const trimEnd = (p) => slashPath(p).replace(/\/+$/, "");

/** git's own words for a failure, kept short, with credentials gone: in an address everything from // up to the
 *  last @ before the query is removed (even when the password holds a /), and the whole query and fragment
 *  (where tokens such as access_token, token or X-Amz-Signature ride) are dropped. */
export function safeDetail(text) {
  const cleaned = String(text ?? "").replace(/\b([a-z][a-z0-9+.-]*):\/\/[^\s"'<>]+/gi, (url) => {
    const m = /^([a-z][a-z0-9+.-]*:\/\/)/i.exec(url);
    let rest = url.slice(m[1].length);
    // Closing punctuation right after a dropped query or fragment belongs to the sentence, not the address.
    const tailMatch = /[)\]}>.,;:!?]+$/.exec(rest);
    const tail = tailMatch ? tailMatch[0] : "";
    if (tail) rest = rest.slice(0, -tail.length);
    const cut = rest.search(/[?#]/);
    if (cut >= 0) rest = rest.slice(0, cut);
    const at = rest.lastIndexOf("@");
    if (at >= 0) rest = rest.slice(at + 1);
    return m[1] + rest + tail;
  });
  return cleaned.split("\n").map((l) => l.trimEnd()).filter(Boolean).slice(0, 8).join("\n").slice(0, 800);
}

/** One sentence for git's failure, and its kind. Pure, so Node can test the words. English words are matched
 *  where git says them; exit code 129 (usage) is an old git in any language; other languages get the general
 *  sentence with git's own words under Details. */
export function classifyGitError(stderr, { on = null, code = null } = {}) {
  const s = String(stderr ?? ""), detail = safeDetail(s);
  if (/not a git repository/i.test(s)) return { kind: "none", sentence: NO_REPO, detail };
  if (/dubious ownership|safe\.directory/i.test(s)) return { kind: "untrusted", sentence: UNTRUSTED, detail };
  if (/unknown option|unknown switch|usage: git|is not a git command/i.test(s)) {
    if (/no-optional-locks|no-pager|path-format|no-show-signature|no-ext-diff|no-textconv|no-index/i.test(s)) return { kind: "old", sentence: TOO_OLD, detail };
  }
  if (code === 129) return { kind: "old", sentence: TOO_OLD, detail };
  if (/no such file or directory|no such folder|not a directory|cannot change to|chdir/i.test(s) && /folder|cwd|directory/i.test(s)) return { kind: "nofolder", sentence: NO_FOLDER, detail };
  if (on && /unreachable|offline|not connected|cannot connect|no route|timed out/i.test(s)) return { kind: "machine", sentence: `The machine ${on} cannot be reached now.`, detail };
  return { kind: "git", sentence: "Git could not do that.", detail };
}

/** Clears every configured filter driver for this repository (local, global and system config), so a read never
 *  runs a clean, smudge or process filter. Works on every git version and on SHA-1 and SHA-256 repositories. */
async function filterArgs(folder, on, timer = null) {
  let r;
  try {
    r = await boundedExec("git", [...GIT, "config", "--name-only", "-z", "--get-regexp", "^filter\\."], { cwd: folder, on: on ?? undefined, timeout: GIT_LIMITS.quick, timer });
  } catch { return []; }
  if (r.code !== 0 || !r.stdout) return [];
  const drivers = new Set();
  for (const key of r.stdout.split("\0")) {
    const m = /^filter\.(.+)\.(?:clean|smudge|process|required)$/i.exec(key);
    if (m) drivers.add(m[1]);
  }
  const out = [];
  for (const name of drivers) {
    out.push(
      "-c", `filter.${name}.clean=`, "-c", `filter.${name}.smudge=`, "-c", `filter.${name}.process=`,
      "-c", `filter.${name}.required=false`,
    );
  }
  return out;
}

async function git(folder, args, { on = null, filters = [], timeout = GIT_LIMITS.read, allowDiff = false, timer = null } = {}) {
  let r;
  try {
    r = await boundedExec("git", [...GIT, ...filters, ...args], { cwd: folder, timeout, on: on ?? undefined, timer });
  } catch (e) {
    const msg = e?.message ?? String(e);
    // A missing folder's message carries the folder path: check it before the word "timeout" in a folder name.
    if (/no such folder|not a directory|cannot change to|chdir/i.test(msg) || (/ENOENT/i.test(msg) && /cwd|chdir|folder|directory/i.test(msg) && !/spawn\s+\S+\s+ENOENT/i.test(msg) && !/cannot run git/i.test(msg))) {
      return { ok: false, kind: "nofolder", sentence: NO_FOLDER, detail: safeDetail(msg) };
    }
    if (isTimeLimit(e)) return { ok: false, kind: "timeout", sentence: "Git took too long.", detail: safeDetail(msg) };
    if (on && /unreachable|offline|not connected|cannot connect|no route|timed out/i.test(msg)) {
      return { ok: false, kind: "machine", sentence: `The machine ${on} cannot be reached now.`, detail: safeDetail(msg) };
    }
    if (/^spawn\s+\S+\s+ENOENT/i.test(msg) || /cannot run git:\s*No such file or directory/i.test(msg)) return { ok: false, kind: "no-git", sentence: NO_GIT, detail: safeDetail(msg) };
    return { ok: false, kind: "finish", sentence: "Git could not finish — the host stopped it or refused to start it. Its words are under Details.", detail: safeDetail(msg) };
  }
  if (r.code === 0) return { ok: true, out: r.stdout };
  if (allowDiff && r.code === 1 && !(r.stderr && r.stderr.trim()) && (r.stdout ?? "").trim()) return { ok: true, out: r.stdout };
  const c = classifyGitError(r.stderr, { on, code: r.code });
  if (c.kind === "git" && /ENOENT|not found/i.test(`${r.stderr ?? ""}`) && /^git:/m.test(`${r.stderr ?? ""}${r.stdout ?? ""}`)) return { ok: false, kind: "no-git", sentence: NO_GIT, detail: safeDetail(r.stderr) };
  return { ok: false, kind: c.kind, sentence: c.sentence, ...(c.detail ? { detail: c.detail } : {}) };
}

/** git for one folder, with the filter drivers cleared once for the whole operation. */
async function folderGit(folder, on, timer = null) {
  const filters = await filterArgs(folder, on, timer);
  return (args, opts = {}) => git(folder, args, { on, filters, timer, ...opts });
}

/** A path as a literal pathspec: git takes every character as it is, never as a pattern or an option. */
const literal = (p) => `:(literal)${p}`;

async function textThere(folder, name, on) {
  try { return (await readTextFile(`${trimEnd(folder)}/${name}`, { on: on ?? undefined })) !== null; } catch { return false; }
}

async function remotesOf(g) {
  const r = await g(["remote"]);
  return r.ok ? r.out.split("\n").map((s) => s.trim()).filter(Boolean) : [];
}

// Folder spellings of one repository (a symlink, a subfolder, another case) resolve to the root git gives, so
// lock/timeout entries and questions are keyed by that root, never by the spelling.
const folderAliases = new Map(); // `${on}|${normalised folder}` -> canonical root
const normFolder = (p) => String(p ?? "").replaceAll("\\", "/").replace(/\/+$/, "");
const aliasKey = (folder, on) => `${on ?? ""}|${normFolder(folder)}`;
function rememberAlias(folder, root, on = null) {
  if (!folder || !root) return;
  folderAliases.set(aliasKey(folder, on), root);
  const f = normFolder(folder), r = normFolder(root);
  if (/^[A-Za-z]:\//.test(f) || /^[A-Za-z]:\//.test(r)) folderAliases.set(`${on ?? ""}|${f.toLowerCase()}`, root);
}
function aliasOf(folder, on = null) {
  const exact = folderAliases.get(aliasKey(folder, on));
  if (exact) return exact;
  const f = normFolder(folder);
  return folderAliases.get(`${on ?? ""}|${f.toLowerCase()}`) ?? null;
}

/** A repository folder: its top level (or the git folder of a bare repository), name, branch, head, upstream,
 *  ahead/behind, the state of a merge or rebase, and when the remote was last fetched. */
export async function probe(folder, { on = null, timer = null } = {}) {
  const g = await folderGit(folder, on, timer);
  const first = await g(["rev-parse", "--path-format=absolute", "--absolute-git-dir", "--git-common-dir", "--is-bare-repository", "--is-inside-work-tree"]);
  if (!first.ok) return { ok: false, kind: first.kind, sentence: first.sentence, detail: first.detail };
  const [gitDirRaw, commonDirRaw, bareRaw, insideRaw] = first.out.trim().split("\n");
  const bare = bareRaw === "true";
  const gitDir = trimEnd(gitDirRaw);
  const commonDir = trimEnd(commonDirRaw || gitDirRaw);
  let root = gitDir;
  if (!bare) {
    const t = await g(["rev-parse", "--show-toplevel"]);
    if (!t.ok) return { ok: false, kind: t.kind, sentence: t.sentence, detail: t.detail };
    root = t.out.trim();
  }
  let s, branch, oid, upstream = null, upstreamGone = false;
  let untracked = 0, untrackedCapped = false;
  if (bare) {
    const b = await g(["rev-parse", "--abbrev-ref", "HEAD"]);
    branch = b.ok && b.out.trim() && b.out.trim() !== "HEAD" ? b.out.trim() : null;
    const o = await g(["rev-parse", "--verify", "-q", "HEAD"]);
    oid = o.ok ? o.out.trim() || null : null;
    s = { branch, oid, ahead: 0, behind: 0, entries: [], staged: 0, unstaged: 0, untracked: 0, conflicted: 0 };
  } else {
    // Untracked files come from the same list the changed-files view uses (ls-files --others), counted up to
    // 1,000 with a short limit, so a new folder counts its files and a folder with very many never holds the
    // panel: over the limit (or out of time) the count is "1,000+". status lists no untracked paths of its own.
    const [st, u] = await Promise.all([
      g(["status", "--porcelain=v2", "--branch", "--untracked-files=no", "-z"], { timeout: GIT_LIMITS.status }),
      untrackedList(g),
    ]);
    if (!st.ok) return { ok: false, kind: st.kind, sentence: st.sentence, detail: st.detail };
    s = parseStatusZ(st.out);
    branch = s.branch; oid = s.oid; upstream = s.upstream;
    if (u.ok) { untracked = u.count; untrackedCapped = u.capped; }
    else if (u.kind === "timeout") { untracked = 1000; untrackedCapped = true; }
    if (upstream) {
      const up = await g(["rev-parse", "--verify", "-q", `refs/remotes/${upstream}`]);
      upstreamGone = !up.ok;
    }
  }
  const head = await g(["rev-parse", "--short", "HEAD"]);
  const remotes = await remotesOf(g);
  const remote = remotes.includes("origin") ? "origin" : remotes[0] ?? null;
  let url = null;
  if (remote) {
    const u = await g(["config", "--get", `remote.${remote}.url`]);
    url = u.ok ? u.out.trim() || null : null;
  }
  const repoName = repoNameFromRemote(url) ?? base(bare ? root.replace(/\.git$/i, "") : root);
  let fetchAt = null;
  if (remote) {
    let ref = upstream && !upstreamGone ? `refs/remotes/${upstream}` : null;
    if (!ref) {
      const refs = await g(["for-each-ref", "--count=1", "--sort=-committerdate", "--format=%(refname)", `refs/remotes/${remote}`]);
      ref = refs.ok ? refs.out.trim().split("\n")[0] || null : null;
    }
    if (ref) {
      const rl = await g(["reflog", "show", "--date=unix", "-n", "1", "--format=%gd", ref]);
      fetchAt = rl.ok ? reflogTime(rl.out) : null;
    }
  }
  const state = {
    merge: await textThere(gitDir, "MERGE_HEAD", on),
    rebase: (await textThere(gitDir, "rebase-merge/head-name", on)) || (await textThere(gitDir, "rebase-apply/head-name", on)),
    cherryPick: await textThere(gitDir, "CHERRY_PICK_HEAD", on),
    revert: await textThere(gitDir, "REVERT_HEAD", on),
    bisect: await textThere(gitDir, "BISECT_LOG", on),
    am: await textThere(gitDir, "rebase-apply/applying", on),
  };
  // A linked worktree keeps `shallow` in the common git folder; a submodule or main repo has it in its own.
  const shallow = (await textThere(commonDir, "shallow", on)) || (await textThere(gitDir, "shallow", on));
  rememberAlias(folder, root, on);
  return {
    ok: true, folder: root, gitDir, commonDir, worktree: !bare && trimEnd(commonDir) !== trimEnd(gitDir), bare,
    shallow, repoName, remote, remotes, url,
    branch, detached: !branch && Boolean(oid), head: oid, headShort: head.ok ? head.out.trim() || null : null,
    empty: !oid, upstream, upstreamGone, ahead: s.ahead ?? 0, behind: s.behind ?? 0,
    staged: s.staged ?? 0, unstaged: s.unstaged ?? 0, untracked, untrackedCapped, conflicted: s.conflicted ?? 0,
    entries: s.entries ?? [], fetchAt, state,
  };
}

/** The branch, upstream and changed paths of a work tree, from git status --porcelain=v2 --branch -z. */
export async function status(folder, { on = null, timer = null } = {}) {
  const g = await folderGit(folder, on, timer);
  const r = await g(["status", "--porcelain=v2", "--branch", "--untracked-files=normal", "-z"], { timeout: GIT_LIMITS.status });
  if (!r.ok) return r;
  return { ok: true, status: parseStatusZ(r.out) };
}

/** One page of commits newest first, with parents, exact labels from for-each-ref and the full message. */
export async function log(folder, { skip = 0, count = 40, on = null, timer = null } = {}) {
  const g = await folderGit(folder, on, timer);
  const [r, refs, head] = await Promise.all([
    g(["log", "-z", "-n", String(count + 1), "--skip", String(skip), "--date-order",
      "--format=%H%x00%P%x00%an%x00%ae%x00%at%x00%ct%x00%s%x00%B", "HEAD", "--"], { timeout: GIT_LIMITS.status }),
    g(["for-each-ref", "--format=%(refname)%00%(refname:short)%00%(objectname)%00%(*objectname)%00%(symref)", "refs/heads", "refs/remotes", "refs/tags"]),
    g(["symbolic-ref", "-q", "--short", "HEAD"]),
  ]);
  if (!r.ok) {
    if (r.kind === "git" && /unknown revision|ambiguous argument 'HEAD'|does not have any commits|bad revision/i.test(`${r.detail ?? ""}`)) return { ok: true, commits: [], more: false };
    return { ok: false, kind: r.kind, sentence: r.sentence, detail: r.detail };
  }
  const all = parseLog(r.out);
  const headBranch = head.ok ? head.out.trim() || null : null;
  const labelled = attachLabels(all, refs.ok ? parseForEachRef(refs.out) : [], {
    headBranch, headOid: skip === 0 && all.length ? all[0].hash : null,
  });
  return { ok: true, commits: labelled.slice(0, count), more: labelled.length > count };
}

/** How many commits the current branch has. 0 when there is none yet (or it cannot be read). */
export async function commitCount(folder, { on = null, timer = null } = {}) {
  const g = await folderGit(folder, on, timer);
  const r = await g(["rev-list", "--count", "HEAD", "--"]);
  return r.ok ? Number(r.out.trim()) || 0 : 0;
}

/** The common git folder of the repository a folder is in (same for every worktree), or null. Read only. */
export async function commonDirOf(folder, { on = null, timer = null } = {}) {
  try {
    const r = await boundedExec("git", [...GIT, "rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: folder, on: on ?? undefined, timeout: GIT_LIMITS.quick, timer });
    return r.code === 0 ? trimEnd(String(r.stdout ?? "").trim()) || null : null;
  } catch { return null; }
}

/** Every worktree of the repository (main and linked): folder, head, branch or detached. */
export async function worktrees(folder, { on = null, timer = null } = {}) {
  const g = await folderGit(folder, on, timer);
  const r = await g(["worktree", "list", "--porcelain"]);
  if (!r.ok) return r;
  return { ok: true, worktrees: parseWorktrees(r.out) };
}

/** How many local and remote branches and stashes there are (the tabs' counts). */
export async function counts(folder, { on = null, timer = null } = {}) {
  const g = await folderGit(folder, on, timer);
  const [refs, stash] = await Promise.all([
    g(["for-each-ref", "--format=%(refname)%00%(symref)", "refs/heads", "refs/remotes"]),
    g(["stash", "list", "--format=%H"]),
  ]);
  const list = refs.ok ? refs.out.split("\n").map((s) => s.split("\0")).filter(([full, sym]) => full && !full.endsWith("/HEAD") && !sym) : [];
  return { branches: list.length, stashes: stash.ok ? stash.out.split("\n").filter((s) => s.trim()).length : 0 };
}

/** The changed files of one commit: kind, name, folder, added and removed lines. A merge commit is read
 *  against its first parent (`parents` comes from the log row), as its own diff. */
export async function commitFiles(folder, hash, { parents = null, on = null, timer = null } = {}) {
  const g = await folderGit(folder, on, timer);
  const range = parents && parents.length > 1 ? [parents[0], hash] : [hash];
  const shared = ["diff-tree", "-r", "-M", "-z", ...(range.length === 1 ? ["--root", "--no-commit-id"] : [])];
  const [names, nums] = await Promise.all([
    g([...shared, "--name-status", ...range, "--"]),
    g([...shared, "--numstat", ...range, "--"]),
  ]);
  if (!names.ok) return names;
  if (!nums.ok) return nums;
  return { ok: true, files: fileRows(parseNameStatusZ(names.out), parseNumstatZ(nums.out)) };
}

/** Untracked files from ls-files: first 40 names, count up to 1,000 ("1,000+" if more), with a short limit so a
 *  folder with very many untracked files does not hold the panel. */
async function untrackedList(g) {
  const r = await g(["ls-files", "--others", "--exclude-standard", "-z", "--"], { timeout: 1500 });
  if (!r.ok) return r;
  return { ok: true, ...untrackedFilesFromZ(r.out) };
}

/** The uncommitted changed files, as Staged and Not staged (untracked files count as Not staged, added). */
export async function uncommittedFiles(folder, st, { on = null, timer = null } = {}) {
  const g = await folderGit(folder, on, timer);
  const [sn, sm, un, um, others] = await Promise.all([
    g(["diff", "--cached", "-M", "--name-status", "-z", "--"]),
    g(["diff", "--cached", "-M", "--numstat", "-z", "--"]),
    g(["diff", "-M", "--name-status", "-z", "--"]),
    g(["diff", "-M", "--numstat", "-z", "--"]),
    untrackedList(g),
  ]);
  if (!sn.ok) return sn;
  if (!un.ok) return un;
  const staged = fileRows(parseNameStatusZ(sn.out), sm.ok ? parseNumstatZ(sm.out) : []);
  const unstaged = fileRows(parseNameStatusZ(un.out), um.ok ? parseNumstatZ(um.out) : []);
  const untrackedOk = others.ok === true;
  const shownUntracked = untrackedOk ? others.names : [];
  const untrackedTotal = untrackedOk ? others.count : 0;
  const untrackedCapped = untrackedOk ? others.capped : false;
  const stats = await Promise.all(shownUntracked.map((p) => noIndexNumstat(g, p)));
  shownUntracked.forEach((p, i) => {
    const stat = stats[i];
    unstaged.push({
      path: p, origPath: null, code: "?", letter: "A", word: "Added", name: base(p), folder: dirOf(p),
      added: stat ? stat.added : null, removed: stat ? stat.removed : null,
      binary: Boolean(stat && stat.added === null && stat.removed === null), untracked: true,
    });
  });
  const total = (files) => files.reduce((t, f) => ({ added: t.added + (f.added ?? 0), removed: t.removed + (f.removed ?? 0) }), { added: 0, removed: 0 });
  const untrackedTimeout = !untrackedOk && others.kind === "timeout";
  return { ok: true, staged, unstaged, totals: { staged: total(staged), unstaged: total(unstaged) }, untrackedTotal, untrackedCapped, untrackedTimeout };
}
const dirOf = (p) => { const s = String(p).replaceAll("\\", "/"), at = s.lastIndexOf("/"); return at > 0 ? s.slice(0, at) : ""; };

const DEV_NULL = ["/dev/null", "NUL"];
async function noIndexNumstat(g, path) {
  for (const nil of DEV_NULL) {
    const r = await g(["diff", "--no-index", "--no-ext-diff", "--no-textconv", "--numstat", "-z", "--", nil, path], { allowDiff: true, timeout: 10_000 }).catch(() => ({ ok: false }));
    if (r.ok && r.out) {
      const row = parseNumstatZ(r.out)[0];
      if (row) return row;
    }
  }
  return null;
}

/** The filter attribute of one path (for example `lfs`), or null when it has none. */
async function fileFilter(g, path) {
  const r = await g(["check-attr", "-z", "filter", "--", path]);
  if (!r.ok || !r.out) return null;
  const value = r.out.split("\0")[2];
  if (!value || value === "unspecified" || value === "unset") return null;
  return value === "set" ? "filter" : value;
}

/** One file's unified diff, parsed: a commit's file (a merge's against its first parent), a staged or unstaged
 *  file, or an untracked file. `cut` marks a piece near Herdr's 8 MiB output cap or a hunk whose header counts
 *  do not close; `filter` names a filter attribute (such as lfs) so the view can say what it shows. */
export async function fileDiff(folder, target, { on = null, timer = null } = {}) {
  const g = await folderGit(folder, on, timer);
  const names = [...new Set([target.origPath, target.path].filter(Boolean))];
  let r;
  if (target.untracked) {
    for (const nil of DEV_NULL) {
      r = await g(["diff", "--no-index", "--no-ext-diff", "--no-textconv", "--unified=3", "--", nil, target.path], { timeout: GIT_LIMITS.status, allowDiff: true });
      if (r.ok) break;
    }
    if (!r?.ok) return r ?? { ok: false, kind: "git", sentence: "Git could not do that." };
  } else {
    let args;
    if (target.commit) {
      if (target.base) args = ["diff", target.base, target.commit, "--no-ext-diff", "--no-textconv", "--unified=3", "-M", "--", ...names.map(literal)];
      else args = ["show", "--format=", "--no-ext-diff", "--no-textconv", "--unified=3", "-M", target.commit, "--", ...names.map(literal)];
    } else {
      args = ["diff", ...(target.staged ? ["--cached"] : []), "--no-ext-diff", "--no-textconv", "--unified=3", "-M", "--", ...names.map(literal)];
    }
    r = await g(args, { timeout: GIT_LIMITS.status });
    if (!r.ok) return r;
  }
  const parsed = parseDiff(r.out);
  const cut = Boolean(parsed.cut) || (r.out?.length ?? 0) >= DIFF_CAP - 4096;
  const filter = target.path ? await fileFilter(g, target.path) : null;
  return { ok: true, text: r.out, diff: parsed, cut, filter };
}

// ------------------------------------------------------------------------------------------------ writes
// A write runs one at a time in the whole app (`currentWrite` is the lock the panel's buttons follow), after the
// state is read again (probe, and each operation's own checks), with the person's own credential helpers and SSH
// command kept and only asking forbidden (credential.interactive=false, empty core.askPass; BatchMode=yes for ssh
// where it can be added without replacing their command), their own filters, hooks and signing left to run, and a
// time limit. Every failure gives one plain sentence; git's own words go under Details, with any sign-in in an
// address removed by safeDetail. What a helper prints is never read, shown or logged here.

let currentWrite = null;

/** The write running now ({ what, folder }) or null: the panel locks its buttons while one runs. */
export const writeRunning = () => currentWrite;

const timeoutKey = (root, on) => `${on ?? ""}|${normFolder(root)}`;
const timedOutWrites = new Map(); // canonical root -> locked-after-timeout entry

// macOS mounts /var, /tmp and /etc as symlinks into /private; the same folder has both spellings before git
// resolves it. (Any other symlink resolves on the first probe and is remembered in folderAliases.)
const macSpelling = (p) => {
  const n = normFolder(p);
  if (/^\/(var|tmp|etc)(\/|$)/.test(n)) return `/private${n}`;
  if (/^\/private\/(var|tmp|etc)(\/|$)/.test(n)) return n.slice("/private".length);
  return null;
};

/** The locked entry for a folder (resolved root, alias, subfolder, or the other macOS spelling of /var, /tmp,
 *  /etc), or null. Never matched by an arbitrary spelling or a case variant: the root is what git gave us. */
function timeoutEntry(folder, on = null) {
  if (!folder) return null;
  const direct = timedOutWrites.get(timeoutKey(folder, on));
  if (direct) return direct;
  const alias = aliasOf(folder, on);
  if (alias) {
    const hit = timedOutWrites.get(timeoutKey(alias, on));
    if (hit) return hit;
  }
  const spellings = [folder, macSpelling(folder)].filter(Boolean);
  for (const e of timedOutWrites.values()) {
    if ((e.on ?? null) !== (on ?? null)) continue;
    // A subfolder of the root is the same repository (the root is what git gave us, resolved).
    if (spellings.some((f) => pathInside(f, e.root))) return e;
  }
  return null;
}

/** A repository still locked after git took too long (report included), or null. Accepts the root, a symlink,
 *  a subfolder or another case spelling. */
export const timedOutWrite = (folder, on = null) => timeoutEntry(folder, on);

/** The state a write is compared against, read again right before it runs. */
export async function freshState(folder, { on = null, timer = null } = {}) {
  return probe(folder, { on, timer });
}

/** Writes are blocked by a merge, rebase, cherry-pick, revert, bisect, git am or conflicted files (names them). */
const blockOf = (p) => writeBlocker({ ...(p?.state ?? {}), conflicted: p?.conflicted ?? 0 });

/** The person's own core.sshCommand (read only; null when unset). GIT_SSH_COMMAND in their environment still
 *  wins over core.sshCommand, so their environment command is kept too. */
async function readSshCommand(folder, on, timer = null) {
  try {
    const r = await boundedExec("git", ["--no-pager", "config", "--get", "core.sshCommand"], { cwd: folder, timeout: GIT_LIMITS.quick, on: on ?? undefined, timer });
    const value = r.code === 0 ? String(r.stdout ?? "").trim() : "";
    return value || null;
  } catch { return null; }
}

/** Runs one write git command with the write settings and the time limit, and turns a failure into one plain
 *  sentence (Details without secrets). Never shell words: args is a list and is passed through as it is. */
async function writeGit(folder, args, { on = null, what = "", timeout = 60_000, ssh = null, mirrorRemote = null, timer = null } = {}) {
  const full = [...writePrefix({ sshCommand: ssh, mirrorRemote }), ...args];
  const started = Date.now();
  let r;
  try {
    r = await boundedExec("git", full, { cwd: folder, timeout, on: on ?? undefined, timer });
  } catch (e) {
    const msg = e?.message ?? String(e);
    const detail = safeDetail(msg) || undefined;
    if (isTimeLimit(e)) return { ok: false, kind: "timeout", sentence: writeTimeout(what), detail };
    // Only a missing program is "Git is not installed": Herdr says "cannot run git: No such file or directory
    // (os error 2)" when the program is gone, and "spawn git ENOENT" in the test stand-in.
    if (/^spawn\s+\S+\s+ENOENT/i.test(msg) || /cannot run git:\s*No such file or directory/i.test(msg)) return { ok: false, kind: "no-git", sentence: NO_GIT, detail };
    const c = classifyGitError(msg, { on });
    if (c.kind === "machine") return { ok: false, kind: "machine", sentence: c.sentence, detail };
    if (/no such folder|not a directory|cannot change to|chdir/i.test(msg)) return { ok: false, kind: "nofolder", sentence: NO_FOLDER, detail };
    // Any other refusal from the host: not a missing program, so not "Git is not installed".
    return { ok: false, kind: "finish", sentence: "Git could not finish — the host stopped it or refused to start it. Its words are under Details.", detail };
  }
  const elapsed = Date.now() - started;
  if (r.code === 0) return { ok: true, out: String(r.stdout ?? ""), err: String(r.stderr ?? "") };
  const stderr = String(r.stderr ?? ""), stdout = String(r.stdout ?? "");
  // Some failures (a stash conflict, for one) put their words on stdout, not stderr: read both.
  const words = `${stderr}${stderr && stdout ? "\n" : ""}${stdout}`.trim();
  // A host may answer a stopped program with a non-zero code and no words instead of rejecting; at the limit,
  // an answer like that (or a signal code) is the time limit.
  const nearLimit = Number.isFinite(timeout) && timeout > 0 && elapsed >= timeout - Math.min(200, timeout * 0.1);
  const stoppedCode = [124, 137, 143].includes(Number(r.code));
  if (nearLimit && (stoppedCode || !words)) return { ok: false, kind: "timeout", sentence: writeTimeout(what), detail: undefined };
  const detail = safeDetail(words) || undefined;
  const c = classifyGitError(stderr, { on, code: r.code });
  if (c.kind !== "git") return { ok: false, kind: c.kind, sentence: c.sentence, detail };
  if (/is not a git command/i.test(stderr)) return { ok: false, kind: "old", sentence: TOO_OLD, detail };
  const w = writeFailure(words, { what, code: r.code });
  return { ok: false, kind: w.kind, sentence: w.sentence, ...(detail ? { detail } : {}) };
}

// Every lock candidate is resolved through git (`rev-parse --git-path`) and read through Herdr, one way for this
// machine and another (mod fs/promises can only read inside home). Anything that cannot be read or checked is
// reported as unchecked: it never looks like "no lock".
const LOCK_FIXED = [
  "index.lock", "HEAD.lock", "config.lock", "packed-refs.lock", "shallow.lock", "FETCH_HEAD.lock",
  "ORIG_HEAD.lock", "AUTO_MERGE.lock", "CHERRY_PICK_HEAD.lock", "REVERT_HEAD.lock", "MERGE_HEAD.lock",
  "refs/stash.lock", "logs/HEAD.lock", "logs/refs/stash.lock",
];

async function lockPathState(path, on) {
  try {
    const text = await readTextFile(path, { on: on ?? undefined });
    return text === null ? "absent" : "present";
  } catch { return "unreadable"; }
}

/** Checks candidate lock files for a repository, here or on another machine: the known names, the current branch
 *  and upstream, and every ref with its log. Returns `{ ok, found, unchecked }`; when `ok` is false something
 *  could not be read or listed, so the state is not known to be clear. Never removes anything. */
async function lockPaths(folder, on, state, timer = null) {
  const found = [], unchecked = [];
  let g;
  try { g = await folderGit(folder, on, timer); } catch { return { ok: false, found, unchecked: ["the git folder"] }; }
  const names = new Set(LOCK_FIXED);
  if (state?.branch) {
    const b = safeName(state.branch);
    if (b) { names.add(`refs/heads/${b}.lock`); names.add(`logs/refs/heads/${b}.lock`); }
  }
  if (state?.upstream) {
    const u = safeName(state.upstream);
    if (u) { names.add(`refs/remotes/${u}.lock`); names.add(`logs/refs/${u}.lock`); names.add(`logs/refs/remotes/${u}.lock`); }
  }
  const refs = await g(["for-each-ref", "--format=%(refname)"]);
  if (refs.ok) {
    const list = String(refs.out ?? "").split("\n").map((x) => x.trim()).filter(Boolean).slice(0, 1500);
    for (const r of list) { names.add(`${r}.lock`); names.add(`logs/${r}.lock`); }
  } else {
    unchecked.push("the list of branches (git for-each-ref)");
  }
  const candidates = [...names].slice(0, 3200);
  for (let i = 0; i < candidates.length; i += 80) {
    const chunk = candidates.slice(i, i + 80);
    const paths = [];
    const r = await g(["rev-parse", "--path-format=absolute", ...chunk.flatMap((name) => ["--git-path", name])]);
    if (r.ok) {
      for (const line of String(r.out ?? "").split("\n")) { const p = line.trim(); if (p) paths.push(p); }
    } else {
      // Older git refused a chunk: ask for each name on its own.
      for (const name of chunk) {
        const one = await g(["rev-parse", "--path-format=absolute", "--git-path", name]);
        if (!one.ok) { unchecked.push(name); continue; }
        const p = String(one.out ?? "").trim();
        if (p) paths.push(p); else unchecked.push(name);
      }
    }
    for (const path of paths) {
      const st = await lockPathState(path, on);
      if (st === "present") found.push(path);
      else if (st === "unreadable") unchecked.push(path);
    }
  }
  const uniqFound = [...new Set(found)].sort();
  const uniqUnchecked = [...new Set(unchecked)];
  return { ok: uniqUnchecked.length === 0, found: uniqFound, unchecked: uniqUnchecked };
}

/** What changed files look like now for a timeout report. */
async function changedSummary(folder, on, timer = null) {
  const st = await status(folder, { on, timer });
  if (!st.ok) return null;
  const entries = st.status.entries ?? [];
  const paths = entries.map((e) => e.path);
  if (!paths.length) return "The folder shows no changed files now.";
  return `Changed files now (${paths.length}): ${paths.slice(0, 4).join(", ")}${paths.length > 4 ? `, and ${paths.length - 4} more` : ""}.`;
}

/** Whether a stash is still listed (for a timeout during stash pop/push). */
async function stashLine(folder, on, context, what, timer = null) {
  const g = await folderGit(folder, on, timer);
  const list = await g(["stash", "list", "--format=%H"]);
  if (!list.ok) return null;
  const hashes = list.out.split("\n").map((s) => s.trim()).filter(Boolean);
  if (context?.stashHash) {
    return hashes.includes(context.stashHash)
      ? `The stash ${context.stashHash.slice(0, 7)} is still in the list.`
      : `The stash ${context.stashHash.slice(0, 7)} is no longer in the list.`;
  }
  if (what === "stashPush" || what === "stashPop") return `Stashes in the list now: ${hashes.length}.`;
  return null;
}

/** Reads the real remote branch after a push timed out: did it arrive? Read only (ls-remote). */
async function remotePushLine(folder, context, on, timer = null) {
  const p = context?.push;
  if (!p) return null;
  const cmd = lsRemoteCommand({ remote: p.remote, branch: p.remoteBranch });
  if (!cmd) return { ok: false, sha: null, arrived: false, text: `The remote ${p.remote} could not be checked; fetch to see whether ${p.branch} arrived.` };
  // It talks to a remote, so it runs with the same write prefix as fetch/push/pull: no asking, ssh BatchMode.
  const ssh = await readSshCommand(folder, on, timer);
  try {
    const r = await boundedExec("git", [...writePrefix({ sshCommand: ssh }), ...cmd], { cwd: folder, on: on ?? undefined, timeout: GIT_LIMITS.status, timer });
    if (r.code !== 0) return { ok: false, sha: null, arrived: false, text: `The remote ${p.remote} could not be checked; fetch to see whether ${p.branch} arrived.` };
    const line = String(r.stdout ?? "").trim().split("\n")[0] || "";
    const sha = line.split(/\s+/)[0] || null;
    if (sha && sha === p.head) return { ok: true, sha, arrived: true, text: `The branch ${p.branch} did arrive on ${p.remote}/${p.remoteBranch}.` };
    if (!sha) return { ok: true, sha: null, arrived: false, text: `The branch ${p.branch} is not on ${p.remote} now.` };
    return { ok: true, sha, arrived: false, text: `The remote branch ${p.remote}/${p.remoteBranch} is at ${sha.slice(0, 7)}, not the commit pushed; the push may not have finished or the branch moved.` };
  } catch (e) {
    return { ok: false, sha: null, arrived: false, text: `The remote ${p.remote} could not be checked; fetch to see whether ${p.branch} arrived.` };
  }
}

const timeoutAdvice = ({ pushWaiting = false, locksOk = true } = {}) => {
  if (pushWaiting && locksOk) return "Writes in this repository stay locked until the remote has the branch, or you press Unlock anyway after reading that it is not yet known. Meoworc never removes a lock itself.";
  if (pushWaiting && !locksOk) return "Writes in this repository stay locked until the remote has the branch and the lock files can be read, or you press Unlock anyway after reading what is not yet known. Meoworc never removes a lock itself.";
  if (!locksOk) return "Writes in this repository stay locked until a check can read the lock files, or you press Unlock anyway after reading that they could not be checked. Meoworc never removes a lock itself.";
  return "Writes in this repository stay locked until a check finds no lock and the repository readable; press Check again once git has finished. Meoworc never removes a lock itself.";
};
const composeTimeout = (base, bits, advice = {}) => `${base} ${bits.filter(Boolean).join(" ")} ${timeoutAdvice(advice)}`.replace(/\s+/g, " ").trim();

/** Reads the state after the time limit and builds the honest report: locks with paths, changed files, stash,
 *  and (for a push) what the remote has. */
async function timeoutReport(folder, on, what, context, detail, timer = null) {
  const base = writeTimeout(what);
  let state = null;
  try { state = await probe(folder, { on, timer }); } catch { state = { ok: false }; }
  const stateOk = Boolean(state?.ok);
  let locks = [], unchecked = [], locksOk = false;
  if (stateOk) {
    try { const lr = await lockPaths(folder, on, state, timer); locks = lr.found; unchecked = lr.unchecked; locksOk = lr.ok; }
    catch { unchecked = ["the git folder"]; locksOk = false; }
  }
  const bits = [];
  if (!stateOk) bits.push("The repository cannot be read right now.");
  else {
    if (locks.length) bits.push(`Lock file${locks.length === 1 ? "" : "s"} left: ${locks.join(", ")}.`);
    if (!locksOk) bits.push(`Lock files could not be checked: ${unchecked.join(", ")}.`);
    if (locksOk && !locks.length) bits.push("No lock file is left.");
  }
  const changed = stateOk ? await changedSummary(folder, on, timer) : null;
  if (changed) bits.push(changed);
  const stashText = stateOk ? await stashLine(folder, on, context, what, timer) : null;
  if (stashText) bits.push(stashText);
  let remoteText = null, remoteArrived = false, remoteOk = false;
  if (context?.push && stateOk) {
    const rc = await remotePushLine(folder, context, on, timer);
    if (rc) { remoteText = rc.text; remoteArrived = Boolean(rc.arrived); remoteOk = Boolean(rc.ok); bits.push(remoteText); }
  }
  const pushWaiting = Boolean(context?.push) && !remoteArrived;
  if (pushWaiting) bits.push(remoteOk ? "The remote has not shown the branch yet." : "Whether the branch arrived is not yet known.");
  return { base, found: bits, locks, unchecked, locksOk, changed, stashText, remoteText, remoteArrived, remoteOk, stateOk, detail: detail ?? "", sentence: composeTimeout(base, bits, { pushWaiting, locksOk }) };
}

async function recordTimedOut(root, on, what, result, context, timer = null) {
  let report;
  try { report = await timeoutReport(root, on, what, context, result.detail, timer); }
  catch {
    report = { base: writeTimeout(what), found: [], locks: [], unchecked: ["the repository"], locksOk: false, changed: null, stashText: null, remoteText: null, remoteArrived: false, remoteOk: false, stateOk: false, detail: result.detail ?? "", sentence: composeTimeout(writeTimeout(what), ["Could not read the folder after the time limit."], { pushWaiting: Boolean(context?.push), locksOk: false }) };
  }
  timedOutWrites.set(timeoutKey(root, on), { key: timeoutKey(root, on), root, on: on ?? null, what, at: Date.now(), context, report });
  return { ...result, ok: false, kind: "timeout", sentence: report.sentence, detail: report.detail || undefined, report };
}

/** Checks a repository locked after a timeout: over only when the repository reads, no lock is left, and (for a
 *  push) the remote has the branch. Updates a push's remote answer each time. Never removes a lock. */
export async function checkTimedOut(folder, { on = null, timer = null } = {}) {
  let entry = timeoutEntry(folder, on);
  if (!entry) {
    let st = null;
    try { st = await probe(folder, { on, timer }); } catch { st = null; }
    if (st?.ok) entry = timedOutWrites.get(timeoutKey(st.folder, on)) ?? null;
    if (!entry) return { ok: true, blocked: false };
  }
  const root = entry.root;
  let state = null;
  try { state = await probe(root, { on, timer }); } catch { state = { ok: false }; }
  if (!state?.ok && (state.kind === "nofolder" || state.kind === "none")) {
    timedOutWrites.delete(entry.key);
    return { ok: true, blocked: false, vanished: true, report: entry.report };
  }
  const stateOk = Boolean(state?.ok);
  let locks = [], unchecked = [], locksOk = false;
  if (stateOk) {
    try { const lr = await lockPaths(root, on, state, timer); locks = lr.found; unchecked = lr.unchecked; locksOk = lr.ok; }
    catch { unchecked = ["the git folder"]; locksOk = false; }
  }
  let remoteText = entry.report.remoteText, remoteArrived = Boolean(entry.report.remoteArrived), remoteOk = Boolean(entry.report.remoteOk);
  const pushPending = Boolean(entry.context?.push);
  if (pushPending) {
    const rc = stateOk ? await remotePushLine(root, entry.context, on, timer) : null;
    if (rc) { remoteText = rc.text; remoteArrived = Boolean(rc.arrived); remoteOk = Boolean(rc.ok); }
    else { remoteArrived = false; remoteOk = false; }
  }
  const locksOrState = !stateOk || !locksOk || locks.length > 0;
  const pushWaiting = pushPending && !remoteArrived;
  const blocked = locksOrState || pushWaiting;
  if (!blocked) {
    timedOutWrites.delete(entry.key);
    return { ok: true, blocked: false, stateOk, locks, unchecked, locksOk, remoteText, remoteArrived, report: { ...entry.report, remoteText, remoteArrived, unchecked, locksOk } };
  }
  const bits = [];
  if (!stateOk) bits.push("The repository still cannot be read yet; press Check again in a moment.");
  else {
    if (locks.length) bits.push(`Lock file${locks.length === 1 ? "" : "s"} still left: ${locks.join(", ")}. If git is not running, remove that file in the terminal yourself, then press Check again.`);
    if (!locksOk) bits.push(`Lock files could not be checked: ${unchecked.join(", ")}. Meoworc never removes a lock; press Check again once they can be read, or Unlock anyway.`);
  }
  if (pushPending) {
    if (remoteText) bits.push(remoteText);
    bits.push(remoteArrived ? "The remote has the branch now." : remoteOk ? "The remote has not shown the branch yet." : "Whether the branch arrived is not yet known.");
  } else if (remoteText && remoteText !== entry.report.remoteText) bits.push(remoteText);
  if (!bits.length) bits.push("The repository is not clear yet; press Check again in a moment.");
  const report = { ...entry.report, locks, unchecked, locksOk, remoteText, remoteArrived, remoteOk, found: bits, sentence: composeTimeout(entry.report.base, bits, { pushWaiting, locksOk }) };
  entry.report = report;
  timedOutWrites.set(entry.key, entry);
  return { ok: true, blocked: true, stateOk, locks, unchecked, locksOk, remoteText, remoteArrived, report };
}

/** Unlocks a timed-out repository at the person's request (for a push whose remote is not known yet), returning
 *  its report so the panel can say what was known when it was unlocked. */
export async function unlockTimedOut(folder, { on = null, timer = null } = {}) {
  let entry = timeoutEntry(folder, on);
  if (!entry) {
    let st = null;
    try { st = await probe(folder, { on, timer }); } catch { st = null; }
    if (st?.ok) entry = timedOutWrites.get(timeoutKey(st.folder, on)) ?? null;
  }
  if (!entry) return { ok: true, unlocked: false };
  timedOutWrites.delete(entry.key);
  return { ok: true, unlocked: true, report: entry.report, push: Boolean(entry.context?.push) };
}

/** The one write runner: refuses while another write runs (one at a time), refuses a repository locked after a
 *  timeout (keyed by the root git gives), reads the state again right before, lets `expect(fresh)` refuse when
 *  the state changed meanwhile (nothing runs then), and hands `work` the run function and that fresh state. */
export async function runWrite(folder, { on = null, what = "", timeout = null, expect = null, mirrorRemote = null, timer = null } = {}, work) {
  if (currentWrite) return { ok: false, kind: "busy", sentence: "Another git action is already running. Wait for it to finish." };
  if (typeof work !== "function") return { ok: false, kind: "git", sentence: "Git could not do that." };
  const lock = { what, folder };
  currentWrite = lock;
  try {
    const state = await freshState(folder, { on, timer });
    if (!state.ok) return { ok: false, kind: state.kind, sentence: state.sentence, ...(state.detail ? { detail: state.detail } : {}) };
    const root = state.folder ?? folder;
    rememberAlias(folder, root, on);
    if (timedOutWrites.has(timeoutKey(root, on))) {
      return { ok: false, kind: "blocked", sentence: "This repository is still locked after git took too long. Press Check again once git has finished." };
    }
    if (typeof expect === "function") {
      const refusal = expect(state);
      if (refusal) return refusal;
    }
    const ssh = await readSshCommand(folder, on, timer);
    const limit = Number.isFinite(timeout) && timeout > 0 ? timeout : WRITE_TIMEOUTS[what] ?? 60_000;
    const run = (args, opts = {}) => {
      if (!Array.isArray(args)) return Promise.resolve({ ok: false, kind: "git", sentence: "Git could not do that." });
      return writeGit(root, args, { on, what, timeout: Number.isFinite(opts.timeout) && opts.timeout > 0 ? opts.timeout : limit, ssh, mirrorRemote: opts.mirrorRemote ?? mirrorRemote, timer });
    };
    const result = await work(run, state);
    if (result?.kind === "timeout") return await recordTimedOut(root, on, what, result, result.timeoutContext ?? null, timer);
    return result;
  } catch (e) {
    return { ok: false, kind: "git", sentence: "Git could not do that.", detail: safeDetail(e?.message ?? String(e)) };
  } finally {
    if (currentWrite === lock) currentWrite = null;
  }
}

// ------------------------------------------------------------------------------------------------ writes: fetch, pull, push

/** `git fetch <remote>` in the folder. The remote comes from the fresh state (origin, else the one remote);
 *  fetching changes no file of the working tree or the index. */
export async function fetchRemote(folder, { on = null, timeout = null, timer = null } = {}) {
  return runWrite(folder, { on, what: "fetch", timeout, timer, expect: (state) => blockOf(state) }, async (run, state) => {
    if (!state.remote) return { ok: false, kind: "remote", sentence: "This repository has no remote to fetch from." };
    const cmd = fetchCommand(state.remote);
    if (!cmd) return { ok: false, kind: "git", sentence: "That remote's name cannot be passed to git safely." };
    const r = await run(cmd);
    if (!r.ok) return r;
    return { ok: true, kind: "ok", sentence: `Fetched from ${state.remote}.` };
  });
}

/** `git pull --ff-only` on the current branch. `expected` is the branch and HEAD the person looked at: if either
 *  changed meanwhile, nothing is pulled. No upstream, a detached HEAD or a merge/rebase under way say so. */
export async function pullFastForward(folder, { on = null, timeout = null, expected = null, timer = null } = {}) {
  return runWrite(folder, {
    on, what: "pull", timeout, timer,
    expect: (state) => {
      const blocked = blockOf(state);
      if (blocked) return blocked;
      if (!state.branch) return { ok: false, kind: "detached", sentence: "You are not on a branch. Switch to a branch before pulling." };
      if (state.upstreamGone) return { ok: false, kind: "upstream-gone", sentence: `The upstream branch ${state.upstream} is gone; push to create it again, or set another upstream in the terminal.` };
      if (!state.upstream) return { ok: false, kind: "no-upstream", sentence: "This branch has no upstream branch yet. Push it first, then pull." };
      if (expected?.branch && state.branch !== expected.branch) return { ok: false, kind: "changed", sentence: `The branch changed from ${expected.branch} to ${state.branch} since you looked. Nothing was pulled.` };
      if (expected?.head && state.head && state.head !== expected.head) return { ok: false, kind: "changed", sentence: "HEAD changed since you looked. Nothing was pulled; look again and pull." };
      return null;
    },
  }, async (run) => {
    const cmd = pullCommand();
    const r = await run(cmd);
    if (!r.ok) return r;
    const out = `${r.out}\n${r.err}`;
    const already = /Already up to date/i.test(out);
    return { ok: true, kind: "ok", sentence: already ? "Already up to date." : "Pulled with a fast-forward to the latest commit." };
  });
}

async function readBranchConfig(g, branch) {
  const [rem, merge] = await Promise.all([
    g(["config", "--get", `branch.${branch}.remote`]),
    g(["config", "--get", `branch.${branch}.merge`]),
  ]);
  return { remote: rem.ok ? rem.out.trim() || null : null, merge: merge.ok ? merge.out.trim() || null : null };
}

/** A ref's commit id from a read-only `rev-parse --verify -q`: sha null when the ref is missing (git's quiet
 *  exit 1 with no words), a failure result when the read itself failed. */
async function readRef(folder, ref, on, timer = null) {
  try {
    const r = await boundedExec("git", [...GIT, "rev-parse", "--verify", "-q", ref], { cwd: folder, on: on ?? undefined, timeout: GIT_LIMITS.quick, timer });
    if (r.code === 0) return { ok: true, sha: String(r.stdout ?? "").trim() || null };
    if (r.code === 1 && !String(r.stderr ?? "").trim()) return { ok: true, sha: null };
    return { ok: false, kind: "git", sentence: "Git could not read the branch.", detail: safeDetail(r.stderr) };
  } catch (e) {
    return { ok: false, kind: "git", sentence: "Git could not read the branch.", detail: safeDetail(e?.message ?? String(e)) };
  }
}

async function readRemoteTarget(folder, remote, remoteBranch, on, timer = null) {
  return readRef(folder, `refs/remotes/${remote}/${remoteBranch}`, on, timer);
}

/** What a push would do, read before asking: the branch shown, the remote and branch on both sides (from
 *  branch.<name>.remote / .merge, else origin or the one remote as a new upstream), and how many commits would
 *  go. Null/refusal with a plain sentence when there is nothing to push or the state forbids it. */
export async function planPush(folder, { on = null, timer = null } = {}) {
  const p = await probe(folder, { on, timer });
  if (!p.ok) return p;
  if (p.bare) return { ok: false, kind: "bare", sentence: "A bare repository has no branch to push." };
  const blocked = blockOf(p);
  if (blocked) return blocked;
  if (!p.branch) return { ok: false, kind: "detached", sentence: "HEAD is detached. Switch to a branch before pushing." };
  const g = await folderGit(folder, on, timer);
  const cfg = await readBranchConfig(g, p.branch);
  let remote = cfg.remote && cfg.remote !== "." ? cfg.remote : null;
  let remoteBranch = cfg.merge && cfg.merge.startsWith("refs/heads/") ? cfg.merge.slice("refs/heads/".length) : null;
  let setUpstream = false;
  if (cfg.remote === ".") return { ok: false, kind: "remote", sentence: "This branch tracks a local branch, not a remote; set a remote upstream in the terminal first." };
  if (!remote || !remoteBranch) {
    setUpstream = true;
    if (!remote) remote = p.remotes.includes("origin") ? "origin" : p.remotes.length === 1 ? p.remotes[0] : null;
    if (!remote) {
      return { ok: false, kind: "remote", sentence: p.remotes.length > 1 ? "This branch has no upstream and there is more than one remote; set one in the terminal first." : "This repository has no remote to push to." };
    }
    remoteBranch = p.branch;
  }
  if (!safeName(remote) || !safeName(remoteBranch) || !safeName(p.branch)) return { ok: false, kind: "git", sentence: "That branch or remote name cannot be passed to git safely." };
  const remoteRef = `refs/remotes/${remote}/${remoteBranch}`;
  const target = await g(["rev-parse", "--verify", "-q", remoteRef]);
  const remoteTarget = target.ok ? target.out.trim() || null : null;
  // New branch: count the commits not already on any remote-tracking branch (all of them when there are none).
  const aheadRes = remoteTarget
    ? await g(["rev-list", "--count", `${remoteRef}..HEAD`, "--"])
    : await g(["rev-list", "--count", "HEAD", "--not", "--remotes", "--"]);
  const ahead = aheadRes.ok ? Number(aheadRes.out.trim()) || 0 : 0;
  let behind = 0;
  if (remoteTarget) {
    const behindRes = await g(["rev-list", "--count", `HEAD..${remoteRef}`, "--"]);
    behind = behindRes.ok ? Number(behindRes.out.trim()) || 0 : 0;
  }
  if (behind > 0) return { ok: false, kind: "push-rejected", sentence: `The remote branch ${remote}/${remoteBranch} has commits you do not have. Fetch, then pull, before pushing.` };
  if (remoteTarget && ahead === 0) return { ok: false, kind: "up-to-date", sentence: `Nothing to push: ${p.branch} is already the same as ${remote}/${remoteBranch}.` };
  if (!remoteTarget && ahead === 0) return { ok: false, kind: "empty", sentence: "The branch has no commits to push yet." };
  const remoteGone = !setUpstream && !remoteTarget;
  return {
    ok: true, folder: p.folder, branch: p.branch, head: p.head, remote, remoteBranch, commits: ahead, behind,
    setUpstream, remoteTarget, remoteGone, upstream: `${remote}/${remoteBranch}`,
  };
}

/** Pushes only the branch shown, with its full refspec (never tags, never a mirror, never remote.*.push),
 *  after reading HEAD, the branch and the remote target again; anything changed after the question means
 *  nothing is pushed. No force is ever offered or passed; a moved remote branch is git's own refusal. */
export async function pushBranch(plan, { on = null, timeout = null, timer = null } = {}) {
  return runWrite(plan.folder, { on, what: "push", timeout, timer, mirrorRemote: plan.remote, expect: (state) => {
    const blocked = blockOf(state);
    if (blocked) return blocked;
    if (!state.branch) return { ok: false, kind: "detached", sentence: "HEAD is detached now. Nothing was pushed." };
    if (state.branch !== plan.branch) return { ok: false, kind: "changed", sentence: `The branch changed from ${plan.branch} to ${state.branch} since you looked. Nothing was pushed.` };
    if (plan.head && state.head !== plan.head) return { ok: false, kind: "changed", sentence: "HEAD changed since you looked. Nothing was pushed; look again and push." };
    return null;
  } }, async (run) => {
    const now = await readRemoteTarget(plan.folder, plan.remote, plan.remoteBranch, on, timer);
    if (!now.ok) return now;
    const target = now.sha;
    if (target !== (plan.remoteTarget ?? null)) return { ok: false, kind: "changed", sentence: `The remote branch's recorded commit changed since you looked (${plan.upstream}). Nothing was pushed; look again and push.` };
    const cmd = pushCommand({ remote: plan.remote, local: plan.branch, remoteBranch: plan.remoteBranch, setUpstream: plan.setUpstream });
    if (!cmd) return { ok: false, kind: "git", sentence: "That branch or remote name cannot be passed to git safely." };
    const r = await run(cmd);
    if (!r.ok) {
      if (r.kind === "timeout") return { ...r, timeoutContext: { push: { remote: plan.remote, remoteBranch: plan.remoteBranch, head: plan.head, branch: plan.branch } } };
      return r;
    }
    const upToDate = /\[up to date\]|Everything up-to-date/i.test(`${r.out}\n${r.err}`);
    const upstreamBit = plan.setUpstream ? ` and set ${plan.remote}/${plan.remoteBranch} as its upstream` : "";
    return { ok: true, kind: "ok", sentence: upToDate ? `Everything was already pushed to ${plan.upstream}.` : `Pushed ${plan.branch} to ${plan.upstream}${upstreamBit}.` };
  });
}

// ------------------------------------------------------------------------------------------------ writes: branches

/** The Branches tab's rows: local branches (current first) with their last commit, upstream and ahead/behind,
 *  remote branches, and which local branch is open in another worktree. A read only. */
export async function branches(folder, { on = null, timer = null } = {}) {
  const p = await probe(folder, { on, timer });
  if (!p.ok) return p;
  const g = await folderGit(folder, on, timer);
  const [local, remote, wt] = await Promise.all([
    g(["for-each-ref", "--format=%(refname)%00%(objectname)%00%(committerdate:unix)%00%(contents:subject)%00%(upstream:short)%00%(upstream:track)", "refs/heads"]),
    g(["for-each-ref", "--format=%(refname)%00%(objectname)%00%(committerdate:unix)%00%(contents:subject)%00%(symref)", "refs/remotes"]),
    g(["worktree", "list", "--porcelain"]),
  ]);
  if (!local.ok) return local;
  if (!remote.ok) return remote;
  const worktrees = wt.ok ? parseWorktrees(wt.out) : [];
  const parsed = parseBranchRefs(local.out, remote.out, { current: p.branch, remotes: p.remotes, worktrees, folder: p.folder });
  return { ok: true, folder: p.folder, ...parsed };
}

/** Switches to a branch. `target` is { kind: "local", name } for a local branch, or
 *  { kind: "remote", remote, branch, local } for a remote branch as a NEW tracking branch. Nothing else is ever
 *  switched to: never a commit or a detached HEAD. Re-reads the state first: a branch or HEAD that changed since
 *  the person looked, a merge/rebase under way, a branch already current, a branch open in another worktree
 *  (saying where), a local branch that appeared where a remote one would be created, or a missing target each
 *  mean nothing is run. Uncommitted changes are left to git's decision (its refusal comes back in plain words). */
export async function switchBranch(folder, target, { on = null, timeout = null, expected = null, timer = null } = {}) {
  return runWrite(folder, {
    on, what: "switch", timeout, timer,
    expect: (state) => {
      const blocked = blockOf(state);
      if (blocked) return blocked;
      if (expected && (state.branch !== expected.branch || (expected.head && state.head !== expected.head))) {
        return { ok: false, kind: "changed", sentence: "The branch or HEAD changed since you looked. Nothing was switched." };
      }
      return null;
    },
  }, async (run, state) => {
    const g = await folderGit(folder, on, timer);
    const wt = await g(["worktree", "list", "--porcelain"]);
    const worktrees = wt.ok ? parseWorktrees(wt.out) : [];
    const same = (a, b) => pathInside(a, b) && pathInside(b, a);
    let cmd = null, label = "";
    if (target?.kind === "local") {
      const name = safeName(target.name);
      if (!name) return { ok: false, kind: "git", sentence: "That branch name cannot be passed to git safely." };
      const exists = await readRef(folder, `refs/heads/${name}`, on, timer);
      if (!exists.ok) return exists;
      if (!exists.sha) return { ok: false, kind: "no-branch", sentence: `The branch ${name} is no longer there.` };
      if (state.branch === name) return { ok: false, kind: "current", sentence: `You are already on ${name}.` };
      const other = worktrees.find((w) => w.branch === name && !same(w.path, state.folder));
      if (other) return { ok: false, kind: "worktree", sentence: `The branch ${name} is open in another worktree: ${other.path}. Switch there or close it first.` };
      cmd = switchLocalCommand(name); label = name;
    } else if (target?.kind === "remote") {
      const remote = safeName(target.remote), branch = safeName(target.branch), local = safeName(target.local ?? target.branch);
      if (!remote || !branch || !local) return { ok: false, kind: "git", sentence: "That branch name cannot be passed to git safely." };
      const localThere = await readRef(folder, `refs/heads/${local}`, on, timer);
      if (!localThere.ok) return localThere;
      if (localThere.sha) return { ok: false, kind: "exists", sentence: `A local branch named ${local} already exists. Switch to it instead.` };
      const remoteThere = await readRef(folder, `refs/remotes/${remote}/${branch}`, on, timer);
      if (!remoteThere.ok) return remoteThere;
      if (!remoteThere.sha) return { ok: false, kind: "no-branch", sentence: `The remote branch ${remote}/${branch} is no longer there.` };
      cmd = switchRemoteCommand({ local, remote, remoteBranch: branch }); label = local;
    } else {
      return { ok: false, kind: "git", sentence: "Only a branch can be switched to." };
    }
    if (!cmd) return { ok: false, kind: "git", sentence: "That branch name cannot be passed to git safely." };
    const r = await run(cmd);
    if (!r.ok) return r;
    return {
      ok: true, kind: "ok",
      sentence: target.kind === "remote"
        ? `Switched to a new branch ${label}, tracking ${target.remote}/${target.branch}.`
        : `Switched to ${label}.`,
    };
  });
}

// ------------------------------------------------------------------------------------------------ writes: stashes

/** The Stashes tab's list: each stash's commit id, number, message, branch, age time and file count. Read only. */
export async function stashes(folder, { on = null, timer = null } = {}) {
  const g = await folderGit(folder, on, timer);
  const r = await g(["stash", "list", "--format=%H%x00%gd%x00%ct%x00%s%x00%P"]);
  if (!r.ok) return r;
  const raw = [];
  for (const line of r.out.split("\n")) {
    if (!line.trim()) continue;
    const [hash, ref, at, subject, parentsRaw] = line.split("\0");
    if (!hash) continue;
    const parents = String(parentsRaw ?? "").trim().split(/\s+/).filter(Boolean);
    const m = /^(?:WIP on|On) ([^:]+): (.*)$/.exec(String(subject ?? ""));
    const num = /^stash@\{(\d+)\}$/.exec(String(ref ?? ""));
    raw.push({
      hash, number: num ? Number(num[1]) : raw.length, ref: ref || `stash@{${raw.length}}`,
      at: at ? Number(at) * 1000 : null, subject: String(subject ?? ""),
      branch: m ? m[1] : null, message: m ? m[2] : String(subject ?? ""), parents,
    });
  }
  const withFiles = await Promise.all(raw.map(async (s) => {
    const num = await g(["stash", "show", "--include-untracked", "--numstat", "-z", s.hash]);
    return { ...s, files: num.ok ? parseNumstatZ(num.out).length : null };
  }));
  return { ok: true, stashes: withFiles };
}

/** One stash's changed files, as for a commit: the tracked changes against its first parent, plus the untracked
 *  files from its third parent when it has one. Read only. */
export async function stashFiles(folder, hash, { on = null, timer = null } = {}) {
  const h = isHash(hash);
  if (!h) return { ok: false, kind: "git", sentence: "That stash is no longer there." };
  const g = await folderGit(folder, on, timer);
  const par = await g(["show", "-s", "--format=%P", h]);
  if (!par.ok) return par;
  const parents = par.out.trim().split(/\s+/).filter(Boolean);
  if (!parents.length) return { ok: false, kind: "no-stash", sentence: "That stash is no longer there." };
  const [names, nums] = await Promise.all([
    g(["diff-tree", "-r", "-M", "-z", "--name-status", parents[0], h, "--"]),
    g(["diff-tree", "-r", "-M", "-z", "--numstat", parents[0], h, "--"]),
  ]);
  if (!names.ok) return names;
  const files = fileRows(parseNameStatusZ(names.out), nums.ok ? parseNumstatZ(nums.out) : []);
  if (parents.length > 2) {
    const [un, um] = await Promise.all([
      g(["diff-tree", "-r", "--root", "--no-commit-id", "-M", "-z", "--name-status", parents[2], "--"]),
      g(["diff-tree", "-r", "--root", "--no-commit-id", "-M", "-z", "--numstat", parents[2], "--"]),
    ]);
    if (un.ok) {
      const rows = fileRows(parseNameStatusZ(un.out), um.ok ? parseNumstatZ(um.out) : []);
      for (const f of rows) files.push({ ...f, untracked: true, stashUntracked: true });
    }
  }
  return { ok: true, hash: h, files };
}

/** One file's changes in a stash, parsed as for a commit file: tracked differences against the stash's first
 *  parent, or an untracked file from its third parent. Read only. */
export async function stashFileDiff(folder, hash, file, { on = null, timer = null } = {}) {
  const h = isHash(hash);
  if (!h || !file?.path) return { ok: false, kind: "git", sentence: "That stash file is not known." };
  const g = await folderGit(folder, on, timer);
  const par = await g(["show", "-s", "--format=%P", h]);
  if (!par.ok) return par;
  const parents = par.out.trim().split(/\s+/).filter(Boolean);
  if (!parents.length) return { ok: false, kind: "no-stash", sentence: "That stash is no longer there." };
  const names = [...new Set([file.origPath, file.path].filter(Boolean))].map(literal);
  let r;
  if (file.stashUntracked || file.untracked) {
    if (parents.length < 3) return { ok: false, kind: "git", sentence: "That stash has no untracked files." };
    r = await g(["show", "--format=", "--no-ext-diff", "--no-textconv", "--unified=3", parents[2], "--", ...names], { timeout: GIT_LIMITS.status });
  } else {
    r = await g(["diff", parents[0], h, "--no-ext-diff", "--no-textconv", "--unified=3", "-M", "--", ...names], { timeout: GIT_LIMITS.status });
  }
  if (!r.ok) return r;
  const parsed = parseDiff(r.out);
  const cut = Boolean(parsed.cut) || (r.out?.length ?? 0) >= DIFF_CAP - 4096;
  return { ok: true, text: r.out, diff: parsed, cut };
}

/** Stashes the uncommitted changes: tracked ones, and untracked ones when asked (ignored files are never taken:
 *  no --all). The branch and HEAD are read again first; a changed state, a merge/rebase under way, or nothing
 *  to save each say so and run nothing. */
export async function stashPush(folder, { on = null, timeout = null, message = "", untracked = true, expected = null, timer = null } = {}) {
  return runWrite(folder, {
    on, what: "stashPush", timeout, timer,
    expect: (state) => {
      const blocked = blockOf(state);
      if (blocked) return blocked;
      if (expected && (state.branch !== expected.branch || (expected.head && state.head !== expected.head))) {
        return { ok: false, kind: "changed", sentence: "The branch or HEAD changed since you looked. Nothing was stashed." };
      }
      return null;
    },
  }, async (run, state) => {
    const tracked = (state.staged ?? 0) + (state.unstaged ?? 0);
    const all = tracked + (state.untracked ?? 0);
    if (all === 0) return { ok: true, kind: "nothing", sentence: "Nothing to stash: there are no uncommitted changes." };
    if (!untracked && tracked === 0) return { ok: true, kind: "nothing", sentence: "Nothing to stash: only untracked files changed, and they are not included." };
    const cmd = stashPushCommand({ message, untracked });
    const r = await run(cmd);
    if (!r.ok) return r;
    if (/No local changes to save/i.test(`${r.out}\n${r.err}`)) return { ok: true, kind: "nothing", sentence: "Nothing to stash: there were no changes to save." };
    const ref = await readRef(folder, "refs/stash", on, timer);
    return { ok: true, kind: "ok", stash: ref.ok ? ref.sha : null, sentence: untracked ? "Stashed your changes, untracked files included." : "Stashed your changes." };
  });
}

/** Pops a stash by its commit id (the list is looked up again right before: present by that id, never only by its
 *  number). A conflict keeps the stash and lists the files in conflict in the sentence; an untracked file that
 *  would be overwritten is git's refusal in plain words, stash kept. */
export async function stashPop(folder, hash, { on = null, timeout = null, expected = null, timer = null } = {}) {
  const h = isHash(hash);
  if (!h) return { ok: false, kind: "no-stash", sentence: "That stash is no longer there. Nothing was changed." };
  return runWrite(folder, {
    on, what: "stashPop", timeout, timer,
    expect: (state) => {
      const blocked = blockOf(state);
      if (blocked) return blocked;
      if (expected && (state.branch !== expected.branch || (expected.head && state.head !== expected.head))) {
        return { ok: false, kind: "changed", sentence: "The branch or HEAD changed since you looked. Nothing was popped." };
      }
      return null;
    },
  }, async (run) => {
    const g = await folderGit(folder, on, timer);
    const readList = async () => {
      const list = await g(["stash", "list", "--format=%H%x00%gd"]);
      if (!list.ok) return list;
      const rows = list.out.split("\n").filter(Boolean).map((l) => l.split("\0"));
      return { ok: true, rows, hashes: rows.map(([sha]) => sha) };
    };
    const first = await readList();
    if (!first.ok) return first;
    if (!first.hashes.includes(h)) return { ok: false, kind: "no-stash", sentence: "That stash is no longer there. Nothing was changed." };
    // Apply by the stash's own commit id. Apply never drops the entry, so a conflict or a doubt leaves it there.
    const applyCmd = stashApplyCommand(h);
    if (!applyCmd) return { ok: false, kind: "no-stash", sentence: "That stash is no longer there. Nothing was changed." };
    const applied = await run(applyCmd);
    if (!applied.ok) {
      if (applied.kind === "conflict") {
        const u = await g(["diff", "--name-only", "--diff-filter=U", "-z", "--"]);
        const files = u.ok ? u.out.split("\0").filter(Boolean) : [];
        return { ok: false, kind: "conflict", files, sentence: conflictSentence(files), detail: applied.detail ?? "" };
      }
      if (applied.kind === "timeout") return { ...applied, timeoutContext: { stashHash: h } };
      return applied;
    }
    // Apply succeeded. Read the list, then check the number once more directly before the drop.
    const again = await readList();
    if (!again.ok) {
      return { ok: true, kind: "ok", sentence: `Applied the stash, but the list could not be read to drop it; the chosen stash ${h.slice(0, 7)} is still listed.`, detail: again.detail };
    }
    if (!again.hashes.includes(h)) {
      return { ok: true, kind: "ok", sentence: `Applied the stash; it was no longer in the list, so nothing was dropped. The chosen stash ${h.slice(0, 7)} is no longer listed.` };
    }
    const check = await readList();
    if (!check.ok) {
      return { ok: true, kind: "ok", sentence: `Applied the stash, but the list could not be read to check the number before the drop; the chosen stash ${h.slice(0, 7)} is still listed.`, detail: check.detail };
    }
    const at = check.hashes.indexOf(h);
    if (at < 0) {
      return { ok: true, kind: "ok", sentence: `Applied the stash; it was no longer in the list just before the drop, so nothing was dropped. The chosen stash ${h.slice(0, 7)} is no longer listed.` };
    }
    const dropCmd = stashDropCommand({ hash: h, number: at });
    if (!dropCmd) return { ok: true, kind: "ok", sentence: `Applied the stash, but no drop could be built; the chosen stash ${h.slice(0, 7)} is still listed.` };
    const beforeHashes = check.hashes;
    const dropped = await run(dropCmd);
    if (!dropped.ok) {
      if (dropped.kind === "timeout") return { ...dropped, timeoutContext: { stashHash: h } };
      if (dropped.kind === "no-stash") {
        return { ok: true, kind: "ok", sentence: `Applied the stash; it was no longer in the list at the drop, so nothing was dropped. The chosen stash ${h.slice(0, 7)} is no longer listed.` };
      }
      const afterFail = await readList();
      const listed = afterFail.ok ? afterFail.hashes.includes(h) : null;
      const tail = listed === true
        ? `The chosen stash ${h.slice(0, 7)} is still listed.`
        : listed === false
          ? `The chosen stash ${h.slice(0, 7)} is no longer listed.`
          : `It is not known whether the chosen stash ${h.slice(0, 7)} is still listed.`;
      const sentence = `Applied the stash, but dropping it did not finish. ${tail}`.replace(/\s+/g, " ").trim();
      return { ok: true, kind: "ok", sentence, detail: dropped.detail || dropped.sentence || "" };
    }
    // What did our drop remove? Git prints the full id of the entry it dropped in every language (only the words
    // around it differ), so the id is taken by its form (one 40 or 64 hex id). Without an id the listings before
    // and after the drop are compared.
    const after = await readList();
    const output = `${dropped.out ?? ""}\n${dropped.err ?? ""}`;
    const idsOut = new Set();
    const idRe = /(?:^|[^0-9a-f])([0-9a-f]{64}|[0-9a-f]{40})(?![0-9a-f])/gi;
    let mm;
    while ((mm = idRe.exec(output))) idsOut.add(mm[1].toLowerCase());
    const printed = idsOut.size === 1 ? [...idsOut][0] : "";
    const afterHashes = after.ok ? after.hashes : null;
    const afterSet = new Set(afterHashes ?? []);
    const gone = after.ok ? beforeHashes.filter((sha) => !afterSet.has(sha)) : [];
    const goneUnique = [...new Set(gone)];
    let ours = null;
    if (printed) ours = printed;
    else if (goneUnique.length === 1) ours = goneUnique[0];
    const extras = goneUnique.filter((id) => id !== ours);
    const chosenText = afterHashes ? (afterSet.has(h) ? `The chosen stash ${h.slice(0, 7)} is still listed.` : `The chosen stash ${h.slice(0, 7)} is no longer listed.`) : "";
    const extrasText = extras.length
      ? `Other stashes also left the list at the same time: ${extras.map((id) => `${id.slice(0, 7)} (${id})`).join(", ")} — restore one with git stash store <id> in the terminal if that was not meant to go.`
      : "";
    if (ours === h) {
      const sentence = extras.length ? `Popped the stash. ${extrasText}` : "Popped the stash.";
      return { ok: true, kind: "ok", number: at, sentence: sentence.replace(/\s+/g, " ").trim() };
    }
    if (ours && ours !== h) {
      let message = "";
      try { const subj = await g(["show", "-s", "--format=%s", ours]); if (subj.ok) message = subj.out.trim(); } catch { /* keep no message */ }
      const storeCmd = stashStoreCommand({ hash: ours, message });
      let restored = false;
      if (storeCmd) { const st = await run(storeCmd); restored = st.ok; }
      const head = restored
        ? "The stash was applied, but another stash had taken that number in between and was dropped instead; it was put back at once."
        : `The stash was applied, but another stash had taken that number in between and was dropped instead; it could not be put back — its id is ${ours}. Use git stash store <id> in the terminal to restore it.`;
      const sentence = [head, chosenText, extrasText].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
      return { ok: true, kind: "ok", sentence, detail: dropped.detail ?? undefined };
    }
    if (!after.ok) {
      const sentence = `Applied the stash, but the list could not be read after the drop, so it is not known what was dropped; nothing was put back.${printed ? ` Git printed ${printed}.` : ""} It is not known whether the chosen stash ${h.slice(0, 7)} is still listed. If another stash went, it may be found with git fsck --unreachable --no-reflogs and put back with git stash store <id>.`.replace(/\s+/g, " ").trim();
      return { ok: true, kind: "ok", sentence, detail: after.detail };
    }
    if (goneUnique.length === 0 && afterSet.has(h)) {
      // No dropped id could be read and the chosen stash is still listed: another stash (for example one pushed
      // just before the drop) may have been dropped instead. Say so plainly and how to find it.
      const sentence = `Applied the stash; the chosen stash ${h.slice(0, 7)} is still listed. Another stash may have been dropped instead (for example one pushed just before the drop); if so, its commit may be found with git fsck --unreachable --no-reflogs and put back with git stash store <id>.`;
      return { ok: true, kind: "ok", sentence };
    }
    if (goneUnique.length === 0) {
      return { ok: true, kind: "ok", sentence: `Applied the stash; the operation could not be confirmed. ${chosenText}`.replace(/\s+/g, " ").trim() };
    }
    const ids = goneUnique.map((id) => `${id.slice(0, 7)} (${id})`).join(", ");
    const sentence = `Applied the stash, but more than one entry left the list at the same time and no dropped id could be read, so nothing was put back. Gone: ${ids}. Restore any you need with git stash store <id> in the terminal. ${chosenText}`.replace(/\s+/g, " ").trim();
    return { ok: true, kind: "ok", sentence };
  });
}
