// The pure write-side model of the Git panel: the exact git argument lists the panel may build (and nothing
// else), how a write keeps the person's own credential helpers and SSH command while forbidding prompts, the
// time limits, and the plain words for git's refusals. No Herdr, no git, no files.
//
// Writes are only: fetch, pull --ff-only, push (never force; one branch, full refspec), switch (a local branch or
// a remote one as a new tracking branch), stash push and stash pop. Never force, drop, delete, reset, clean,
// checkout of paths, merge, rebase or amend.

/** Time limits for writes, in milliseconds: a last resort, not the normal answer to slowness (Herdr caps exec at
 *  10 minutes and stops the limit hard, so the commands that change the folder get the most Herdr allows). */
export const WRITE_TIMEOUTS = Object.freeze({
  fetch: 300_000,
  push: 300_000,
  pull: 600_000,
  switch: 600_000,
  stashPush: 600_000,
  stashPop: 600_000,
});

/** A name git gave us (a remote or a branch), checked and never read as an option: no leading dash, no spaces,
 *  no control characters. Null when it cannot be passed as a plain argument. */
export function safeName(value) {
  const s = typeof value === "string" ? value : "";
  if (!s || s.length > 512 || s.startsWith("-")) return null;
  if (/[\s\u0000-\u001f\u007f]/.test(s)) return null;
  return s;
}

/** A full commit id (SHA-1 or SHA-256), lowercased, or null. */
export function isHash(value) {
  const s = typeof value === "string" ? value : "";
  return /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i.test(s) ? s.toLowerCase() : null;
}

/** SSH settings for a write. The person's own core.sshCommand is kept: BatchMode=yes is only appended when their
 *  command is ssh itself (and not already there), or used for the default ssh when they set none. A wrapper or
 *  other program is left exactly as it is; their GIT_SSH_COMMAND environment wins over core.sshCommand anyway. */
export function sshArgs(sshCommand = null) {
  const own = typeof sshCommand === "string" ? sshCommand.trim() : "";
  if (!own) return ["-c", "core.sshCommand=ssh -o BatchMode=yes"];
  if (!/^ssh(?:\.exe)?(?:\s|$)/i.test(own)) return [];
  if (/\bBatchMode=/.test(own)) return [];
  return ["-c", `core.sshCommand=${own} -o BatchMode=yes`];
}

/** The global settings every write carries: never ask (no terminal prompt, no askpass window), keep the person's
 *  own credential helpers, their own SSH command (with BatchMode where possible), no pager. Filters, hooks and
 *  signing are theirs and are not touched. `mirrorRemote` turns a remote set up as a mirror off for this push, so
 *  a push never mirrors. */
export function writePrefix({ sshCommand = null, mirrorRemote = null } = {}) {
  const mirror = safeName(mirrorRemote);
  return [
    "--no-pager",
    "-c", "credential.interactive=false",
    "-c", "core.askPass=",
    ...sshArgs(sshCommand),
    ...(mirror ? ["-c", `remote.${mirror}.mirror=false`] : []),
  ];
}

/** `git fetch <remote>`: the remote is named from git's own list; plain `git fetch` when no remote is given. */
export function fetchCommand(remote = null) {
  if (remote == null) return ["fetch"];
  const r = safeName(remote);
  return r ? ["fetch", r] : null;
}

/** `git pull --ff-only`: never a merge commit and never a rebase, whatever pull.rebase or pull.ff say. */
export const pullCommand = () => ["pull", "--ff-only"];

/** `git push` of exactly the branch shown, with its full refspec, never tags and never a mirror or remote.*.push. */
export function pushCommand({ remote, local, remoteBranch = local, setUpstream = false } = {}) {
  const r = safeName(remote), l = safeName(local), b = safeName(remoteBranch);
  if (!r || !l || !b) return null;
  return [
    "push", "--no-follow-tags", "--porcelain",
    ...(setUpstream ? ["--set-upstream"] : []),
    r, `refs/heads/${l}:refs/heads/${b}`,
  ];
}

/** `git ls-remote --heads <remote> refs/heads/<branch>`: the read that says whether a pushed branch arrived.
 *  It talks to a remote, so it runs with the write prefix too (no asking, ssh BatchMode where possible). */
