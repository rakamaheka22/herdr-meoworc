// The only file that runs git. Reading only: the repository, its log, status, changed files and diffs.
// Every call goes through exec with an argument list, on the space's own machine; --no-optional-locks,
// core.fsmonitor=false, --no-pager, --no-ext-diff and --no-textconv keep reading from changing the repository or
// running anything of it, and every configured filter driver is cleared (clean, smudge, process, required), so
// a repository's own scripts (Git LFS's clean filter among them) never run. A path is always after "--" and
// given as a literal pathspec, so a name is never read as an option. Nothing here writes, fetches, switches or
// installs hooks.
import { exec, readTextFile } from "herdr";
import {
  attachLabels, fileRows, parseDiff, parseForEachRef, parseLog, parseNameStatusZ, parseNumstatZ, parseStatusZ,
  reflogTime, repoNameFromRemote, untrackedFilesFromZ,
} from "./git-model.js";
import { WRITE_TIMEOUTS, writeFailure, writePrefix, writeTimeout } from "./git-write-model.js";

const GIT = ["--no-optional-locks", "--no-pager", "-c", "core.fsmonitor=false", "-c", "core.quotePath=false", "-c", "color.ui=false", "-c", "log.showSignature=false"];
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
async function filterArgs(folder, on) {
  let r;
  try {
    r = await exec("git", [...GIT, "config", "--name-only", "-z", "--get-regexp", "^filter\\."], { cwd: folder, on: on ?? undefined, timeout: 5000 });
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

async function git(folder, args, { on = null, filters = [], timeout = 15_000, allowDiff = false } = {}) {
  let r;
  try {
    r = await exec("git", [...GIT, ...filters, ...args], { cwd: folder, timeout, on: on ?? undefined });
  } catch (e) {
    const msg = e?.message ?? String(e);
    if (e?.killed || /timed? ?out|ETIMEDOUT|timeout/i.test(msg)) return { ok: false, kind: "timeout", sentence: "Git took too long.", detail: safeDetail(msg) };
    if (on && /unreachable|offline|not connected|cannot connect|no route|timed out/i.test(msg)) {
      return { ok: false, kind: "machine", sentence: `The machine ${on} cannot be reached now.`, detail: safeDetail(msg) };
    }
    if (/no such folder|not a directory|cannot change to|chdir/i.test(msg) || (/ENOENT/i.test(msg) && /cwd|chdir|folder|directory/i.test(msg) && !/spawn\s+\S+\s+ENOENT/i.test(msg))) {
      return { ok: false, kind: "nofolder", sentence: NO_FOLDER, detail: safeDetail(msg) };
    }
    return { ok: false, kind: "no-git", sentence: NO_GIT, detail: safeDetail(msg) };
  }
  if (r.code === 0) return { ok: true, out: r.stdout };
  if (allowDiff && r.code === 1 && !(r.stderr && r.stderr.trim()) && (r.stdout ?? "").trim()) return { ok: true, out: r.stdout };
  const c = classifyGitError(r.stderr, { on, code: r.code });
  if (c.kind === "git" && /ENOENT|not found/i.test(`${r.stderr ?? ""}`) && /^git:/m.test(`${r.stderr ?? ""}${r.stdout ?? ""}`)) return { ok: false, kind: "no-git", sentence: NO_GIT, detail: safeDetail(r.stderr) };
  return { ok: false, kind: c.kind, sentence: c.sentence, ...(c.detail ? { detail: c.detail } : {}) };
}

/** git for one folder, with the filter drivers cleared once for the whole operation. */
async function folderGit(folder, on) {
  const filters = await filterArgs(folder, on);
  return (args, opts = {}) => git(folder, args, { on, filters, ...opts });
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

/** A repository folder: its top level (or the git folder of a bare repository), name, branch, head, upstream,
 *  ahead/behind, the state of a merge or rebase, and when the remote was last fetched. */
export async function probe(folder, { on = null } = {}) {
  const g = await folderGit(folder, on);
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
      g(["status", "--porcelain=v2", "--branch", "--untracked-files=no", "-z"], { timeout: 20_000 }),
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
  };
  // A linked worktree keeps `shallow` in the common git folder; a submodule or main repo has it in its own.
  const shallow = (await textThere(commonDir, "shallow", on)) || (await textThere(gitDir, "shallow", on));
  return {
    ok: true, folder: root, gitDir, commonDir, worktree: !bare && trimEnd(commonDir) !== trimEnd(gitDir), bare,
    shallow, repoName, remote, remotes, url,
    branch, detached: !branch && Boolean(oid), headShort: head.ok ? head.out.trim() || null : null,
    empty: !oid, upstream, upstreamGone, ahead: s.ahead ?? 0, behind: s.behind ?? 0,
    staged: s.staged ?? 0, unstaged: s.unstaged ?? 0, untracked, untrackedCapped, conflicted: s.conflicted ?? 0,
    entries: s.entries ?? [], fetchAt, state,
  };
}

/** The branch, upstream and changed paths of a work tree, from git status --porcelain=v2 --branch -z. */
export async function status(folder, { on = null } = {}) {
  const g = await folderGit(folder, on);
  const r = await g(["status", "--porcelain=v2", "--branch", "--untracked-files=normal", "-z"], { timeout: 20_000 });
  if (!r.ok) return r;
  return { ok: true, status: parseStatusZ(r.out) };
}

/** One page of commits newest first, with parents, exact labels from for-each-ref and the full message. */
export async function log(folder, { skip = 0, count = 40, on = null } = {}) {
  const g = await folderGit(folder, on);
  const [r, refs, head] = await Promise.all([
    g(["log", "-z", "-n", String(count + 1), "--skip", String(skip), "--date-order",
      "--format=%H%x00%P%x00%an%x00%ae%x00%at%x00%ct%x00%s%x00%B", "HEAD", "--"], { timeout: 20_000 }),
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
export async function commitCount(folder, { on = null } = {}) {
  const g = await folderGit(folder, on);
  const r = await g(["rev-list", "--count", "HEAD", "--"]);
  return r.ok ? Number(r.out.trim()) || 0 : 0;
}

/** How many local and remote branches and stashes there are (the tabs' counts). */
export async function counts(folder, { on = null } = {}) {
  const g = await folderGit(folder, on);
  const [refs, stash] = await Promise.all([
    g(["for-each-ref", "--format=%(refname)%00%(symref)", "refs/heads", "refs/remotes"]),
    g(["stash", "list", "--format=%H"]),
  ]);
  const list = refs.ok ? refs.out.split("\n").map((s) => s.split("\0")).filter(([full, sym]) => full && !full.endsWith("/HEAD") && !sym) : [];
  return { branches: list.length, stashes: stash.ok ? stash.out.split("\n").filter((s) => s.trim()).length : 0 };
}

/** The changed files of one commit: kind, name, folder, added and removed lines. A merge commit is read
 *  against its first parent (`parents` comes from the log row), as its own diff. */
export async function commitFiles(folder, hash, { parents = null, on = null } = {}) {
  const g = await folderGit(folder, on);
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
export async function uncommittedFiles(folder, st, { on = null } = {}) {
  const g = await folderGit(folder, on);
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
export async function fileDiff(folder, target, { on = null } = {}) {
  const g = await folderGit(folder, on);
  const names = [...new Set([target.origPath, target.path].filter(Boolean))];
  let r;
  if (target.untracked) {
    for (const nil of DEV_NULL) {
      r = await g(["diff", "--no-index", "--no-ext-diff", "--no-textconv", "--unified=3", "--", nil, target.path], { timeout: 20_000, allowDiff: true });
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
    r = await g(args, { timeout: 20_000 });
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

/** The state a write is compared against, read again right before it runs. */
export async function freshState(folder, { on = null } = {}) {
  return probe(folder, { on });
}

/** The person's own core.sshCommand (read only; null when unset). GIT_SSH_COMMAND in their environment still
 *  wins over core.sshCommand, so their environment command is kept too. */
async function readSshCommand(folder, on) {
  try {
    const r = await exec("git", ["--no-pager", "config", "--get", "core.sshCommand"], { cwd: folder, timeout: 5000, on: on ?? undefined });
    const value = r.code === 0 ? String(r.stdout ?? "").trim() : "";
    return value || null;
  } catch { return null; }
}

/** Runs one write git command with the write settings and the time limit, and turns a failure into one plain
 *  sentence (Details without secrets). Never shell words: args is a list and is passed through as it is. */
async function writeGit(folder, args, { on = null, what = "", timeout = 60_000, ssh = null, mirrorRemote = null } = {}) {
  const full = [...writePrefix({ sshCommand: ssh, mirrorRemote }), ...args];
  let r;
  try {
    r = await exec("git", full, { cwd: folder, timeout, on: on ?? undefined });
  } catch (e) {
    const msg = e?.message ?? String(e);
    const detail = safeDetail(msg) || undefined;
    if (e?.killed || /timed? ?out|ETIMEDOUT|timeout/i.test(msg)) return { ok: false, kind: "timeout", sentence: writeTimeout(what), detail };
    const c = classifyGitError(msg, { on });
    if (c.kind !== "git") return { ok: false, kind: c.kind, sentence: c.sentence, detail };
    if (/no such folder|not a directory|cannot change to|chdir/i.test(msg)) return { ok: false, kind: "nofolder", sentence: NO_FOLDER, detail };
    return { ok: false, kind: "no-git", sentence: NO_GIT, detail };
  }
  if (r.code === 0) return { ok: true, out: String(r.stdout ?? ""), err: String(r.stderr ?? "") };
  const stderr = String(r.stderr ?? "");
  const detail = safeDetail(stderr) || undefined;
  const c = classifyGitError(stderr, { on, code: r.code });
  if (c.kind !== "git") return { ok: false, kind: c.kind, sentence: c.sentence, detail };
  if (/is not a git command/i.test(stderr)) return { ok: false, kind: "old", sentence: TOO_OLD, detail };
  const w = writeFailure(stderr, { what, code: r.code });
  return { ok: false, kind: w.kind, sentence: w.sentence, ...(detail ? { detail } : {}) };
}

/** The one write runner: refuses while another write runs (one at a time), reads the state again right before,
 *  lets `expect(fresh)` refuse when the state changed meanwhile (nothing runs then), and hands `work` the run
 *  function and that fresh state. `timeout` is per command by default (WRITE_TIMEOUTS); tests pass shorter limits. */
export async function runWrite(folder, { on = null, what = "", timeout = null, expect = null, mirrorRemote = null } = {}, work) {
  if (currentWrite) return { ok: false, kind: "busy", sentence: "Another git action is already running. Wait for it to finish." };
  if (typeof work !== "function") return { ok: false, kind: "git", sentence: "Git could not do that." };
  const lock = { what, folder };
  currentWrite = lock;
  try {
    const state = await freshState(folder, { on });
    if (!state.ok) return { ok: false, kind: state.kind, sentence: state.sentence, ...(state.detail ? { detail: state.detail } : {}) };
    if (typeof expect === "function") {
      const refusal = expect(state);
      if (refusal) return refusal;
    }
    const ssh = await readSshCommand(folder, on);
    const limit = Number.isFinite(timeout) && timeout > 0 ? timeout : WRITE_TIMEOUTS[what] ?? 60_000;
    const run = (args, opts = {}) => {
      if (!Array.isArray(args)) return Promise.resolve({ ok: false, kind: "git", sentence: "Git could not do that." });
      return writeGit(folder, args, { on, what, timeout: Number.isFinite(opts.timeout) && opts.timeout > 0 ? opts.timeout : limit, ssh, mirrorRemote: opts.mirrorRemote ?? mirrorRemote });
    };
    return await work(run, state);
  } catch (e) {
    return { ok: false, kind: "git", sentence: "Git could not do that.", detail: safeDetail(e?.message ?? String(e)) };
  } finally {
    if (currentWrite === lock) currentWrite = null;
  }
}
