// The only file that runs git. Reading only: the repository, its log, status, changed files and diffs.
// Every call goes through exec with an argument list, on the space's own machine; --no-optional-locks,
// core.fsmonitor=false, --no-ext-diff and --no-textconv keep reading from changing the repository or running
// anything of it. A path is always after "--" and given as a literal pathspec, so a name is never read as an
// option. Nothing here writes, fetches, switches or installs hooks.
import { exec, readTextFile } from "herdr";
import {
  fileRows, parseDiff, parseLog, parseNameStatusZ, parseNumstatZ, parseStatusZ, reflogTime, repoNameFromRemote,
} from "./git-model.js";

const GIT = ["--no-optional-locks", "--no-pager", "-c", "core.fsmonitor=false", "-c", "core.quotePath=false", "-c", "color.ui=false"];
export const NO_GIT = "Git is not installed here, or not in the PATH. Install git and try again.";
export const NO_REPO = "No repository here. Open a terminal in a project folder, or make one with git init.";
export const UNTRUSTED = "Git does not trust this folder's owner (dubious ownership). Ask your administrator about the folder's owner; Meoworc adds no exception.";
export const TOO_OLD = "Git is too old for this panel. Update git and try again.";
export const NO_FOLDER = "That folder is not there any more.";

const base = (p) => String(p).replaceAll("\\", "/").split("/").filter(Boolean).pop() ?? String(p);
const slashPath = (p) => String(p ?? "").replaceAll("\\", "/");
const trimEnd = (p) => slashPath(p).replace(/\/+$/, "");

/** git's own words for a failure, with any sign-in in an address removed and kept short. */
export function safeDetail(text) {
  return String(text ?? "").replace(/(\w+:\/\/)[^/@\s]+@/g, "$1…@").split("\n").map((l) => l.trimEnd()).filter(Boolean).slice(0, 8).join("\n").slice(0, 800);
}

/** One sentence for git's failure, and its kind. Pure, so Node can test the words. */
export function classifyGitError(stderr, { on = null } = {}) {
  const s = String(stderr ?? ""), detail = safeDetail(s);
  if (/not a git repository/i.test(s)) return { kind: "none", sentence: NO_REPO, detail };
  if (/dubious ownership|safe\.directory/i.test(s)) return { kind: "untrusted", sentence: UNTRUSTED, detail };
  if (/unknown option|unknown switch|usage: git|is not a git command/i.test(s)) {
    if (/no-optional-locks|no-pager|path-format|no-show-signature|no-ext-diff|no-textconv|no-index/i.test(s)) return { kind: "old", sentence: TOO_OLD, detail };
  }
  if (/no such file or directory|no such folder|not a directory|cannot change to|chdir/i.test(s) && /folder|cwd|directory/i.test(s)) return { kind: "nofolder", sentence: NO_FOLDER, detail };
  if (on && /unreachable|offline|not connected|cannot connect|no route|timed out/i.test(s)) return { kind: "machine", sentence: `The machine ${on} cannot be reached now.`, detail };
  return { kind: "git", sentence: "Git could not do that.", detail };
}