export function lsRemoteCommand({ remote, branch } = {}) {
  const r = safeName(remote), b = safeName(branch);
  if (!r || !b) return null;
  return ["ls-remote", "--heads", r, `refs/heads/${b}`];
}

/** Every command that talks to a remote, as samples (each needs writePrefix in front when it runs). */
export function remoteArgumentSamples() {
  const add = (label, args) => (Array.isArray(args) ? { label, args } : null);
  return [
    add("fetch", fetchCommand("origin")),
    add("pull", pullCommand()),
    add("push", pushCommand({ remote: "origin", local: "main" })),
    add("ls-remote", lsRemoteCommand({ remote: "origin", branch: "main" })),
    add("ls-remote awkward", lsRemoteCommand({ remote: "up", branch: "feat/x" })),
    add("ls-remote option-like", lsRemoteCommand({ remote: "--force", branch: "main" })),
  ].filter(Boolean);
}

/** `git switch -- <branch>`: a local branch, named after `--` so it is never read as an option. */
export function switchLocalCommand(branch) {
  const b = safeName(branch);
  return b ? ["switch", "--", b] : null;
}

/** `git switch --track -c <local> refs/remotes/<remote>/<branch>`: a remote branch as a new tracking branch. */
export function switchRemoteCommand({ local, remote, remoteBranch } = {}) {
  const l = safeName(local), r = safeName(remote), b = safeName(remoteBranch);
  if (!l || !r || !b) return null;
  return ["switch", "--track", "-c", l, `refs/remotes/${r}/${b}`];
}

/** `git stash push [--include-untracked] [--message=<text>]`: ignored files are never taken (no --all). The message
 *  is one argument after `--message=`, so leading dashes are text, never options. */
export function stashPushCommand({ message = "", untracked = true } = {}) {
  const out = ["stash", "push"];
  if (untracked) out.push("--include-untracked");
  const text = String(message ?? "").replace(/[\r\n]+/g, " ").trim();
  if (text) out.push(`--message=${text}`);
  return out;
}

/** `git stash apply <commit>`: pop is apply by the stash's own commit id, then a separate drop only after a fresh
 *  listing shows that id (never a plain number taken before another stash could shift it). */
export function stashApplyCommand(hash) {
  const h = isHash(hash);
  return h ? ["stash", "apply", h] : null;
}

/** `git stash drop stash@{<n>}`: the ONE place a drop may be built; the fresh number comes from a listing checked
 *  again right before, and the id git prints is verified against the expected hash. */
export function stashDropCommand({ hash, number } = {}) {
  if (!isHash(hash)) return null;
  if (!Number.isInteger(number) || number < 0 || number > 100000) return null;
  return ["stash", "drop", `stash@{${number}}`];
}

/** `git stash store [-m <message>] <commit>`: the ONE place a store may be built, to put back a stash that was
 *  dropped by mistake when another git command shifted the numbers between our listing and the drop. */
export function stashStoreCommand({ hash, message = "" } = {}) {
  const h = isHash(hash);
  if (!h) return null;
  const text = String(message ?? "").replace(/[\r\n]+/g, " ").trim();
  return ["stash", "store", ...(text ? ["-m", text] : []), h];
}

/** The push question, shown before anything is pushed: names the remote, both branches and how many commits. */
export function pushQuestion({ branch, remote, remoteBranch, commits, setUpstream = false, remoteGone = false } = {}) {
  const n = Number(commits) === 1 ? "1 commit" : `${Number(commits) || 0} commits`;
  const base = `Push branch ${branch} to remote ${remote}'s branch ${remoteBranch}? ${n} will be pushed.`;
  if (setUpstream) return `${base} This branch has no upstream yet; the push will create ${remote}/${remoteBranch} and set it as the upstream.`;
  if (remoteGone) return `${base} The remote branch ${remote}/${remoteBranch} is gone; the push will create it again.`;
  return base;
}

/** Whether a folder lies inside a repository folder or one of its worktrees (slashes normalised; Windows paths
 *  are compared without case). */
export function pathInside(child, root) {
  const norm = (p) => {
    let s = String(p ?? "").replaceAll("\\", "/").replace(/\/+$/, "");
    if (!s && String(p ?? "").startsWith("/")) return "/";
    if (/^[A-Za-z]:$/.test(s)) s += "/";
    return s;
  };
  const c = norm(child), r = norm(root);
  if (!c || !r) return false;
  const windows = /^[A-Za-z]:\//.test(c) || /^[A-Za-z]:\//.test(r);
  const cc = windows ? c.toLowerCase() : c, rr = windows ? r.toLowerCase() : r;
  return cc === rr || cc.startsWith(rr === "/" ? "/" : `${rr}/`);
}

/** What a write says when the time limit ran out. Honest: Herdr stops git hard (SIGKILL to git itself, not its
 *  children), and when git ended by itself a program a hook or filter started may still hold its output open, so
 *  Meoworc only knows it stopped waiting: git may still be finishing, or git may have finished and that program
 *  still holds on. Per command: what may be left behind (index.lock and the working tree) and what to do. */
export function writeTimeout(what = "") {
  const base = "Git took too long; Meoworc stopped waiting. Git may still be finishing, or it may have finished and a program a hook, filter or SSH started still holds on — check git status (and the remote after a push) before trying again.";
  switch (what) {
    case "fetch":
      return `${base} A fetch does not write the working tree or index; it may finish later or leave a .lock file under .git.`;
    case "push":
      return `${base} Your local repository is not changed by a push; the remote check says what arrived.`;
    case "pull":
      return `${base} If it was updating files, .git/index.lock and part-updated files may be left; run git status in the terminal to see where things stand.`;
    case "switch":
      return `${base} If it was updating files, .git/index.lock may be left; run git status in the terminal.`;
    case "stashPush":
      return `${base} If it was saving or resetting files, .git/index.lock may be left; run git status in the terminal.`;
    case "stashPop":
      return `${base} The stash stays in the list until a drop succeeds; if apply or drop was running, .git/index.lock may be left; run git status in the terminal.`;
    default:
      return `${base} Run git status in the terminal to see where things stand.`;
  }
}

/** Whether a repository state locks writes: a merge, rebase, cherry-pick, revert, bisect or git am under way, or
 *  conflicted files on their own. Names what is under way and counts conflicted files, or null when clear. */
export function writeBlocker(state) {
  const s = state ?? {};
  const names = [];
  if (s.merge) names.push("merge");
  if (s.rebase) names.push("rebase");
  if (s.cherryPick) names.push("cherry-pick");
  if (s.revert) names.push("revert");
  if (s.bisect) names.push("bisect");
  if (s.am) names.push("git am");
  const conflicts = Number(s.conflicted) || 0;
  if (names.length) {
    const parts = names.map((n) => (n === "git am" ? "a git am" : `a ${n}`));
    const joined = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
    const cap = `${joined[0].toUpperCase()}${joined.slice(1)}`;
    const verb = names.length === 1 ? "is" : "are";
    const conflictText = conflicts ? `, with ${conflicts} conflicted file${conflicts === 1 ? "" : "s"}` : "";
    return { ok: false, kind: "in-progress", names, sentence: `${cap} ${verb} under way in this folder${conflictText}. Finish or stop it in the terminal first.` };
  }
  if (conflicts > 0) return { ok: false, kind: "conflicted", sentence: `This folder has ${conflicts} conflicted file${conflicts === 1 ? "" : "s"}. Resolve them in the terminal first.` };
  return null;
}

/** The sentence for a stash pop that conflicted: the stash is kept and the files are named. */
export function conflictSentence(files) {
  const names = (files ?? []).filter(Boolean);
  const list = names.slice(0, 5).join(", ") + (names.length > 5 ? `, and ${names.length - 5} more` : "");
  return list
    ? `The stash was kept. Conflicts in ${list}. Fix them in the terminal, then drop the stash yourself if you no longer need it.`
    : "The stash was kept. It conflicted with your files; fix them in the terminal, then drop the stash yourself if you no longer need it.";
}

/** One sentence for a git write that failed, and its kind. `what` is the write: fetch, pull, push, switch,
 *  stashPush, stashPop. Git's own words go under Details (see safeDetail in git.js); nothing here builds them. */