async function git(folder, args, { on = null, timeout = 15_000, allowDiff = false } = {}) {
  let r;
  try {
    r = await exec("git", [...GIT, ...args], { cwd: folder, timeout, on: on ?? undefined });
  } catch (e) {
    const msg = e?.message ?? String(e);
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
  const c = classifyGitError(r.stderr, { on });
  if (c.kind === "git" && /ENOENT|not found/i.test(`${r.stderr ?? ""}`) && /^git:/m.test(`${r.stderr ?? ""}${r.stdout ?? ""}`)) return { ok: false, kind: "no-git", sentence: NO_GIT, detail: safeDetail(r.stderr) };
  return { ok: false, kind: c.kind, sentence: c.sentence, ...(c.detail ? { detail: c.detail } : {}) };
}

/** A path as a literal pathspec: git takes every character as it is, never as a pattern or an option. */
const literal = (p) => `:(literal)${p}`;

async function textThere(folder, name, on) {
  try { return (await readTextFile(`${trimEnd(folder)}/${name}`, { on: on ?? undefined })) !== null; } catch { return false; }
}

async function remotesOf(root, on) {
  const r = await git(root, ["remote"], { on });
  return r.ok ? r.out.split("\n").map((s) => s.trim()).filter(Boolean) : [];
}

/** A repository folder: its top level (or the git folder of a bare repository), name, branch, head, upstream,
 *  ahead/behind, the state of a merge or rebase, and when the remote was last fetched. */
export async function probe(folder, { on = null } = {}) {
  const first = await git(folder, ["rev-parse", "--path-format=absolute", "--absolute-git-dir", "--git-common-dir", "--is-bare-repository", "--is-inside-work-tree"], { on });
  if (!first.ok) return { ok: false, kind: first.kind, sentence: first.sentence, detail: first.detail };
  const [gitDirRaw, commonDirRaw, bareRaw, insideRaw] = first.out.trim().split("\n");
  const bare = bareRaw === "true";
  const gitDir = trimEnd(gitDirRaw);
  const commonDir = trimEnd(commonDirRaw || gitDirRaw);
  let root = gitDir;
  if (!bare) {
    const t = await git(folder, ["rev-parse", "--show-toplevel"], { on });
    if (!t.ok) return { ok: false, kind: t.kind, sentence: t.sentence, detail: t.detail };
    root = t.out.trim();
  }
  let s, branch, oid, upstream = null, upstreamGone = false;
  if (bare) {
    const b = await git(root, ["rev-parse", "--abbrev-ref", "HEAD"], { on });
    branch = b.ok && b.out.trim() && b.out.trim() !== "HEAD" ? b.out.trim() : null;
    const o = await git(root, ["rev-parse", "--verify", "-q", "HEAD"], { on });
    oid = o.ok ? o.out.trim() || null : null;
    s = { branch, oid, ahead: 0, behind: 0, entries: [], staged: 0, unstaged: 0, untracked: 0, conflicted: 0 };
  } else {
    const st = await status(root, { on });
    if (!st.ok) return { ok: false, kind: st.kind, sentence: st.sentence, detail: st.detail };
    s = st.status;
    branch = s.branch; oid = s.oid; upstream = s.upstream;
    if (upstream) {
      const up = await git(root, ["rev-parse", "--verify", "-q", `refs/remotes/${upstream}`], { on });
      upstreamGone = !up.ok;
    }
  }
  const head = await git(root, ["rev-parse", "--short", "HEAD"], { on });
  const remotes = await remotesOf(root, on);
  const remote = remotes.includes("origin") ? "origin" : remotes[0] ?? null;
  let url = null;
  if (remote) {
    const u = await git(root, ["config", "--get", `remote.${remote}.url`], { on });
    url = u.ok ? u.out.trim() || null : null;
  }
  const repoName = repoNameFromRemote(url) ?? base(bare ? root.replace(/\.git$/i, "") : root);
  let fetchAt = null;
  if (remote) {
    let ref = upstream && !upstreamGone ? `refs/remotes/${upstream}` : null;
    if (!ref) {
      const refs = await git(root, ["for-each-ref", "--count=1", "--sort=-committerdate", "--format=%(refname)", `refs/remotes/${remote}`], { on });
      ref = refs.ok ? refs.out.trim().split("\n")[0] || null : null;
    }
    if (ref) {
      const rl = await git(root, ["reflog", "show", "--date=unix", "-n", "1", "--format=%gd", ref], { on });
      fetchAt = rl.ok ? reflogTime(rl.out) : null;
    }
  }
  const state = {
    merge: await textThere(gitDir, "MERGE_HEAD", on),
    rebase: (await textThere(gitDir, "rebase-merge/head-name", on)) || (await textThere(gitDir, "rebase-apply/head-name", on)),
    cherryPick: await textThere(gitDir, "CHERRY_PICK_HEAD", on),
    revert: await textThere(gitDir, "REVERT_HEAD", on),
  };
  return {
    ok: true, folder: root, gitDir, commonDir, worktree: !bare && trimEnd(commonDir) !== trimEnd(gitDir), bare,
    shallow: await textThere(gitDir, "shallow", on), repoName, remote, remotes, url,
    branch, detached: !branch && Boolean(oid), headShort: head.ok ? head.out.trim() || null : null,
    empty: !oid, upstream, upstreamGone, ahead: s.ahead ?? 0, behind: s.behind ?? 0,
    staged: s.staged ?? 0, unstaged: s.unstaged ?? 0, untracked: s.untracked ?? 0, conflicted: s.conflicted ?? 0,
    entries: s.entries ?? [], fetchAt, state,
  };
}

/** The branch, upstream and changed paths of a work tree, from git status --porcelain=v2 --branch -z. */
export async function status(folder, { on = null } = {}) {
  const r = await git(folder, ["status", "--porcelain=v2", "--branch", "--untracked-files=normal", "-z"], { on, timeout: 20_000 });
  if (!r.ok) return r;
  return { ok: true, status: parseStatusZ(r.out) };
}

/** A page of commits newest first, with parents, labels and the full message; `more` says another page exists. */
export async function log(folder, { skip = 0, count = 40, on = null, remotes = [] } = {}) {
  const r = await git(folder, ["log", "-z", "-n", String(count + 1), "--skip", String(skip), "--topo-order",
    "--format=%H%x00%P%x00%an%x00%ae%x00%at%x00%ct%x00%D%x00%s%x00%B", "HEAD", "--"], { on, timeout: 20_000 });
  if (!r.ok) {
    if (r.kind === "git" && /unknown revision|ambiguous argument 'HEAD'|does not have any commits|bad revision/i.test(`${r.detail ?? ""}`)) return { ok: true, commits: [], more: false };
    return { ok: false, kind: r.kind, sentence: r.sentence, detail: r.detail };
  }
  const all = parseLog(r.out, { remotes });
  return { ok: true, commits: all.slice(0, count), more: all.length > count };
}

/** How many commits the current branch has. 0 when there is none yet (or it cannot be read). */
export async function commitCount(folder, { on = null } = {}) {
  const r = await git(folder, ["rev-list", "--count", "HEAD", "--"], { on });
  return r.ok ? Number(r.out.trim()) || 0 : 0;
}

/** How many local and remote branches and stashes there are (the tabs' counts). */
export async function counts(folder, { on = null } = {}) {
  const [refs, stash] = await Promise.all([
    git(folder, ["for-each-ref", "--format=%(refname)", "refs/heads", "refs/remotes"], { on }),
    git(folder, ["stash", "list", "--format=%H"], { on }),
  ]);
  const list = refs.ok ? refs.out.split("\n").map((s) => s.trim()).filter((s) => s && !s.endsWith("/HEAD")) : [];
  return { branches: list.length, stashes: stash.ok ? stash.out.split("\n").filter((s) => s.trim()).length : 0 };
}

/** The changed files of one commit: kind, name, folder, added and removed lines. A merge commit is read
 *  against its first parent (`parents` comes from the log row), as its own diff. */
export async function commitFiles(folder, hash, { parents = null, on = null } = {}) {
  const range = parents && parents.length > 1 ? [parents[0], hash] : [hash];
  const shared = ["diff-tree", "-r", "-M", "-z", ...(range.length === 1 ? ["--root", "--no-commit-id"] : [])];
  const [names, nums] = await Promise.all([
    git(folder, [...shared, "--name-status", ...range, "--"], { on }),
    git(folder, [...shared, "--numstat", ...range, "--"], { on }),
  ]);
  if (!names.ok) return names;
  if (!nums.ok) return nums;
  return { ok: true, files: fileRows(parseNameStatusZ(names.out), parseNumstatZ(nums.out)) };
}

/** The uncommitted changed files, as Staged and Not staged (untracked files count as Not staged, added). */
export async function uncommittedFiles(folder, st, { on = null } = {}) {
  const [sn, sm, un, um, others] = await Promise.all([
    git(folder, ["diff", "--cached", "-M", "--name-status", "-z", "--"], { on }),
    git(folder, ["diff", "--cached", "-M", "--numstat", "-z", "--"], { on }),
    git(folder, ["diff", "-M", "--name-status", "-z", "--"], { on }),
    git(folder, ["diff", "-M", "--numstat", "-z", "--"], { on }),
    git(folder, ["ls-files", "--others", "--exclude-standard", "-z", "--"], { on }),
  ]);
  if (!sn.ok) return sn;
  if (!un.ok) return un;
  const staged = fileRows(parseNameStatusZ(sn.out), sm.ok ? parseNumstatZ(sm.out) : []);
  const unstaged = fileRows(parseNameStatusZ(un.out), um.ok ? parseNumstatZ(um.out) : []);
  const allUntracked = others.ok ? others.out.split("\0").filter(Boolean) : [];
  const shownUntracked = allUntracked.slice(0, 40);
  const stats = await Promise.all(shownUntracked.map((p) => noIndexNumstat(folder, p, on)));
  shownUntracked.forEach((p, i) => {
    const stat = stats[i];
    unstaged.push({
      path: p, origPath: null, code: "?", letter: "A", word: "Added", name: base(p), folder: dirOf(p),
      added: stat ? stat.added : null, removed: stat ? stat.removed : null,
      binary: Boolean(stat && stat.added === null && stat.removed === null), untracked: true,
    });
  });
  const total = (files) => files.reduce((t, f) => ({ added: t.added + (f.added ?? 0), removed: t.removed + (f.removed ?? 0) }), { added: 0, removed: 0 });
  return { ok: true, staged, unstaged, totals: { staged: total(staged), unstaged: total(unstaged) }, untrackedTotal: allUntracked.length };
}
const dirOf = (p) => { const s = String(p).replaceAll("\\", "/"), at = s.lastIndexOf("/"); return at > 0 ? s.slice(0, at) : ""; };

const DEV_NULL = ["/dev/null", "NUL"];
async function noIndexNumstat(folder, path, on) {
  for (const nil of DEV_NULL) {
    const r = await git(folder, ["diff", "--no-index", "--numstat", "-z", "--", nil, path], { on, allowDiff: true, timeout: 10_000 }).catch(() => ({ ok: false }));
    if (r.ok && r.out) {
      const row = parseNumstatZ(r.out)[0];
      if (row) return row;
    }
  }
  return null;
}

/** One file's unified diff, parsed: a commit's file (a merge's against its first parent), a staged or unstaged
 *  file, or an untracked file. */
export async function fileDiff(folder, target, { on = null } = {}) {
  const names = [...new Set([target.origPath, target.path].filter(Boolean))];
  let args, allowDiff = false;
  if (target.untracked) {
    for (const nil of DEV_NULL) {
      const r = await git(folder, ["diff", "--no-index", "--no-ext-diff", "--no-textconv", "--unified=3", "--", nil, target.path], { on, timeout: 20_000, allowDiff: true });
      if (r.ok) return { ok: true, text: r.out, diff: parseDiff(r.out) };
      if (nil === DEV_NULL[DEV_NULL.length - 1]) return r;
    }
    return { ok: false, kind: "git", sentence: "Git could not do that." };
  }
  if (target.commit) {
    if (target.base) args = ["diff", target.base, target.commit, "--no-ext-diff", "--no-textconv", "--unified=3", "-M", "--", ...names.map(literal)];
    else args = ["show", "--format=", "--no-ext-diff", "--no-textconv", "--unified=3", "-M", target.commit, "--", ...names.map(literal)];
  } else {
    args = ["diff", ...(target.staged ? ["--cached"] : []), "--no-ext-diff", "--no-textconv", "--unified=3", "-M", "--", ...names.map(literal)];
  }
  const r = await git(folder, args, { on, timeout: 20_000, allowDiff });
  if (!r.ok) return r;
  return { ok: true, text: r.out, diff: parseDiff(r.out) };
}