export function writeFailure(stderr, { what = "", code = null } = {}) {
  const s = String(stderr ?? "");
  const lock = /Unable to create '([^']+)'|Unable to create "([^"]+)"|([^\s']+\.lock)[^\n]*File exists|Another git process seems to be running/i.exec(s);
  if (lock) {
    const path = lock[1] || lock[2] || lock[3] || null;
    const where = path ? `${path}` : ".git/index.lock";
    return { kind: "locked", sentence: `Another git command is running in this folder, or it stopped and left ${where}. Close it or run git status in the terminal, then try again.` };
  }
  if (/You are currently cherry-picking|a cherry-pick is in progress|CHERRY_PICK_HEAD/i.test(s)) {
    return { kind: "in-progress", sentence: "A cherry-pick is under way in this folder. Finish or stop it in the terminal first." };
  }
  if (/You are currently reverting|REVERT_HEAD/i.test(s)) {
    return { kind: "in-progress", sentence: "A revert is under way in this folder. Finish or stop it in the terminal first." };
  }
  if (/You are currently bisecting|bisect.*in progress|BISECT_LOG/i.test(s)) {
    return { kind: "in-progress", sentence: "A bisect is under way in this folder. Finish or stop it in the terminal first." };
  }
  if (/You are in the middle of an am session|rebase-apply\/applying|git am/i.test(s)) {
    return { kind: "in-progress", sentence: "A git am is under way in this folder. Finish or stop it in the terminal first." };
  }
  if (/You are in the middle of a merge|MERGE_HEAD exists|You are in the middle of a rebase|rebase in progress|You have unmerged files|resolve your current index first|cannot switch branch while merging|Cannot switch branch while rebasing|cannot pull with rebase/i.test(s)) {
    return { kind: "in-progress", sentence: "A merge or rebase is under way in this folder. Finish or stop it in the terminal first." };
  }
  if (/untracked working tree files would be overwritten|already exists, no checkout|could not restore untracked files/i.test(s)) {
    return {
      kind: "untracked",
      sentence: what === "stashPop"
        ? "The stash was kept: an untracked file in it would overwrite one here. Move that file first, then pop again."
        : "Git did not switch: an untracked file would be overwritten. Move or add it first, then try again.",
    };
  }
  if (/Not possible to fast-forward|divergent branches|need to specify how to reconcile|Your branch and '.*' have diverged/i.test(s)) {
    return { kind: "diverged", sentence: "This branch and its upstream have diverged: both sides have new commits, so pull --ff-only cannot join them. Do the merge or rebase in the terminal, or let the worker do it." };
  }
  if (/Your local changes to the following files would be overwritten|Your local changes would be overwritten|Please commit your changes or stash them|Please move or remove them before you|cannot switch branch/i.test(s)) {
    return { kind: "dirty", sentence: "Your uncommitted changes would be overwritten. Stash changes, then try again." };
  }
  if (/CONFLICT|Merge conflict|Automatic merge failed|could not apply/i.test(s)) {
    if (what === "stashPop") return { kind: "conflict", sentence: conflictSentence([]) };
    return { kind: "dirty", sentence: "Your uncommitted changes conflict with this update. Stash changes, then try again." };
  }
  if (/No stash entries found|is not a stash reference/i.test(s)) {
    return { kind: "no-stash", sentence: "That stash is no longer there. Nothing was changed." };
  }
  if (/unknown revision/i.test(s) && (what === "stashPop" || what === "switch" || what === "pull")) {
    if (what === "stashPop") return { kind: "no-stash", sentence: "That stash is no longer there. Nothing was changed." };
    return { kind: "no-branch", sentence: "That branch is no longer there." };
  }
  if (/There is no tracking information|has no upstream branch|no upstream branch/i.test(s)) {
    return { kind: "no-upstream", sentence: "This branch has no upstream branch yet. Push it first, then pull." };
  }
  if (/\[rejected\]|non-fast-forward|Updates were rejected|fetch first|tip of your current branch is behind/i.test(s)) {
    return { kind: "push-rejected", sentence: "The remote branch has commits you do not have. Nothing was pushed; fetch, then try again." };
  }
  if (/already used by worktree|is already checked out at/i.test(s)) {
    return { kind: "worktree", sentence: "That branch is open in another worktree. Switch there or close it first." };
  }
  if (/failed to sign|gpg failed to sign|error: gpg|signing failed|Could not sign/i.test(s)) {
    return { kind: "sign", sentence: "Signing failed. A signing program may have asked for a passphrase or was closed; see Details." };
  }
  if (/hook declined|Hook declined|pre-push hook|pre-commit hook|pre-receive hook|hook exited|pre-auto-gc/i.test(s)) {
    return { kind: "hook", sentence: "A git hook stopped this action. Its message is under Details." };
  }
  if (/failed to push some refs/i.test(s)) {
    return { kind: "hook", sentence: "A git hook or the remote stopped this action. Its message is under Details." };
  }
  if (/could not read Username|could not read Password|terminal prompts disabled|unable to get password from user|No such device or address/i.test(s)) {
    return { kind: "auth", sentence: "No sign-in was available: git would have had to ask for one. Sign in in a terminal or check your credential helper, then try again." };
  }
  if (/Authentication failed|Access denied|Permission denied \(publickey|Host key verification failed|returned error: 40[13]|The requested URL returned error: 40[13]/i.test(s)) {
    return { kind: "auth", sentence: "The remote refused the sign-in. Check your git sign-in in the terminal, then try again." };
  }
  if (/does not appear to be a git repository|Could not read from remote repository|No such remote|No remote repository specified|has no configured remote/i.test(s)) {
    return { kind: "remote", sentence: "The remote could not be reached or is not a git repository. Check the remote in the terminal, then try again." };
  }
  if (/invalid reference:|not a valid branch|no such branch|cannot switch to|unknown branch/i.test(s)) {
    return { kind: "no-branch", sentence: "That branch is no longer there." };
  }
  return { kind: "git", sentence: "Git could not do that. Its words are under Details." };
}

/** Every write argument list the panel can build, as samples for the allow-list test (append `writePrefix` in
 *  front of each command list). Includes awkward names and messages on purpose. */
export function writeArgumentSamples() {
  const samples = [];
  const add = (label, list) => { if (Array.isArray(list)) samples.push({ label, args: list }); };
  add("fetch origin", fetchCommand("origin"));
  add("fetch without remote", fetchCommand(null));
  add("pull", pullCommand());
  add("push", pushCommand({ remote: "origin", local: "main", remoteBranch: "main", setUpstream: false }));
  add("push new upstream", pushCommand({ remote: "origin", local: "feat/x", remoteBranch: "feat/x", setUpstream: true }));
  add("push names that look like options", pushCommand({ remote: "--force", local: "-f", remoteBranch: "--force-with-lease" }));
  add("push awkward names", pushCommand({ remote: "a.b", local: "feat/a,b", remoteBranch: "rel.1", setUpstream: true }));
  add("switch local", switchLocalCommand("main"));
  add("switch local awkward", switchLocalCommand("feat/a,b"));
  add("switch local option-like", switchLocalCommand("--force"));
  add("switch remote", switchRemoteCommand({ local: "feat/x", remote: "origin", remoteBranch: "feat/x" }));
  add("switch remote option-like", switchRemoteCommand({ local: "-c", remote: "--force", remoteBranch: "--mirror" }));
  add("stash push", stashPushCommand({ message: "", untracked: true }));
  add("stash push tracked only", stashPushCommand({ message: "", untracked: false }));
  add("stash push message", stashPushCommand({ message: "before switch", untracked: true }));
  add("stash push option-like message", stashPushCommand({ message: "--force --mirror\nsecond line", untracked: true }));
  add("stash apply", stashApplyCommand("0123456789abcdef0123456789abcdef01234567"));
  add("stash apply sha256", stashApplyCommand("0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"));
  add("stash apply option-like", stashApplyCommand("--force"));
  add("stash drop", stashDropCommand({ hash: "0123456789abcdef0123456789abcdef01234567", number: 0 }));
  add("stash drop older", stashDropCommand({ hash: "0123456789abcdef0123456789abcdef01234567", number: 7 }));
  add("stash drop option-like", stashDropCommand({ hash: "--force", number: 0 }));
  add("stash drop bad number", stashDropCommand({ hash: "0123456789abcdef0123456789abcdef01234567", number: -1 }));
  add("stash store", stashStoreCommand({ hash: "0123456789abcdef0123456789abcdef01234567", message: "On main: saved" }));
  add("stash store no message", stashStoreCommand({ hash: "0123456789abcdef0123456789abcdef01234567" }));
  add("stash store option-like", stashStoreCommand({ hash: "--force", message: "--force" }));
  return samples;
}
