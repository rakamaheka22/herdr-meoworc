// git.js: the one file that runs git, tested with real git in temporary repositories only. The module is
// loaded in a temporary copy whose `herdr` stand-in runs `git` here (execFile) and reads files, so the same
// code runs against real repositories. No Herdr window is opened, nothing touches the person's repositories.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import http from "node:http";
import { fileURLToPath, pathToFileURL } from "node:url";
import { SH, WIN } from "./helpers.mjs";

const modsDir = fileURLToPath(new URL("../mods/meoworc/", import.meta.url));
const temp = mkdtempSync(join(tmpdir(), "bento git mod "));
mkdirSync(join(temp, "mods/meoworc"), { recursive: true });
writeFileSync(join(temp, "package.json"), JSON.stringify({ type: "module" }));
for (const f of ["git.js", "git-model.js", "git-write-model.js"]) copyFileSync(join(modsDir, f), join(temp, "mods/meoworc", f));
const pkg = (name, src) => {
  mkdirSync(join(temp, "node_modules", name), { recursive: true });
  writeFileSync(join(temp, "node_modules", name, "package.json"), JSON.stringify({ name, type: "module", main: "index.js" }));
  writeFileSync(join(temp, "node_modules", name, "index.js"), src);
};
pkg("herdr", `
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
const settimeout = globalThis.setTimeout; // kept so a test can remove the globals as in the Herdr mod runtime
const cleartimeout = globalThis.clearTimeout;
import { readFile } from "node:fs/promises";
export const __state = { missing: false, offline: new Set(), cutDiff: 0, calls: [], execTimeoutMode: "git", execReject: null, execBefore: null, execTransform: null, readRefuse: null, held: [], heldWhen: null, waitForFile: null };
export const exec = (command, args, options = {}) => new Promise((resolve, reject) => {
  __state.calls.push([command, args, { ...options }]);
  if (__state.execBefore) __state.execBefore(command, args, options);
  // "held": git ended by itself, but a program it started still holds its output open, so exec never answers.
  if (__state.execTimeoutMode === "held" && (!__state.heldWhen || __state.heldWhen(command, args, options))) {
    (__state.held ??= []).push({ resolve, reject, args });
    return;
  }
  if (__state.execReject) { const m = __state.execReject; __state.execReject = null; reject(new Error(m)); return; }
  if (__state.missing) { reject(new Error("spawn " + command + " ENOENT")); return; }
  if (options.on && __state.offline.has(options.on)) { reject(new Error("machine " + options.on + " is unreachable")); return; }
  if (options.cwd && !existsSync(options.cwd)) { reject(new Error("no such folder: " + options.cwd)); return; }
  const timeout = options.timeout ?? 30000;
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: process.platform === "win32" ? "NUL" : "/dev/null" };
  const child = spawn(command, args, { cwd: options.cwd, env, detached: process.platform !== "win32", stdio: ["ignore", "pipe", "pipe"] });
  let stdout = "", stderr = "", done = false;
  child.stdout.setEncoding("utf8"); child.stderr.setEncoding("utf8");
  child.stdout.on("data", (d) => { stdout += d; });
  child.stderr.on("data", (d) => { stderr += d; });
  const timer = settimeout(async () => {
    // Under heavy load a hook or helper may still be starting when the limit hits. Wait (bounded) for the file it
    // writes first, so the kill tests what it means to; then kill.
    if (__state.waitForFile) {
      const waitStart = Date.now();
      while (Date.now() - waitStart < 30000) {
        try { if (readFileSync(__state.waitForFile, "utf8").length > 0) break; } catch { /* not yet */ }
        await new Promise((r) => settimeout(r, 20));
      }
      if (done) return;
    }
    // Like Herdr's exec (0.1.21 src/mods.rs run_blocking): child.kill() kills git itself (SIGKILL to its pid),
    // never its children. Tests can pick another host behaviour with execTimeoutMode: "group" | "none" | "resolve".
    const mode = __state.execTimeoutMode || "git";
    if (mode === "group") {
      if (process.platform === "win32") { try { spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" }); } catch {} }
      else { try { process.kill(-child.pid, "SIGKILL"); } catch {} }
      try { child.kill("SIGKILL"); } catch {}
    } else if (mode === "git") {
      try { child.kill("SIGKILL"); } catch {}
    }
    if (done) return;
    if (mode === "resolve") {
      // A host that answers a stopped program with a non-zero code instead of rejecting.
      done = true;
      resolve({ code: 137, stdout: "", stderr: "" });
      return;
    }
    done = true;
    // Herdr's own words for a timeout: a plain error with no killed field.
    reject(new Error(command + " took longer than " + (timeout / 1000) + " s and was stopped"));
  }, timeout);
  child.on("error", (err) => { if (done) return; done = true; cleartimeout(timer); reject(err); });
  child.on("close", (code) => {
    if (done) return;
    done = true; cleartimeout(timer);
    let out = stdout, err = stderr;
    if (__state.cutDiff && args.includes("--unified=3")) out = out.slice(0, __state.cutDiff);
    if (__state.execTransform) {
      const t = __state.execTransform(command, args, { code: code ?? 1, stdout: out, stderr: err });
      if (t) { out = t.stdout ?? out; err = t.stderr ?? err; }
    }
    resolve({ code: code ?? 1, stdout: out, stderr: err });
  });
});
export const readTextFile = async (p) => {
  if (__state.readRefuse && __state.readRefuse(p)) throw new Error("cannot read " + p);
  try { return await readFile(p, "utf8"); } catch { return null; }
};
`);
const herdr = await import(pathToFileURL(join(temp, "node_modules/herdr/index.js")));
const {
  classifyGitError, commitCount, commitFiles, counts, fileDiff, log, probe, safeDetail, status, NO_FOLDER, NO_GIT, NO_REPO, TOO_OLD, UNTRUSTED,
  uncommittedFiles, runWrite, freshState, writeRunning, fetchRemote, pullFastForward, planPush, pushBranch, worktrees,
  branches, switchBranch, stashes, stashFiles, stashFileDiff, stashPush, stashPop,
  checkTimedOut, timedOutWrite, unlockTimedOut, GIT_LIMITS, boundedExec,
} = await import(pathToFileURL(join(temp, "mods/meoworc/git.js")));
const { fetchCommand, switchLocalCommand } = await import(pathToFileURL(join(temp, "mods/meoworc/git-write-model.js")));

const root = mkdtempSync(join(tmpdir(), "bento git repo "));
const norm = (p) => { let q = String(p); try { q = realpathSync.native(q); } catch { try { q = realpathSync(q); } catch { /* not there */ } } return q.replaceAll("\\", "/").replace(/\/+$/, ""); };
// Whether a sentence mentions a path: Windows long names, slashes and case are settled first.
const hasPath = (text, p) => { const t = String(text ?? "").replaceAll("\\", "/"), q = norm(p); return WIN ? t.toLowerCase().includes(q.toLowerCase()) : t.includes(q); };
let n = 0;
const env = { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_TERMINAL_PROMPT: "0", GIT_AUTHOR_DATE: "@1700000000 +0000", GIT_COMMITTER_DATE: "@1700000000 +0000" };
const git = (cwd, args, { ok = true, extraEnv = {}, input } = {}) => {
  const r = spawnSync("git", args, { cwd, encoding: "utf8", env: { ...env, ...extraEnv }, input });
  if (ok) assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);
  return r;
};
const cfg = (dir) => {
  git(dir, ["config", "user.name", "Mia Example"]);
  git(dir, ["config", "user.email", "mia@example.com"]);
  git(dir, ["config", "commit.gpgsign", "false"]);
  git(dir, ["config", "core.autocrlf", "false"]);
};
const newRepo = (label = "repo", { branch = "main" } = {}) => {
  const dir = join(root, `${++n} ${label}`);
  mkdirSync(dir, { recursive: true });
  git(dir, ["init", "-q", "-b", branch]);
  cfg(dir);
  return dir;
};
const write = (dir, name, body) => { mkdirSync(dirname(join(dir, name)), { recursive: true }); writeFileSync(join(dir, name), body); };
const pidFromFile = (file) => { try { const p = Number(readFileSync(file, "utf8").trim()); return p > 0 ? p : 0; } catch { return 0; } };
/** Whether a pid from a hook's `$$` is alive: on Windows only Git Bash's kill knows those pids. */
const alivePid = (pid) => {
  if (!(pid > 0)) return false;
  if (!WIN) { try { process.kill(pid, 0); return true; } catch { return false; } }
  return spawnSync(SH, ["-c", `kill -0 ${pid}`], { encoding: "utf8" }).status === 0;
};
const killPid = (pid) => {
  if (!(pid > 0)) return;
  // On Windows `$$` is Git Bash's own pid: only Git Bash's kill knows it; process.kill cannot end it.
  if (WIN) { spawnSync(SH, ["-c", `kill -9 ${pid}`], { encoding: "utf8" }); return; }
  try { process.kill(pid, "SIGKILL"); } catch { /* already gone */ }
};
const killPidFile = (file) => killPid(pidFromFile(file));
/** Bounded wait for something the test waits on (a hook's pid and output), never a fixed sleep. */
const until = async (fn, ms = 10000) => {
  const start = Date.now();
  while (Date.now() - start < ms) {
    let ok = false;
    try { ok = Boolean(await fn()); } catch { ok = false; }
    if (ok) return true;
    await wait(25);
  }
  return false;
};
/** Waits (bounded) until the pid file is written, then ends that pid: also runs when an assertion failed before. */
const killWhenWritten = async (file, ms = 15000) => {
  const found = await until(() => pidFromFile(file) > 0, ms);
  if (found) killPidFile(file);
  return found;
};
/** Processes whose command line mentions this test's own label (its temporary repositories and remotes). */
const processesFor = (label) => {
  if (WIN) {
    const ps = `Get-CimInstance Win32_Process | Where-Object { $_.Name -notin @('powershell.exe','pwsh.exe') -and $_.CommandLine -like '*${label.replace(/'/g, "''")}*' } | ForEach-Object { \"$($_.ProcessId) $($_.CommandLine)\" }`;
    const r = spawnSync("powershell", ["-NoProfile", "-Command", ps], { encoding: "utf8" });
    return (r.stdout ?? "").split(/\r?\n/).filter((l) => /^\d+\s/.test(l.trim()));
  }
  const r = spawnSync("ps", ["-axo", "pid=,command="], { encoding: "utf8" });
  return (r.stdout ?? "").split("\n").filter((l) => l.includes(label));
};
/** Ends anything this test started that is still alive (hook, its sleep child's parent, a local receive-pack),
 *  by matched pid only, and says whether none is left. */
const endLeftovers = async (label, ms = 8000) => {
  for (let round = 0; round < 3; round++) {
    const left = processesFor(label);
    if (!left.length) return true;
    for (const line of left) {
      const pid = Number(String(line).trim().split(/\s+/)[0]);
      if (!(pid > 0) || pid === process.pid) continue;
      if (WIN) spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { stdio: "ignore" });
      else { try { process.kill(pid, "SIGKILL"); } catch { /* gone */ } }
    }
    await wait(120);
  }
  return until(() => processesFor(label).length === 0, ms);
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const commit = (dir, file, text, message, { extraEnv = {} } = {}) => {
  if (Array.isArray(file)) for (const [name, body] of file) write(dir, name, body);
  else if (file) write(dir, file, text);
  git(dir, ["add", "-A", "--"]);
  git(dir, ["commit", "-q", "-m", message], { extraEnv });
  return git(dir, ["rev-parse", "HEAD"]).stdout.trim();
};

test("the words for git's failures: no repository, untrusted folder, too old, no folder, machine, missing git", async () => {
  assert.deepEqual(classifyGitError("fatal: not a git repository (or any of the parent directories): .git"), { kind: "none", sentence: NO_REPO, detail: "fatal: not a git repository (or any of the parent directories): .git" });
  assert.equal(classifyGitError("fatal: detected dubious ownership in repository at '/x'").sentence, UNTRUSTED);
  assert.equal(classifyGitError("error: unknown option `no-optional-locks'").sentence, TOO_OLD);
  assert.equal(classifyGitError("error: unknown option `path-format'").sentence, TOO_OLD);
  assert.equal(classifyGitError("fatal: cannot change to '/gone': No such file or directory").sentence, NO_FOLDER);
  assert.equal(classifyGitError("ssh: connect to host: Connection timed out", { on: "build" }).sentence, "The machine build cannot be reached now.");
  assert.equal(classifyGitError("fatal: something else", { on: null }).kind, "git");
  // Another language: the general sentence with git's own words, and an old git by its usage exit code in any language.
  assert.deepEqual(classifyGitError("fatal: pas un dépôt git", { code: 128 }), { kind: "git", sentence: "Git could not do that.", detail: "fatal: pas un dépôt git" });
  assert.equal(classifyGitError("erreur: option inconnue", { code: 129 }).kind, "old");
  assert.equal(classifyGitError("erreur: option inconnue", { code: 129 }).sentence, TOO_OLD);
  // Credentials in addresses: up to the last @ before the path (even with a / in the password), and the whole query
  // and fragment with their tokens removed.
  assert.equal(safeDetail("fatal: unable to access 'https://mia:secret-token@example.com/a.git'"), "fatal: unable to access 'https://example.com/a.git'");
  assert.equal(safeDetail("fatal: unable to access 'https://user:pa/ss@host/x.git'"), "fatal: unable to access 'https://host/x.git'");
  assert.equal(safeDetail("fatal: repository 'https://host/x?access_token=SECRET' not found"), "fatal: repository 'https://host/x' not found");
  assert.equal(safeDetail("fatal: 'https://host/r.git?token=SECRET'"), "fatal: 'https://host/r.git'");
  assert.equal(safeDetail("fatal: 'https://host/r.git?X-Amz-Signature=SECRET&X-Amz-Credential=abc#frag'"), "fatal: 'https://host/r.git'");
  assert.equal(safeDetail("ssh://git@host/path"), "ssh://host/path");
  // Closing punctuation that followed a dropped query or fragment stays with the sentence.
  assert.equal(safeDetail("fatal: (see http://c/d?token=SECRET)."), "fatal: (see http://c/d).");
  assert.equal(safeDetail("could not read https://host/r.git?token=SECRET, stopping"), "could not read https://host/r.git, stopping");
  assert.equal(safeDetail("fatal: see https://host/x#frag)"), "fatal: see https://host/x)");
  assert.equal(safeDetail("one\n\n two \nthree"), "one\n two\nthree");
  // Real calls: a plain folder is no repository; a missing git, an unreachable machine and a missing folder each say so.
  const plain = mkdtempSync(join(root, "plain "));
  const none = await probe(plain);
  assert.deepEqual([none.ok, none.kind, none.sentence], [false, "none", NO_REPO]);
  herdr.__state.missing = true;
  const missing = await probe(plain);
  herdr.__state.missing = false;
  assert.deepEqual([missing.ok, missing.kind, missing.sentence], [false, "no-git", NO_GIT]);
  herdr.__state.offline.add("far");
  const off = await probe(plain, { on: "far" });
  herdr.__state.offline.clear();
  assert.deepEqual([off.ok, off.kind], [false, "machine"]);
  assert.match(off.sentence, /far/);
  const gone = await probe(join(root, "not there"));
  assert.deepEqual([gone.ok, gone.kind], [false, "nofolder"]);
});

test("a repository with a remote: name from the remote, branch, upstream, ahead/behind, last fetch, log, files and diff", async () => {
  const remote = join(root, "remote.git");
  git(root, ["init", "-q", "--bare", "-b", "main", remote]);
  const seed = newRepo("seed");
  commit(seed, "src/app.ts", "const count = 10;\nexport { count };\n", "first");
  git(seed, ["remote", "add", "origin", remote]);
  git(seed, ["push", "-q", "-u", "origin", "main"]);
  const mine = join(root, "mine");
  git(root, ["clone", "-q", remote, mine]);
  cfg(mine);
  // Someone pushes another commit; fetching here updates origin/main and its reflog (the last fetch).
  commit(seed, "src/other.ts", "export const other = true;\n", "theirs");
  git(seed, ["push", "-q", "origin", "main"]);
  git(mine, ["fetch", "-q", "origin"], { extraEnv: { GIT_COMMITTER_DATE: "@1700005000 +0000" } });
  commit(mine, "mine.txt", "mine\n", "mine");
  const p = await probe(mine);
  assert.equal(p.ok, true, p.sentence);
  assert.deepEqual([p.repoName, p.branch, p.remote, p.upstream, p.ahead, p.behind], ["remote", "main", "origin", "origin/main", 1, 1]);
  assert.equal(norm(p.folder), norm(git(mine, ["rev-parse", "--show-toplevel"]).stdout.trim()));
  assert.equal(p.worktree, false);
  assert.equal(p.bare, false);
  assert.equal(p.empty, false);
  assert.equal(p.detached, false);
  assert.equal(p.upstreamGone, false);
  assert.equal(p.remotes.includes("origin"), true);
  assert.equal(p.url.replaceAll("\\", "/"), remote.replaceAll("\\", "/"));
  assert.equal(typeof p.fetchAt, "number", "the reflog of origin/main tells when the remote last moved");
  assert.ok(p.fetchAt > 1_700_000_000_000);
  assert.match(p.headShort, /^[0-9a-f]{7,}$/);
  assert.deepEqual(p.state, { merge: false, rebase: false, cherryPick: false, revert: false, bisect: false, am: false });
  assert.equal(p.shallow, false);
  const page = await log(p.folder, { remotes: p.remotes });
  assert.equal(page.ok, true);
  assert.equal(page.commits.length, 2);
  assert.equal(page.commits[0].subject, "mine");
  assert.deepEqual(page.commits[0].labels.map((l) => `${l.kind}:${l.name}${l.head ? ":head" : ""}`), ["branch:main:head"]);
  assert.equal(page.commits[1].subject, "first");
  // A remote branch label is a remote (from the repository's remote names), not a branch with a slash.
  git(mine, ["update-ref", "refs/remotes/origin/feat/x", page.commits[0].hash]);
  const relabelled = await log(p.folder);
  assert.ok(relabelled.commits[0].labels.some((l) => l.kind === "remote" && l.name === "origin/feat/x"));
  git(mine, ["update-ref", "-d", "refs/remotes/origin/feat/x"]);
  assert.equal(page.more, false);
  const small = await log(p.folder, { count: 1, remotes: ["origin"] });
  assert.deepEqual([small.commits.length, small.more, small.commits[0].subject], [1, true, "mine"]);
  const next = await log(p.folder, { skip: 1, count: 1 });
  assert.deepEqual([next.commits.length, next.more, next.commits[0].subject], [1, false, "first"]);
  assert.equal(await commitCount(p.folder), 2);
  const c = await counts(p.folder);
  assert.deepEqual(c, { branches: 2, stashes: 0 });
  const files = await commitFiles(p.folder, page.commits[0].hash);
  assert.equal(files.ok, true);
  assert.deepEqual(files.files.map((f) => [f.name, f.letter, f.added, f.removed]), [["mine.txt", "A", 1, 0]]);
  const d = await fileDiff(p.folder, { commit: page.commits[0].hash, path: "mine.txt" });
  assert.equal(d.ok, true);
  assert.deepEqual([d.diff.newFile, d.diff.added, d.diff.hunks.length], [true, 1, 1]);
  assert.equal(d.diff.hunks[0].lines[0].text, "mine");
});

test("empty repository, detached HEAD, no remote, upstream gone", async () => {
  const dir = newRepo("plain");
  const empty = await probe(dir);
  assert.deepEqual([empty.ok, empty.empty, empty.branch, empty.headShort, empty.detached, empty.remote], [true, true, "main", null, false, null]);
  assert.ok(empty.repoName.endsWith("plain"), empty.repoName);
  assert.deepEqual([empty.ahead, empty.behind, empty.fetchAt, empty.upstream], [0, 0, null, null]);
  assert.deepEqual((await log(dir)).commits, []);
  assert.equal(await commitCount(dir), 0);
  assert.deepEqual(await counts(dir), { branches: 0, stashes: 0 }, "no branch exists until the first commit");
  const head = commit(dir, "a.txt", "a\n", "one");
  git(dir, ["checkout", "-q", "--detach", head]);
  const detached = await probe(dir);
  assert.deepEqual([detached.branch, detached.detached, detached.headShort, detached.empty], [null, true, head.slice(0, 7), false]);
  // Upstream set, then the remote-tracking ref deleted: the branch still names it, and it is gone.
  const other = newRepo("up", {});
  const h2 = commit(other, "b.txt", "b\n", "one");
  git(dir, ["checkout", "-q", "main"]);
  git(dir, ["remote", "add", "origin", other]);
  git(dir, ["fetch", "-q", "origin"]);
  git(dir, ["update-ref", "refs/remotes/origin/main", "HEAD"]); // level with the upstream for now
  git(dir, ["branch", "--set-upstream-to=origin/main", "main"]);
  const upstream = await probe(dir);
  assert.deepEqual([upstream.upstream, upstream.upstreamGone, upstream.ahead, upstream.behind], ["origin/main", false, 0, 0]);
  git(dir, ["update-ref", "-d", "refs/remotes/origin/main"]);
  const gone = await probe(dir);
  assert.deepEqual([gone.upstream, gone.upstreamGone], ["origin/main", true]);
  // Upstream ahead/behind when both moved apart, and the fetch that sets them apart is also the last fetch.
  git(dir, ["fetch", "-q", "origin"]);
  const moved = await probe(dir);
  assert.deepEqual([moved.upstreamGone, moved.ahead, moved.behind], [false, 1, 1]);
  assert.equal(typeof moved.fetchAt, "number");
  assert.equal(h2.length, 40);
});

test("bare repository, shallow clone, worktree", async () => {
  const src = newRepo("src");
  commit(src, "a.txt", "one\n", "one");
  commit(src, "a.txt", "two\n", "two");
  git(src, ["checkout", "-q", "-b", "side"]);
  commit(src, "s.txt", "side\n", "side");
  git(src, ["checkout", "-q", "main"]);
  // bare
  const bare = join(root, "bare.git");
  git(root, ["init", "-q", "--bare", "-b", "main", bare]);
  git(src, ["push", "-q", bare, "main"]);
  const b = await probe(bare);
  assert.deepEqual([b.ok, b.bare, b.branch, b.empty, b.repoName, norm(b.folder)], [true, true, "main", false, "bare", norm(bare)]);
  const bl = await log(bare);
  assert.equal(bl.commits.length, 2);
  assert.equal((await commitFiles(bare, bl.commits[1].hash)).files[0].name, "a.txt");
  const bd = await fileDiff(bare, { commit: bl.commits[1].hash, path: "a.txt" });
  assert.equal(bd.ok, true);
  // shallow
  const shallow = join(root, "shallow");
  git(root, ["clone", "-q", "--depth=1", pathToFileURL(src).href, shallow]);
  const sh = await probe(shallow);
  assert.deepEqual([sh.ok, sh.shallow, sh.empty], [true, true, false]);
  assert.equal((await log(shallow)).commits.length, 1);
  // worktree
  const wt = join(root, "wt");
  git(src, ["worktree", "add", "-q", "-b", "wt-branch", wt]);
  const w = await probe(wt);
  assert.equal(w.ok, true);
  assert.equal(w.worktree, true);
  assert.equal(norm(w.folder), norm(wt));
  assert.equal(w.gitDir.endsWith("/.git/worktrees/wt") || w.gitDir.endsWith("\\.git\\worktrees\\wt") || w.gitDir.includes("/worktrees/"), true, w.gitDir);
  assert.equal(w.branch, "wt-branch");
  assert.equal(norm(w.commonDir), norm(join(src, ".git")));
});

test("merge and rebase under way are seen; a merge commit's files and diff read against its first parent", async () => {
  const dir = newRepo("states");
  commit(dir, "f.txt", "base\n", "base");
  git(dir, ["checkout", "-q", "-b", "one"]);
  commit(dir, "f.txt", "one\n", "one");
  git(dir, ["checkout", "-q", "-b", "two", "main"]);
  commit(dir, "f.txt", "two\n", "two");
  // A conflicting merge stops with MERGE_HEAD in place.
  git(dir, ["checkout", "-q", "one"]);
  const m = git(dir, ["merge", "--no-edit", "two"], { ok: false });
  assert.notEqual(m.status, 0, "the merge conflicts");
  const merging = await probe(dir);
  assert.equal(merging.state.merge, true);
  assert.equal(merging.state.rebase, false);
  git(dir, ["merge", "--abort"]);
  // A conflicting rebase stops with rebase-merge (or rebase-apply) in place.
  git(dir, ["rebase", "two"], { ok: false });
  const rebasing = await probe(dir);
  assert.equal(rebasing.state.rebase, true);
  git(dir, ["rebase", "--abort"]);
  // A real merge: files and diff of the merge commit are against its first parent.
  git(dir, ["checkout", "-q", "main"]);
  git(dir, ["merge", "-q", "--no-ff", "--no-edit", "one"]);
  const mergeHash = git(dir, ["rev-parse", "HEAD"]).stdout.trim();
  const page = await log(dir);
  assert.equal(page.commits[0].hash, mergeHash);
  assert.equal(page.commits[0].parents.length, 2);
  const files = await commitFiles(dir, mergeHash, { parents: page.commits[0].parents });
  assert.equal(files.ok, true);
  assert.deepEqual(files.files.map((f) => [f.name, f.letter]), [["f.txt", "M"]]);
  const d = await fileDiff(dir, { commit: mergeHash, base: page.commits[0].parents[0], path: "f.txt" });
  assert.equal(d.ok, true);
  assert.equal(d.diff.hunks.length, 1);
  assert.ok(d.diff.hunks[0].lines.some((l) => l.kind === "add" && l.text === "one"));
});

test("names with spaces, quotes, non-Latin letters and breaks; subjects with separators; one file's diff for each kind", async () => {
  const dir = newRepo("odd names");
  const odd = ["a file with spaces.txt", "unicodé-文件.txt", "rename me.txt"];
  if (!WIN) odd.push('"quoted" name.txt', "line\nbreak.txt");
  for (const name of odd) writeFileSync(join(dir, name), `inside ${name.split("\n")[0]}\n`);
  const subject = "odd\x1fsubject\twith\ttabs\n\nbody with \x1e and ü";
  git(dir, ["add", "-A", "--"]);
  git(dir, ["commit", "-q", "-F", "-"], { input: subject });
  const page = await log(dir);
  assert.equal(page.commits.length, 1);
  assert.ok(page.commits[0].subject.startsWith("odd\x1fsubject\twith\ttabs"));
  assert.ok(page.commits[0].message.includes("body with \x1e and ü"));
  const files = await commitFiles(dir, page.commits[0].hash);
  assert.equal(files.ok, true);
  assert.equal(files.files.length, odd.length);
  assert.equal(files.files.every((f) => f.letter === "A" && f.added === 1), true);
  const target = files.files.find((f) => f.name === "unicodé-文件.txt");
  const d = await fileDiff(dir, { commit: page.commits[0].hash, path: target.path });
  assert.equal(d.ok, true);
  assert.equal(d.diff.newFile, true);
  assert.equal(d.diff.hunks[0].lines[0].text, "inside unicodé-文件.txt");
  // A second commit changes one file, deletes another, renames a third, adds a binary and an empty file.
  const base = page.commits[0].hash;
  writeFileSync(join(dir, "unicodé-文件.txt"), "inside unicodé-文件.txt\nplus one line\n");
  rmSync(join(dir, "a file with spaces.txt"));
  git(dir, ["mv", "--", "rename me.txt", "renamed file.txt"]);
  writeFileSync(join(dir, "empty.txt"), "");
  writeFileSync(join(dir, "pic.bin"), Buffer.from([0, 1, 2, 0, 255, 7]));
  if (!WIN) chmodSync(join(dir, "unicodé-文件.txt"), 0o755);
  git(dir, ["add", "-A", "--"]);
  git(dir, ["commit", "-q", "-m", "kinds"]);
  const hash = git(dir, ["rev-parse", "HEAD"]).stdout.trim();
  const changed = await commitFiles(dir, hash);
  assert.equal(changed.ok, true);
  const byName = Object.fromEntries(changed.files.map((f) => [f.name, f]));
  assert.equal(byName["unicodé-文件.txt"].letter, "M");
  assert.equal(byName["a file with spaces.txt"].letter, "D");
  assert.equal(byName["renamed file.txt"].letter, "R");
  assert.equal(byName["renamed file.txt"].origPath, "rename me.txt");
  assert.equal(byName["empty.txt"].letter, "A");
  assert.equal(byName["pic.bin"].binary, true, "a binary file has no line counts");
  const mod = await fileDiff(dir, { commit: hash, path: byName["unicodé-文件.txt"].path });
  assert.deepEqual([mod.diff.added, mod.diff.removed, mod.diff.hunks.length], [1, 0, 1]);
  if (!WIN) assert.equal(mod.diff.oldMode, "100644"), "mode change shown in words too";
  const gone = await fileDiff(dir, { commit: hash, path: byName["a file with spaces.txt"].path });
  assert.deepEqual([gone.diff.deleted, gone.diff.removed], [true, 1]);
  const ren = await fileDiff(dir, { commit: hash, path: byName["renamed file.txt"].path, origPath: byName["renamed file.txt"].origPath });
  assert.equal(ren.diff.renamed, true);
  const bin = await fileDiff(dir, { commit: hash, path: "pic.bin" });
  assert.equal(bin.diff.binary, true);
  const empty = await fileDiff(dir, { commit: hash, path: "empty.txt" });
  assert.deepEqual([empty.diff.newFile, empty.diff.empty, empty.diff.hunks.length], [true, true, 0]);
  const first = await commitFiles(dir, base);
  assert.equal(first.files.length, odd.length);
});

test("uncommitted: staged, not staged, untracked (spaces, non-Latin, binary, ignored) with totals and their diffs", async () => {
  const dir = newRepo("wip");
  commit(dir, [["tracked.txt", "one\ntwo\n"], ["changes.txt", "a\nb\nc\n"], ["other.txt", "x\n"], [".gitignore", "ignored.log\n"]], null, "base");
  writeFileSync(join(dir, "tracked.txt"), "one\nTWO\n");
  git(dir, ["add", "--", "tracked.txt"]);
  writeFileSync(join(dir, "changes.txt"), "a\nB\nc\nd\n");
  writeFileSync(join(dir, "new file ü.txt"), "fresh one\nfresh two\n");
  writeFileSync(join(dir, "pic.bin"), Buffer.from([0, 1, 0, 2]));
  writeFileSync(join(dir, "ignored.log"), "not shown\n");
  const p = await probe(dir);
  assert.equal(p.ok, true);
  assert.deepEqual([p.staged, p.unstaged, p.untracked, p.conflicted], [1, 1, 2, 0]);
  const u = await uncommittedFiles(dir, p);
  assert.equal(u.ok, true);
  assert.deepEqual(u.staged.map((f) => [f.name, f.letter, f.added, f.removed]), [["tracked.txt", "M", 1, 1]]);
  const names = u.unstaged.map((f) => f.name).sort();
  assert.deepEqual(names, ["changes.txt", "new file ü.txt", "pic.bin"]);
  const fresh = u.unstaged.find((f) => f.name === "new file ü.txt");
  assert.deepEqual([fresh.letter, fresh.added, fresh.removed, fresh.untracked], ["A", 2, 0, true]);
  assert.equal(u.unstaged.find((f) => f.name === "pic.bin").binary, true);
  assert.deepEqual(u.totals.staged, { added: 1, removed: 1 });
  assert.equal(u.totals.unstaged.added, 4);
  assert.equal(u.totals.unstaged.removed, 1);
  assert.equal(u.untrackedTotal, 2);
  const staged = await fileDiff(dir, { staged: true, path: "tracked.txt" });
  assert.equal(staged.ok, true);
  assert.deepEqual(staged.diff.hunks[0].lines.map((l) => [l.kind, l.text]), [["ctx", "one"], ["del", "two"], ["add", "TWO"]]);
  const unstaged = await fileDiff(dir, { path: "changes.txt" });
  assert.deepEqual([unstaged.diff.added, unstaged.diff.removed], [2, 1]);
  const untracked = await fileDiff(dir, { untracked: true, path: "new file ü.txt" });
  assert.equal(untracked.ok, true);
  assert.equal(untracked.diff.newFile, true);
  assert.equal(untracked.diff.hunks[0].lines.length, 2);
  const binary = await fileDiff(dir, { untracked: true, path: "pic.bin" });
  assert.equal(binary.diff.binary, true);
});

test("stashes are counted for the Stashes tab", async () => {
  const dir = newRepo("stash");
  commit(dir, "a.txt", "one\n", "one");
  writeFileSync(join(dir, "a.txt"), "two\n");
  git(dir, ["stash", "-q"]);
  writeFileSync(join(dir, "a.txt"), "three\n");
  git(dir, ["stash", "-q"]);
  assert.deepEqual(await counts(dir), { branches: 1, stashes: 2 });
});

test("a submodule says so in words, and its pointer change is read through git show", async () => {
  const lib = newRepo("libsrc");
  commit(lib, "l.txt", "a\n", "l1");
  commit(lib, "l.txt", "a\nb\n", "l2");
  const dir = newRepo("submod");
  commit(dir, "readme.txt", "root\n", "start");
  git(dir, ["-c", "protocol.file.allow=always", "submodule", "add", "-q", lib, "lib"]);
  git(dir, ["commit", "-q", "-m", "add the submodule"]);
  const added = git(dir, ["rev-parse", "HEAD"]).stdout.trim();
  const files = await commitFiles(dir, added);
  assert.equal(files.ok, true);
  assert.ok(files.files.some((f) => f.path === "lib" && f.letter === "A"));
  // Move the submodule to its older commit and commit the new pointer.
  git(join(dir, "lib"), ["checkout", "-q", "HEAD~1"]);
  git(dir, ["add", "--", "lib"]);
  git(dir, ["commit", "-q", "-m", "bump the submodule"]);
  const bumped = git(dir, ["rev-parse", "HEAD"]).stdout.trim();
  const b = await commitFiles(dir, bumped);
  assert.ok(b.files.some((f) => f.path === "lib" && f.letter === "M"));
  const d = await fileDiff(dir, { commit: bumped, path: "lib" });
  assert.equal(d.ok, true);
  assert.equal(d.diff.submodule, true);
  assert.equal(d.diff.hunks.length, 1);
  assert.match(d.diff.hunks[0].lines[0].text, /^Subproject commit /);
});


test("labels with commas, a local branch named origin/x, and an annotated tag come from for-each-ref exactly", async () => {
  const dir = newRepo("labels");
  commit(dir, "a.txt", "a\n", "one");
  git(dir, ["remote", "add", "origin", "https://example.com/x.git"]);
  git(dir, ["branch", "feat/a,b"]);
  git(dir, ["tag", "v1,2"]);
  git(dir, ["tag", "-a", "v2,annotated", "-m", "release"]);
  git(dir, ["branch", "origin/x"]);
  git(dir, ["update-ref", "refs/remotes/origin/main", "HEAD"]);
  git(dir, ["update-ref", "-d", "refs/remotes/origin/HEAD"]);
  const page = await log(dir);
  assert.equal(page.commits.length, 1);
  const labels = page.commits[0].labels;
  assert.deepEqual(labels.map((l) => `${l.kind}:${l.name}${l.head ? ":head" : ""}`).sort(), [
    "branch:feat/a,b", "branch:main:head", "branch:origin/x", "remote:origin/main", "tag:v1,2", "tag:v2,annotated",
  ]);
  assert.ok(labels.every((l) => l.name !== "a" && l.name !== "b" && l.name !== "2"), "no phantom labels from commas");
  // A local branch origin/x is a branch, never a remote.
  assert.ok(labels.some((l) => l.kind === "branch" && l.name === "origin/x"));
  assert.equal(labels.filter((l) => l.kind === "remote" && l.name === "origin/x").length, 0);
  // And the counts ignore the symbolic remote HEAD; there is no remote HEAD here anyway.
  assert.deepEqual(await counts(dir), { branches: 4, stashes: 0 });
});

test("reading runs none of the repository's scripts (filters, fsmonitor, diffs, textconv, hooks, pager, gpg) and leaves the index alone", async () => {
  const dir = newRepo("markers");
  const scripts = mkdtempSync(join(root, "markers "));
  const marker = join(scripts, "RAN.txt");
  const script = (name) => {
    const path = join(scripts, `${name}.sh`);
    writeFileSync(path, `#!/bin/sh\nprintf '%s\\n' '${name}' >> '${marker.replaceAll("\\", "/")}'\ncat >/dev/null 2>&1 || true\n`);
    if (!WIN) chmodSync(path, 0o755);
    return path.replaceAll("\\", "/");
  };
  // Commits first, while no filter or hook is configured yet (so setting up runs nothing either).
  commit(dir, [
    [".gitattributes", "*.txt filter=loud\n*.weird diff=weird\n"],
    ["a.txt", "one\ntwo\n"], ["b.weird", "weird one\n"], ["plain.txt", "keep\n"],
  ], null, "base");
  commit(dir, [["b.weird", "weird one\nweird two\n"]], null, "weird change");
  // A commit with a fake gpgsig, made without gpg.
  const raw = git(dir, ["cat-file", "commit", "HEAD"]).stdout;
  const bodyAt = raw.indexOf("\n\n");
  const signedRaw = raw.slice(0, bodyAt) + "\ngpgsig -----BEGIN PGP SIGNATURE-----\n \nfake\n -----END PGP SIGNATURE-----\n\n" + raw.slice(bodyAt + 2);
  const signed = spawnSync("git", ["hash-object", "-t", "commit", "-w", "--stdin"], { cwd: dir, encoding: "utf8", env, input: signedRaw }).stdout.trim();
  git(dir, ["update-ref", "refs/heads/main", signed]);
  // Pending work, prepared before the filter is configured.
  writeFileSync(join(dir, "a.txt"), "one\nTWO\n");
  git(dir, ["add", "--", "a.txt"]);
  writeFileSync(join(dir, "b.weird"), "weird one\nweird two\nweird three\n");
  writeFileSync(join(dir, "fresh.txt"), "fresh\n");
  // Now the repository's own scripts and filters, every one of them a marker.
  const loudClean = script("clean"), loudSmudge = script("smudge"), loudProcess = script("process");
  const fsmon = script("fsmonitor"), ext = script("extdiff"), textconv = script("textconv"), attrCmd = script("attrcommand");
  const pager = script("pager"), gpg = script("gpg");
  git(dir, ["config", "filter.loud.clean", `sh '${loudClean}'`]);
  git(dir, ["config", "filter.loud.smudge", `sh '${loudSmudge}'`]);
  git(dir, ["config", "filter.loud.process", `sh '${loudProcess}'`]);
  git(dir, ["config", "filter.loud.required", "true"]);
  git(dir, ["config", "core.fsmonitor", fsmon]);
  git(dir, ["config", "diff.external", `sh '${ext}'`]);
  git(dir, ["config", "diff.weird.textconv", `sh '${textconv}'`]);
  git(dir, ["config", "diff.weird.command", `sh '${attrCmd}'`]);
  git(dir, ["config", "core.pager", `sh '${pager}'`]);
  git(dir, ["config", "gpg.program", gpg]);
  git(dir, ["config", "log.showSignature", "true"]);
  for (const hook of ["pre-commit", "post-commit", "post-checkout", "pre-push", "reference-transaction"]) {
    const hp = join(dir, ".git/hooks", hook);
    writeFileSync(hp, `#!/bin/sh\nprintf '%s\\n' 'hook-${hook}' >> '${marker.replaceAll("\\", "/")}'\n`);
    if (!WIN) chmodSync(hp, 0o755);
  }
  const index = join(dir, ".git/index");
  const before = { mtime: statSync(index).mtimeMs, bytes: readFileSync(index) };
  // Read everything the panel reads.
  const p = await probe(dir);
  assert.equal(p.ok, true, p.sentence);
  const page = await log(dir);
  assert.equal(page.commits[0].subject, "weird change");
  assert.equal(await commitCount(dir), 2);
  await counts(dir);
  await status(dir);
  const files = await uncommittedFiles(dir, null);
  assert.equal(files.ok, true);
  assert.ok(files.staged.some((f) => f.path === "a.txt"));
  assert.ok(files.unstaged.some((f) => f.path === "b.weird"));
  assert.ok(files.unstaged.some((f) => f.path === "fresh.txt" && f.untracked));
  const stageDiff = await fileDiff(dir, { staged: true, path: "a.txt" });
  assert.equal(stageDiff.ok, true);
  assert.equal(stageDiff.filter, "loud");
  assert.equal(stageDiff.diff.hunks[0].lines.find((l) => l.kind === "add").text, "TWO", "the stored text is shown, no filter runs");
  const unstagedDiff = await fileDiff(dir, { path: "b.weird" });
  assert.equal(unstagedDiff.ok, true);
  assert.equal(unstagedDiff.filter, null, "a diff attribute is not a filter attribute");
  assert.ok(unstagedDiff.diff.hunks[0].lines.some((l) => l.text.includes("weird three")));
  const freshDiff = await fileDiff(dir, { untracked: true, path: "fresh.txt" });
  assert.equal(freshDiff.ok, true);
  const commitFilesRes = await commitFiles(dir, page.commits[0].hash, { parents: page.commits[0].parents });
  assert.equal(commitFilesRes.ok, true);
  const commitDiff = await fileDiff(dir, { commit: page.commits[0].hash, path: "b.weird" });
  assert.equal(commitDiff.ok, true);
  assert.equal(commitDiff.filter, null);
  // None of the repository's scripts ran, and the index is untouched (same bytes and mtime, no lock).
  assert.equal(existsSync(marker), false, `ran: ${existsSync(marker) ? readFileSync(marker, "utf8") : ""}`);
  assert.equal(existsSync(join(dir, ".git/index.lock")), false);
  assert.equal(statSync(index).mtimeMs, before.mtime);
  assert.equal(Buffer.compare(readFileSync(index), before.bytes), 0);
});

test("a Git LFS-like filtered file: reading shows the pointer text and says so, and runs no filter", async () => {
  const dir = newRepo("lfs");
  const scripts = mkdtempSync(join(root, "lfsmark "));
  const marker = join(scripts, "RAN.txt");
  const writeScript = (name) => {
    const p = join(scripts, `${name}.sh`);
    writeFileSync(p, `#!/bin/sh\nprintf '%s\\n' '${name}' >> '${marker.replaceAll("\\", "/")}'\ncat >/dev/null 2>&1 || true\n`);
    if (!WIN) chmodSync(p, 0o755);
    return p.replaceAll("\\", "/");
  };
  commit(dir, [[".gitattributes", "*.bin filter=lfs\n"], ["big.bin", "version https://git-lfs.github.com/spec/v1\noid sha256:1111\nsize 3\n"]], null, "add lfs pointer");
  const clean = writeScript("clean"), smudge = writeScript("smudge"), process = writeScript("process");
  git(dir, ["config", "filter.lfs.clean", `sh '${clean}'`]);
  git(dir, ["config", "filter.lfs.smudge", `sh '${smudge}'`]);
  git(dir, ["config", "filter.lfs.process", `sh '${process}'`]);
  git(dir, ["config", "filter.lfs.required", "true"]);
  writeFileSync(join(dir, "big.bin"), "version https://git-lfs.github.com/spec/v1\noid sha256:2222\nsize 9\n");
  const d = await fileDiff(dir, { path: "big.bin" });
  assert.equal(d.ok, true);
  assert.equal(d.filter, "lfs");
  assert.equal(d.cut, false);
  assert.match(d.diff.hunks[0].lines.find((l) => l.kind === "add").text, /oid sha256:2222/);
  assert.equal(existsSync(marker), false);
});

test("an over-large or cut diff is marked cut, never returned as the whole", async () => {
  const dir = newRepo("cutdiff");
  commit(dir, "lines.txt", "one\ntwo\nthree\nfour\nfive\n", "base");
  writeFileSync(join(dir, "lines.txt"), "one\nTWO\nthree\nfour\nfive\nsix\nseven\n");
  herdr.__state.cutDiff = 120;
  const d = await fileDiff(dir, { path: "lines.txt" });
  herdr.__state.cutDiff = 0;
  assert.equal(d.ok, true);
  assert.equal(d.cut, true, "a cut diff is marked");
});

test("shallow in a worktree is read from the common git folder; SHA-256 repositories read the same", async () => {
  const src = newRepo("shsrc");
  commit(src, "a.txt", "one\n", "one");
  commit(src, "a.txt", "two\n", "two");
  const shallow = join(root, "shwt");
  git(root, ["clone", "-q", "--depth=1", pathToFileURL(src).href, shallow]);
  const wt = join(root, "shwt-wt");
  git(shallow, ["worktree", "add", "-q", "-b", "wt", wt]);
  const w = await probe(wt);
  assert.equal(w.ok, true);
  assert.equal(w.worktree, true);
  assert.equal(w.shallow, true, "shallow lives in the common git folder");
  // SHA-256 repository.
  const sha = join(root, "sha256");
  mkdirSync(sha, { recursive: true });
  const init = git(sha, ["init", "-q", "-b", "main", "--object-format=sha256"], { ok: false });
  if (init.status === 0) {
    git(sha, ["config", "user.name", "Mia Example"]);
    git(sha, ["config", "user.email", "mia@example.com"]);
    commit(sha, "a.txt", "hello\n", "one");
    writeFileSync(join(sha, "a.txt"), "hello\nagain\n");
    const p = await probe(sha);
    assert.equal(p.ok, true, p.sentence);
    assert.equal((await log(sha)).commits[0].subject, "one");
    const d = await fileDiff(sha, { path: "a.txt" });
    assert.equal(d.ok, true);
    assert.equal(d.diff.hunks[0].lines.find((l) => l.kind === "add").text, "again");
  }
});

test("untracked files past the limit are counted, and 40 are listed", async () => {
  const dir = newRepo("many untracked");
  commit(dir, "a.txt", "a\n", "one");
  for (let i = 1; i <= 45; i++) writeFileSync(join(dir, `u${i}.txt`), `${i}\n`);
  const u = await uncommittedFiles(dir, null);
  assert.equal(u.ok, true);
  assert.equal(u.untrackedTotal, 45);
  assert.equal(u.unstaged.filter((f) => f.untracked).length, 40);
});

test("a new untracked folder counts its files, and past 1,000 untracked files the count says 1,000+", async () => {
  const dir = newRepo("folder untracked");
  commit(dir, "a.txt", "a\n", "one");
  for (let i = 1; i <= 7; i++) write(dir, `newdir/f${i}.txt`, `${i}\n`);
  const p = await probe(dir);
  assert.equal(p.ok, true, p.sentence);
  assert.equal(p.untracked, 7, "seven files in a new folder count as seven files, not one folder");
  assert.equal(p.untrackedCapped, false);
  const u = await uncommittedFiles(dir, p);
  assert.equal(u.untrackedTotal, 7);
  assert.equal(u.unstaged.filter((f) => f.untracked).length, 7, "and the list has the same seven files");
  // Past the count limit: counted up to 1,000, then known to be 1,000+ (never waiting for the whole pile).
  const many = newRepo("very many untracked");
  commit(many, "a.txt", "a\n", "one");
  mkdirSync(join(many, "pile"), { recursive: true });
  for (let i = 1; i <= 1001; i++) writeFileSync(join(many, "pile", `u${i}.txt`), `${i}\n`);
  const mp = await probe(many);
  assert.equal(mp.ok, true, mp.sentence);
  assert.equal(mp.untracked, 1000);
  assert.equal(mp.untrackedCapped, true, "1,000+ instead of waiting for the whole count");
});

// ------------------------------------------------------------------------------------------------ writes: runner
/** A tiny HTTP git server that asks for Basic auth once, then answers an empty smart advertisement. */
const authServer = async (user = "mia", pass = "secret-token") => {
  const seen = [];
  const expected = "Basic " + Buffer.from(`${user}:${pass}`).toString("base64");
  const server = http.createServer((req, res) => {
    seen.push({ url: req.url, auth: req.headers.authorization ?? null });
    if (req.headers.authorization !== expected) {
      res.writeHead(401, { "WWW-Authenticate": 'Basic realm="test"' });
      res.end("auth needed");
      return;
    }
    if (req.url.includes("/info/refs")) {
      res.writeHead(200, { "Content-Type": "application/x-git-upload-pack-advertisement" });
      res.end("001e# service=git-upload-pack\n0000" + "0000");
      return;
    }
    res.writeHead(404); res.end("no");
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { port: server.address().port, seen, close: () => new Promise((r) => server.close(r)) };
};
/** A repository whose origin is an http address, with a fetch refspec (so fetch names the remote, not HEAD). */
const httpClient = (label, url) => {
  const dir = newRepo(label);
  git(dir, ["remote", "add", "origin", url]);
  git(dir, ["config", "remote.origin.fetch", "+refs/heads/*:refs/remotes/origin/*"]);
  return dir;
};
const gitCalls = (match) => herdr.__state.calls.filter(([cmd, args]) => cmd === "git" && args.includes(match)).map(([, args]) => args);

test("the write runner: one write at a time, fresh state read right before, refusal when it changed", async () => {
  const dir = newRepo("runner");
  commit(dir, "a.txt", "a\n", "one");
  let seen = null;
  const first = await runWrite(dir, { what: "fetch", timeout: 5000 }, async (_run, state) => { seen = state; return { ok: true }; });
  assert.equal(first.ok, true);
  assert.equal(seen?.branch, "main");
  assert.equal(seen?.headShort?.length > 0, true, "the fresh state is read right before the write");
  assert.equal(writeRunning(), null, "the lock is released");
  // `expect` refuses when the state changed meanwhile: the work never runs.
  let ran = 0;
  const refused = await runWrite(dir, { what: "fetch", expect: (s) => s.branch === "main" ? { ok: false, kind: "changed", sentence: "The branch changed since you looked. Nothing was done." } : null }, async () => { ran++; return { ok: true }; });
  assert.equal(refused.ok, false); assert.equal(refused.kind, "changed"); assert.equal(ran, 0);
  // One at a time: another write while one runs is refused at once, with a plain sentence.
  let release; const gate = new Promise((r) => { release = r; });
  const running = runWrite(dir, { what: "fetch" }, async () => { await gate; return { ok: true, out: "first" }; });
  await new Promise((r) => setImmediate(r));
  assert.ok(writeRunning(), "a write is running");
  assert.equal(writeRunning().what, "fetch");
  const busy = await runWrite(dir, { what: "fetch" }, async () => ({ ok: true }));
  assert.equal(busy.ok, false); assert.equal(busy.kind, "busy");
  assert.match(busy.sentence, /already running/i);
  release();
  assert.equal((await running).ok, true);
  assert.equal(writeRunning(), null);
});

test("write settings: helpers kept, asking forbidden, BatchMode added to the person's ssh where possible, plain failures", async () => {
  const bare = join(root, `${++n} runner remote.git`);
  git(root, ["init", "-q", "--bare", bare]);
  const dir = newRepo("runner cfg");
  commit(dir, "a.txt", "a\n", "one");
  git(dir, ["remote", "add", "origin", bare]);
  const runFetch = () => runWrite(dir, { what: "fetch", timeout: 8000 }, (run) => run(fetchCommand("origin")));
  // Unset core.sshCommand: the default ssh gets BatchMode=yes; credential helpers are never cleared.
  herdr.__state.calls = [];
  assert.equal((await runFetch()).ok, true);
  let args = gitCalls("fetch")[0];
  assert.ok(args.includes("--no-pager"));
  assert.ok(args.join(" ").includes("-c credential.interactive=false"), "credential.interactive=false");
  assert.ok(args.join(" ").includes("-c core.askPass="), "empty core.askPass: no askpass window");
  assert.ok(args.includes("core.sshCommand=ssh -o BatchMode=yes"), "default ssh gets BatchMode=yes");
  assert.equal(args.some((a) => /credential\.helper=|filter\.|hooksPath|no-ext-diff|no-textconv|fsmonitor/.test(a)), false, "the person's helpers, filters, hooks and signing stay theirs");
  // Their own ssh command: BatchMode is appended, not replacing it.
  git(dir, ["config", "core.sshCommand", "ssh -i ~/.ssh/id_ed25519"]);
  herdr.__state.calls = [];
  await runFetch();
  args = gitCalls("fetch")[0];
  assert.ok(args.includes("core.sshCommand=ssh -i ~/.ssh/id_ed25519 -o BatchMode=yes"), "their ssh command is kept, with BatchMode added");
  // A wrapper command is left exactly as it is (it may not understand -o).
  git(dir, ["config", "core.sshCommand", "/opt/company-ssh --fast"]);
  herdr.__state.calls = [];
  await runFetch();
  args = gitCalls("fetch")[0];
  assert.equal(args.some((a) => a.startsWith("core.sshCommand=")), false, "a wrapper ssh command is not replaced or extended");
  // A lock file says what it is in plain words.
  git(dir, ["branch", "other"]);
  writeFileSync(join(dir, ".git", "index.lock"), "");
  herdr.__state.calls = [];
  const locked = await runWrite(dir, { what: "switch" }, (run) => run(switchLocalCommand("other")));
  assert.equal(locked.ok, false);
  assert.equal(locked.kind, "locked");
  assert.match(locked.sentence, /index\.lock/);
  rmSync(join(dir, ".git", "index.lock"));
  writeFileSync(join(dir, ".git", "HEAD.lock"), "");
  herdr.__state.calls = [];
  const headLocked = await runWrite(dir, { what: "switch" }, (run) => run(switchLocalCommand("other")));
  assert.equal(headLocked.ok, false);
  assert.equal(headLocked.kind, "locked");
  assert.match(headLocked.sentence, /HEAD\.lock/, "a lock other than index.lock is named too");
  rmSync(join(dir, ".git", "HEAD.lock"));
  const switched = await runWrite(dir, { what: "switch" }, (run) => run(switchLocalCommand("other")));
  assert.equal(switched.ok, true, switched.sentence);
});

test("writes never ask: a helper that signs in succeeds, one that hangs ends at the time limit, and none fails at once", async () => {
  const srv = await authServer();
  let hangDir = null;
  try {
    // A made-up helper that gives a sign-in: the fetch is authorized and succeeds; the secret is never shown.
    const good = httpClient("helper good", `http://127.0.0.1:${srv.port}/repo.git`);
    git(good, ["config", "credential.helper", "!f() { echo username=mia; echo password=secret-token; }; f"]);
    const ok = await runWrite(good, { what: "fetch", timeout: 5000 }, (run) => run(fetchCommand("origin")));
    assert.equal(ok.ok, true, ok.sentence);
    assert.ok(srv.seen.some((r) => r.auth === "Basic " + Buffer.from("mia:secret-token").toString("base64")), "the helper's sign-in was used");
    assert.equal(JSON.stringify(ok).includes("secret-token"), false, "the helper's secret is never read, shown or logged");
    // No helper: git would have to ask, so it fails at once with a clear sentence, never waiting for the limit.
    const none = httpClient("helper none", `http://127.0.0.1:${srv.port}/repo.git`);
    const startedNone = Date.now();
    const missing = await runWrite(none, { what: "fetch", timeout: 8000 }, (run) => run(fetchCommand("origin")));
    assert.equal(missing.ok, false);
    assert.equal(missing.kind, "auth");
    assert.match(missing.sentence, /no sign-in was available/i);
    assert.ok(Date.now() - startedNone < 3000, "none fails at once, not at the time limit");
    assert.equal(JSON.stringify(missing).includes("secret-token"), false);
    // A helper that hangs: the limit ends git itself (not its children, like Herdr). The panel says so honestly,
    // reads what is found, keeps the repository locked until a Check again finds it clear.
    const hang = (hangDir = httpClient("helper hang", `http://127.0.0.1:${srv.port}/repo.git`));
    git(hang, ["config", "credential.helper", "!f() { echo $$ > helper.pid; echo started >> hang-marker.txt; i=0; while [ $i -lt 60 ]; do sleep 1; i=$((i+1)); done; }; f"]);
    const startedHang = Date.now();
    herdr.__state.waitForFile = join(hang, "hang-marker.txt"); // the kill waits, bounded, for the helper to be up
    let timed;
    try {
      timed = await runWrite(hang, { what: "fetch", timeout: 900 }, (run) => run(fetchCommand("origin")));
    } finally { herdr.__state.waitForFile = null; }
    const took = Date.now() - startedHang;
    assert.equal(timed.ok, false);
    assert.equal(timed.kind, "timeout");
    assert.match(timed.sentence, /Meoworc stopped waiting/i);
    assert.match(timed.sentence, /may still be finishing/i);
    assert.match(timed.sentence, /No lock file is left/);
    assert.match(timed.sentence, /Check again/);
    assert.match(timed.sentence, /Meoworc never removes a lock itself/);
    assert.ok(took >= 700 && took < 45000, `it ends at the limit (took ${took} ms)`);
    const marker = join(hang, "hang-marker.txt");
    const helperPid = pidFromFile(join(hang, "helper.pid"));
    assert.ok(helperPid > 0 && existsSync(marker), "the helper was running when the limit hit");
    assert.ok(await until(() => alivePid(helperPid), 5000), "only git itself ended; the helper child is still finishing (real Herdr)");
    // Writes in this repository stay locked while it is unclear.
    const blocked = await runWrite(hang, { what: "fetch", timeout: 500 }, (run) => run(fetchCommand("origin")));
    assert.equal(blocked.ok, false); assert.equal(blocked.kind, "blocked");
    assert.ok(timedOutWrite(hang), "the repository carries a timeout report");
    assert.ok(await killWhenWritten(join(hang, "helper.pid"), 2000), "the helper pid was written");
    assert.ok(await until(() => !alivePid(helperPid), 5000), "the helper child is ended");
    const cleared = await checkTimedOut(hang);
    assert.equal(cleared.blocked, false, "a check finds no lock and the repository readable, so writes unlock");
    assert.equal(timedOutWrite(hang), null);
    assert.equal(JSON.stringify(timed).includes("secret-token"), false);
  } finally {
    herdr.__state.waitForFile = null;
    if (hangDir) { await killWhenWritten(join(hangDir, "helper.pid"), 2000); killPidFile(join(hangDir, "helper.pid")); }
    await srv.close();
  }
});

test("a failed write keeps git's words under Details without any sign-in from the address", async () => {
  const srv = await authServer();
  try {
    const dir = httpClient("helper secret", `http://mia:verysecret@127.0.0.1:${srv.port}/repo.git?access_token=TOPSECRET`);
    const r = await runWrite(dir, { what: "fetch", timeout: 5000 }, (run) => run(fetchCommand("origin")));
    assert.equal(r.ok, false);
    assert.ok(r.sentence.length > 10, "one plain sentence");
    assert.equal(JSON.stringify(r).includes("verysecret"), false, "the address password is gone");
    assert.equal(JSON.stringify(r).includes("TOPSECRET"), false, "the query token is gone");
  } finally { await srv.close(); }
});

// ------------------------------------------------------------------------------------------------ writes: operations
const bareRemote = (label = "remote") => {
  const dir = join(root, `${++n} ${label}.git`);
  git(root, ["init", "-q", "--bare", "-b", "main", dir]);
  return dir;
};
const cloneOf = (bare, label = "clone") => {
  const dir = join(root, `${++n} ${label}`);
  git(root, ["clone", "-q", bare, dir]);
  cfg(dir);
  return dir;
};

test("fetch, pull --ff-only, planPush and push work with real git and a local bare remote", async () => {
  const bare = bareRemote("writes");
  const repo = newRepo("writer");
  const one = commit(repo, [["a.txt", "one\n"], ["b.txt", "base b\n"]], "one");
  git(repo, ["remote", "add", "origin", bare]);
  git(repo, ["push", "-q", "-u", "origin", "main"]);
  const other = cloneOf(bare, "other");
  commit(other, [["b.txt", "from other\n"]], "two");
  git(other, ["push", "-q"]);
  // Fetch: reads the other commit into the remote-tracking ref; one plain sentence.
  const f = await fetchRemote(repo);
  assert.equal(f.ok, true, f.sentence);
  assert.equal(f.sentence, "Fetched from origin.");
  assert.equal((await probe(repo)).behind, 1);
  // Pull with a local tracked change that would be overwritten: git refuses, one plain sentence, nothing pulled.
  write(repo, "b.txt", "my own b\n");
  const dirty = await pullFastForward(repo, { expected: { branch: "main", head: one } });
  assert.equal(dirty.ok, false);
  assert.equal(dirty.kind, "dirty");
  assert.match(dirty.sentence, /Stash changes/);
  assert.equal(readFileSync(join(repo, "b.txt"), "utf8"), "my own b\n", "the working file is untouched");
  git(repo, ["checkout", "--", "b.txt"]);
  // Expected HEAD changed since the person looked: nothing is pulled.
  const changed = await pullFastForward(repo, { expected: { branch: "main", head: "0".repeat(40) } });
  assert.equal(changed.ok, false);
  assert.equal(changed.kind, "changed");
  // Pull --ff-only fast-forwards.
  const pulled = await pullFastForward(repo, { expected: { branch: "main", head: one } });
  assert.equal(pulled.ok, true, pulled.sentence);
  assert.equal(readFileSync(join(repo, "b.txt"), "utf8"), "from other\n");
  assert.equal((await probe(repo)).behind, 0);
  // A diverged branch: both sides have new commits. Its own sentence, never "uncommitted changes"; --ff-only
  // still refuses even with pull.ff=false and makes no merge or rebase.
  commit(other, [["c.txt", "remote side\n"]], "remote side");
  git(other, ["push", "-q"]);
  commit(repo, [["d.txt", "local side\n"]], "local side");
  await fetchRemote(repo);
  git(repo, ["config", "pull.ff", "false"]);
  const localHead = (await probe(repo)).head;
  const diverged = await pullFastForward(repo, { expected: { branch: "main", head: localHead } });
  assert.equal(diverged.ok, false);
  assert.equal(diverged.kind, "diverged");
  assert.match(diverged.sentence, /diverged/i);
  assert.match(diverged.sentence, /both sides have new commits/i);
  assert.match(diverged.sentence, /merge or rebase in the terminal/i);
  assert.equal((await probe(repo)).state.merge, false, "no merge happened");
  assert.equal((await probe(repo)).state.rebase, false, "no rebase happened");
  git(repo, ["config", "--unset", "pull.ff"]);
  git(repo, ["reset", "-q", "--hard", "refs/remotes/origin/main"]);
  // No upstream, and an upstream that is gone, each say so plainly.
  const lonely = newRepo("lonely");
  commit(lonely, "a.txt", "a\n", "one");
  const noUp = await pullFastForward(lonely);
  assert.equal(noUp.ok, false); assert.equal(noUp.kind, "no-upstream");
  const goneRepo = cloneOf(bare, "gone upstream");
  git(goneRepo, ["checkout", "-q", "-b", "old-branch"]);
  commit(goneRepo, "g.txt", "gone\n", "gone commit");
  git(goneRepo, ["push", "-q", "-u", "origin", "old-branch"]);
  git(other, ["push", "-q", "origin", "--delete", "old-branch"]);
  git(goneRepo, ["fetch", "-q", "--prune"]);
  const gone = await pullFastForward(goneRepo);
  assert.equal(gone.ok, false); assert.equal(gone.kind, "upstream-gone");
  assert.match(gone.sentence, /origin\/old-branch is gone|upstream branch origin\/old-branch is gone/i);
  // Push: the plan names the remote, both branches and the commit count; the push only that branch.
  commit(repo, "c.txt", "three\n", "three");
  const plan = await planPush(repo);
  assert.equal(plan.ok, true, plan.sentence);
  assert.deepEqual([plan.branch, plan.remote, plan.remoteBranch, plan.commits, plan.setUpstream], ["main", "origin", "main", 1, false]);
  const pushed = await pushBranch(plan);
  assert.equal(pushed.ok, true, pushed.sentence);
  assert.equal(pushed.sentence, "Pushed main to origin/main.");
  assert.equal(git(bare, ["rev-parse", "main"]).stdout.trim(), (await probe(repo)).head);
  // Up to date: nothing to push, said plainly.
  const uptodate = await planPush(repo);
  assert.equal(uptodate.ok, false); assert.equal(uptodate.kind, "up-to-date");
  assert.match(uptodate.sentence, /Nothing to push/);
  // A branch without upstream: the plan says an upstream will be made, and push sets it.
  git(repo, ["checkout", "-q", "-b", "feat/x"]);
  commit(repo, "e.txt", "four\n", "four");
  const newPlan = await planPush(repo);
  assert.equal(newPlan.ok, true, newPlan.sentence);
  assert.deepEqual([newPlan.remote, newPlan.remoteBranch, newPlan.setUpstream, newPlan.commits], ["origin", "feat/x", true, 1]);
  const newPush = await pushBranch(newPlan);
  assert.equal(newPush.ok, true, newPush.sentence);
  assert.match(newPush.sentence, /set origin\/feat\/x as its upstream/);
  assert.equal(git(bare, ["rev-parse", "feat/x"]).stdout.trim(), git(repo, ["rev-parse", "HEAD"]).stdout.trim());
  assert.equal(git(repo, ["config", "--get", "branch.feat/x.merge"]).stdout.trim(), "refs/heads/feat/x");
});

test("push reads HEAD and the remote target again after the question, and a moved remote branch is refused, never forced", async () => {
  const bare = bareRemote("safe");
  const repo = newRepo("push safe");
  commit(repo, "a.txt", "one\n", "one");
  git(repo, ["remote", "add", "origin", bare]);
  git(repo, ["push", "-q", "-u", "origin", "main"]);
  const other = cloneOf(bare, "other safe");
  // HEAD changed after the question: nothing is pushed.
  const two = commit(repo, "b.txt", "two\n", "two");
  const plan = await planPush(repo);
  assert.equal(plan.ok, true, plan.sentence);
  assert.equal(plan.head, two);
  commit(repo, "c.txt", "three\n", "three");
  const headMoved = await pushBranch(plan);
  assert.equal(headMoved.ok, false); assert.equal(headMoved.kind, "changed");
  assert.match(headMoved.sentence, /HEAD changed since you looked/);
  assert.equal(git(bare, ["rev-parse", "main"]).stdout.trim(), git(repo, ["rev-parse", "HEAD~2"]).stdout.trim(), "the remote still has only the first commit");
  // The remote target recorded for the branch changed after the question: nothing is pushed.
  const plan2 = await planPush(repo);
  assert.equal(plan2.ok, true, plan2.sentence);
  git(repo, ["update-ref", "refs/remotes/origin/main", plan2.head]);
  const targetMoved = await pushBranch(plan2);
  assert.equal(targetMoved.ok, false); assert.equal(targetMoved.kind, "changed");
  assert.match(targetMoved.sentence, /remote branch's recorded commit changed/);
  // The remote branch really moved (another clone pushed): git's own refusal, no force, remote unchanged by us.
  git(repo, ["update-ref", "refs/remotes/origin/main", plan2.remoteTarget]);
  const plan3 = await planPush(repo);
  assert.equal(plan3.ok, true, plan3.sentence);
  commit(other, "z.txt", "theirs\n", "theirs");
  git(other, ["push", "-q"]);
  const theirs = git(bare, ["rev-parse", "main"]).stdout.trim();
  const rejected = await pushBranch(plan3);
  assert.equal(rejected.ok, false);
  assert.equal(rejected.kind, "push-rejected");
  assert.match(rejected.sentence, /remote branch has commits you do not have/i);
  assert.match(rejected.sentence, /Nothing was pushed/);
  assert.equal(git(bare, ["rev-parse", "main"]).stdout.trim(), theirs, "the remote branch is untouched and nothing was forced");
  // The plan refuses a detached HEAD, and after a fetch it sees a branch that is behind.
  git(repo, ["checkout", "-q", "--detach", "HEAD"]);
  const detached = await planPush(repo);
  assert.equal(detached.ok, false); assert.equal(detached.kind, "detached");
  git(repo, ["checkout", "-q", "main"]);
  await fetchRemote(repo);
  const behindPlan = await planPush(repo);
  assert.equal(behindPlan.ok, false); assert.equal(behindPlan.kind, "push-rejected");
});

test("writes run the person's own hooks (unlike reading) and say so plainly when a hook stops them", async () => {
  const bare = bareRemote("hooks");
  const repo = newRepo("hook repo");
  commit(repo, "a.txt", "one\n", "one");
  git(repo, ["remote", "add", "origin", bare]);
  const hook = join(repo, ".git", "hooks", "pre-push");
  writeFileSync(hook, "#!/bin/sh\necho ran > hook-ran.txt\nexit 0\n");
  chmodSync(hook, 0o755);
  const plan = await planPush(repo);
  assert.equal(plan.ok, true, plan.sentence);
  const pushed = await pushBranch(plan);
  assert.equal(pushed.ok, true, JSON.stringify(pushed));
  assert.equal(readFileSync(join(repo, "hook-ran.txt"), "utf8").trim(), "ran", "the person's own pre-push hook ran for the write");
  // A hook that declines: one plain sentence naming the hook.
  commit(repo, "b.txt", "two\n", "two");
  writeFileSync(hook, "#!/bin/sh\necho no thanks >&2\nexit 1\n");
  chmodSync(hook, 0o755);
  const plan2 = await planPush(repo);
  assert.equal(plan2.ok, true, plan2.sentence);
  const stopped = await pushBranch(plan2);
  assert.equal(stopped.ok, false);
  assert.equal(stopped.kind, "hook");
  assert.match(stopped.sentence, /hook or the remote stopped this action/i);
  assert.match(stopped.detail, /no thanks/);
  assert.equal(git(bare, ["rev-parse", "main"]).stdout.trim(), git(repo, ["rev-parse", "HEAD~1"]).stdout.trim(), "the declined push changed nothing");
});

test("push sends only the branch shown with its full refspec: never a mirror, remote.*.push, tags or push.followTags", async () => {
  const bare = bareRemote("only");
  const repo = newRepo("only push");
  commit(repo, "a.txt", "one\n", "one");
  git(repo, ["remote", "add", "origin", bare]);
  git(repo, ["push", "-q", "-u", "origin", "main"]);
  git(repo, ["branch", "other"]);
  git(repo, ["tag", "-a", "v1", "-m", "tag"]);
  git(repo, ["config", "remote.origin.mirror", "true"]);
  git(repo, ["config", "remote.origin.push", "refs/heads/other:refs/heads/other"]);
  git(repo, ["config", "push.followTags", "true"]);
  git(repo, ["config", "push.default", "matching"]);
  commit(repo, "b.txt", "two\n", "two");
  const plan = await planPush(repo);
  assert.equal(plan.ok, true, plan.sentence);
  const pushed = await pushBranch(plan);
  assert.equal(pushed.ok, true, pushed.sentence);
  assert.equal(git(bare, ["rev-parse", "main"]).stdout.trim(), git(repo, ["rev-parse", "HEAD"]).stdout.trim(), "the branch shown is on the remote");
  const branches = git(bare, ["branch", "--format=%(refname:short)"]).stdout.trim().split("\n").filter(Boolean).sort();
  assert.deepEqual(branches, ["main"], "only the branch shown: not other, no mirror of every ref");
  assert.equal(git(bare, ["tag"]).stdout.trim(), "", "no tag was pushed");
  assert.equal(git(bare, ["for-each-ref", "--format=%(refname)"], {}).stdout.trim(), "refs/heads/main", "nothing else on the remote");
});

test("branches: current first with last commit and ahead/behind, remote branches, and switch (local, new tracking, refusals)", async () => {
  const bare = bareRemote("branches");
  const repo = newRepo("branches repo");
  commit(repo, "a.txt", "one\n", "first");
  git(repo, ["remote", "add", "origin", bare]);
  git(repo, ["push", "-q", "-u", "origin", "main"]);
  git(repo, ["checkout", "-q", "-b", "feat/x"]);
  commit(repo, "b.txt", "two\n", "second");
  git(repo, ["push", "-q", "-u", "origin", "feat/x"]);
  git(repo, ["checkout", "-q", "main"]);
  commit(repo, "c.txt", "three\n", "third");
  const list = await branches(repo);
  assert.equal(list.ok, true, list.sentence);
  assert.equal(list.locals[0].name, "main");
  assert.deepEqual([list.locals[0].current, list.locals[0].ahead, list.locals[0].behind], [true, 1, 0]);
  assert.match(list.locals[0].subject, /third/);
  const feat = list.locals.find((b) => b.name === "feat/x");
  assert.deepEqual([feat.current, feat.ahead, feat.subject], [false, 0, "second"]);
  assert.equal(list.remotes.find((b) => b.name === "origin/main").localExists, true);
  assert.equal(list.remotes.find((b) => b.name === "origin/feat/x").branch, "feat/x");
  // Switch to a local branch.
  const one = (await probe(repo)).head;
  const sw = await switchBranch(repo, { kind: "local", name: "feat/x" }, { expected: { branch: "main", head: one } });
  assert.equal(sw.ok, true, sw.sentence);
  assert.equal(sw.sentence, "Switched to feat/x.");
  assert.equal((await probe(repo)).branch, "feat/x");
  // Already current / missing / changed state: nothing is switched.
  const again = await switchBranch(repo, { kind: "local", name: "feat/x" });
  assert.equal(again.ok, false); assert.equal(again.kind, "current");
  const missing = await switchBranch(repo, { kind: "local", name: "nope" });
  assert.equal(missing.ok, false); assert.equal(missing.kind, "no-branch");
  const changed = await switchBranch(repo, { kind: "local", name: "main" }, { expected: { branch: "main", head: one } });
  assert.equal(changed.ok, false); assert.equal(changed.kind, "changed");
  assert.equal((await probe(repo)).branch, "feat/x", "nothing switched on a changed state");
  // A branch open in another worktree says where.
  const wt = join(root, `${++n} wt branches`);
  git(repo, ["worktree", "add", "-q", "-b", "wt-only", wt]);
  const inWt = await switchBranch(repo, { kind: "local", name: "wt-only" });
  assert.equal(inWt.ok, false); assert.equal(inWt.kind, "worktree");
  assert.ok(hasPath(inWt.sentence, wt), "the sentence says where the worktree is");
  assert.equal((await probe(repo)).branch, "feat/x");
  // Uncommitted changes are left to git: its refusal comes back in plain words and the branch stays.
  git(repo, ["checkout", "-q", "main"]);
  write(repo, "c.txt", "my change\n");
  const dirty = await switchBranch(repo, { kind: "local", name: "feat/x" });
  assert.equal(dirty.ok, false); assert.equal(dirty.kind, "dirty");
  assert.match(dirty.sentence, /Stash changes/);
  assert.equal((await probe(repo)).branch, "main");
  assert.equal(readFileSync(join(repo, "c.txt"), "utf8"), "my change\n", "the working file is untouched");
  git(repo, ["checkout", "--", "c.txt"]);
  // A merge under way: said plainly, nothing switched.
  const mergeHead = join(repo, ".git", "MERGE_HEAD");
  writeFileSync(mergeHead, "0".repeat(40) + "\n");
  const blocked = await switchBranch(repo, { kind: "local", name: "feat/x" });
  assert.equal(blocked.ok, false); assert.equal(blocked.kind, "in-progress");
  rmSync(mergeHead);
  // A remote branch as a new tracking branch (after saying so in the panel); then the local one exists.
  const other = cloneOf(bare, "branch other");
  git(other, ["checkout", "-q", "-b", "remote-only"]);
  commit(other, "r.txt", "remote\n", "remote commit");
  git(other, ["push", "-q", "-u", "origin", "remote-only"]);
  await fetchRemote(repo);
  const swR = await switchBranch(repo, { kind: "remote", remote: "origin", branch: "remote-only", local: "remote-only" });
  assert.equal(swR.ok, true, swR.sentence);
  assert.match(swR.sentence, /new branch remote-only, tracking origin\/remote-only/);
  assert.equal((await probe(repo)).branch, "remote-only");
  assert.equal(git(repo, ["config", "--get", "branch.remote-only.merge"]).stdout.trim(), "refs/heads/remote-only");
  const exists = await switchBranch(repo, { kind: "remote", remote: "origin", branch: "remote-only", local: "remote-only" });
  assert.equal(exists.ok, false); assert.equal(exists.kind, "exists");
  // A remote branch that is no longer there.
  const gone = await switchBranch(repo, { kind: "remote", remote: "origin", branch: "nope", local: "nope" });
  assert.equal(gone.ok, false); assert.equal(gone.kind, "no-branch");
});

test("stashes: list, files and their changes (tracked and untracked), push with message and untracked, ignored never taken, pop", async () => {
  const repo = newRepo("stash");
  commit(repo, [[".gitignore", "ignored.log\n"], ["a.txt", "one\n"]], "base");
  write(repo, "a.txt", "one\nchange\n");
  write(repo, "staged.txt", "staged\n");
  git(repo, ["add", "--", "staged.txt"]);
  write(repo, "untracked.txt", "new file\n");
  write(repo, "ignored.log", "secret\n");
  const head = (await probe(repo)).head;
  // Nothing to stash with untracked off when only untracked files changed.
  const onlyUntracked = newRepo("only untracked");
  commit(onlyUntracked, "a.txt", "a\n", "base");
  write(onlyUntracked, "u.txt", "u\n");
  const notTaken = await stashPush(onlyUntracked, { untracked: false });
  assert.equal(notTaken.ok, true); assert.equal(notTaken.kind, "nothing");
  assert.match(notTaken.sentence, /only untracked files changed/);
  // Stash changes: message, untracked included, ignored file stays out.
  const pushed = await stashPush(repo, { message: "my message", untracked: true, expected: { branch: "main", head } });
  assert.equal(pushed.ok, true, pushed.sentence);
  assert.equal(pushed.sentence, "Stashed your changes, untracked files included.");
  assert.match(pushed.stash, /^[0-9a-f]{40,64}$/);
  assert.equal(existsSync(join(repo, "untracked.txt")), false, "untracked file was stashed");
  assert.equal(existsSync(join(repo, "staged.txt")), false, "staged file was stashed");
  assert.equal(readFileSync(join(repo, "ignored.log"), "utf8"), "secret\n", "ignored files are never taken");
  assert.equal(readFileSync(join(repo, "a.txt"), "utf8"), "one\n", "tracked change was stashed");
  // The list: message, branch, number, age, file count.
  const list = await stashes(repo);
  assert.equal(list.ok, true, list.sentence);
  assert.equal(list.stashes.length, 1);
  const st = list.stashes[0];
  assert.equal(st.hash, pushed.stash); assert.equal(st.number, 0);
  assert.equal(st.message, "my message"); assert.equal(st.branch, "main");
  assert.ok(st.at > 0); assert.equal(st.files, 3, "a.txt, staged.txt and untracked.txt");
  // Its files, as for a commit: tracked changes and the untracked files, untracked marked.
  const files = await stashFiles(repo, st.hash);
  assert.equal(files.ok, true, files.sentence);
  assert.deepEqual(files.files.map((f) => [f.name, f.letter, Boolean(f.stashUntracked)]).sort(), [
    ["a.txt", "M", false], ["staged.txt", "A", false], ["untracked.txt", "A", true],
  ]);
  // Their changes.
  const trackedDiff = await stashFileDiff(repo, st.hash, files.files.find((f) => f.name === "a.txt"));
  assert.equal(trackedDiff.ok, true, trackedDiff.sentence);
  assert.deepEqual(trackedDiff.diff.hunks[0].lines.map((l) => [l.kind, l.text]), [["ctx", "one"], ["add", "change"]]);
  const untrackedDiff = await stashFileDiff(repo, st.hash, files.files.find((f) => f.name === "untracked.txt"));
  assert.equal(untrackedDiff.ok, true, untrackedDiff.sentence);
  assert.equal(untrackedDiff.diff.newFile, true);
  assert.deepEqual(untrackedDiff.diff.hunks[0].lines.map((l) => l.text), ["new file"]);
  const stagedDiff = await stashFileDiff(repo, st.hash, files.files.find((f) => f.name === "staged.txt"));
  assert.equal(stagedDiff.ok, true, stagedDiff.sentence);
  assert.equal(stagedDiff.diff.newFile, true);
  // Nothing left to stash.
  const nothing = await stashPush(repo, {});
  assert.equal(nothing.ok, true); assert.equal(nothing.kind, "nothing");
  assert.match(nothing.sentence, /no uncommitted changes/);
  // Pop by its commit id: changes come back, ignored file untouched, list empty.
  const popped = await stashPop(repo, st.hash, { expected: { branch: "main", head } });
  assert.equal(popped.ok, true, popped.sentence);
  assert.equal(popped.sentence, "Popped the stash.");
  assert.equal(popped.number, 0);
  assert.equal(readFileSync(join(repo, "a.txt"), "utf8"), "one\nchange\n");
  assert.equal(readFileSync(join(repo, "untracked.txt"), "utf8"), "new file\n");
  assert.equal(readFileSync(join(repo, "ignored.log"), "utf8"), "secret\n");
  assert.equal((await stashes(repo)).stashes.length, 0);
  // Without untracked: only tracked changes are stashed; the untracked file stays.
  git(repo, ["reset", "-q", "--hard", "HEAD"]);
  git(repo, ["clean", "-q", "-fd"]);
  assert.equal(existsSync(join(repo, "ignored.log")), true, "ignored files are kept by clean -fd");
  write(repo, "a.txt", "one\nchange\nagain\n");
  write(repo, "left.txt", "left\n");
  const trackedOnly = await stashPush(repo, { message: "tracked only", untracked: false });
  assert.equal(trackedOnly.ok, true, trackedOnly.sentence);
  assert.equal(trackedOnly.sentence, "Stashed your changes.");
  assert.equal(existsSync(join(repo, "left.txt")), true, "untracked files stay when not included");
  const tf = await stashFiles(repo, trackedOnly.stash);
  assert.deepEqual(tf.files.map((f) => f.name), ["a.txt"]);
  assert.equal((await stashPop(repo, trackedOnly.stash)).ok, true);
});

test("stashes: pop by commit id with two stashes, a conflict keeps the stash and lists the files, an untracked clash is refused", async () => {
  const repo = newRepo("stash two");
  commit(repo, "a.txt", "base\n", "base");
  write(repo, "a.txt", "first\n");
  const first = await stashPush(repo, { message: "first" });
  write(repo, "a.txt", "second\n");
  const second = await stashPush(repo, { message: "second" });
  assert.equal(first.ok && second.ok, true);
  let list = await stashes(repo);
  assert.deepEqual(list.stashes.map((s) => s.message), ["second", "first"], "newest first");
  assert.deepEqual(list.stashes.map((s) => s.number), [0, 1]);
  // Pop the older stash by its commit id (stash@{1}), not by its number: the newer one stays.
  const popped = await stashPop(repo, first.stash);
  assert.equal(popped.ok, true, popped.sentence);
  assert.equal(popped.number, 1, "the number was looked up again right before");
  assert.equal(readFileSync(join(repo, "a.txt"), "utf8"), "first\n");
  list = await stashes(repo);
  assert.deepEqual(list.stashes.map((s) => s.hash), [second.stash], "the other stash is still there");
  // Pop missing by id, or a changed HEAD since the person looked: nothing is changed.
  const gone = await stashPop(repo, "0".repeat(40));
  assert.equal(gone.ok, false); assert.equal(gone.kind, "no-stash");
  const changed = await stashPop(repo, second.stash, { expected: { branch: "main", head: "0".repeat(40) } });
  assert.equal(changed.ok, false); assert.equal(changed.kind, "changed");
  assert.equal((await stashes(repo)).stashes.length, 1);
  // A merge under way blocks stashing plainly.
  const mergeHead = join(repo, ".git", "MERGE_HEAD");
  writeFileSync(mergeHead, "0".repeat(40) + "\n");
  const blocked = await stashPush(repo, {});
  assert.equal(blocked.ok, false); assert.equal(blocked.kind, "in-progress");
  rmSync(mergeHead);
  // Pop with a conflict: the stash is kept and the conflicted file is named.
  git(repo, ["checkout", "--", "a.txt"]);
  git(repo, ["stash", "clear"]);
  write(repo, "a.txt", "stashed change\n");
  const conflictStash = await stashPush(repo, { message: "conflict" });
  assert.equal(conflictStash.ok, true);
  write(repo, "a.txt", "current change\n");
  git(repo, ["add", "--", "a.txt"]);
  git(repo, ["commit", "-q", "-m", "current"]);
  herdr.__state.calls = [];
  const conflicted = await stashPop(repo, conflictStash.stash, { expected: { branch: "main", head: (await probe(repo)).head } });
  assert.equal(conflicted.ok, false);
  assert.equal(conflicted.kind, "conflict");
  assert.deepEqual(conflicted.files, ["a.txt"], "the conflicted files are listed");
  assert.match(conflicted.sentence, /stash was kept/i);
  assert.match(conflicted.sentence, /a\.txt/);
  assert.equal((await stashes(repo)).stashes.some((s) => s.hash === conflictStash.stash), true, "the stash is kept after a conflict");
  assert.equal(herdr.__state.calls.some(([, args]) => args.includes("stash") && args.includes("drop")), false, "a conflict never drops the stash");
  // With only conflicted entries left, stashing refuses because of the conflicts, never "nothing to stash".
  const conflictedPush = await stashPush(repo, {});
  assert.equal(conflictedPush.ok, false);
  assert.equal(conflictedPush.kind, "conflicted");
  assert.match(conflictedPush.sentence, /1 conflicted file/);
  // An untracked file that would be overwritten: git's refusal in plain words, the stash kept.
  const other = newRepo("stash untracked clash");
  commit(other, "a.txt", "a\n", "base");
  write(other, "u.txt", "in the stash\n");
  const uStash = await stashPush(other, { untracked: true });
  assert.equal(uStash.ok, true, uStash.sentence);
  write(other, "u.txt", "mine now\n");
  const clash = await stashPop(other, uStash.stash);
  assert.equal(clash.ok, false);
  assert.equal(clash.kind, "untracked");
  assert.match(clash.sentence, /stash was kept/i);
  assert.match(clash.sentence, /untracked file/);
  assert.equal(readFileSync(join(other, "u.txt"), "utf8"), "mine now\n", "the untracked file is untouched");
  assert.equal((await stashes(other)).stashes.length, 1, "the stash is kept");
});

test("writes run the person's own filters too (Git LFS works), unlike reading", async () => {
  const repo = newRepo("filter write");
  commit(repo, [[".gitattributes", "f.txt filter=mark\n"], ["f.txt", "one\n"]], "base");
  git(repo, ["config", "filter.mark.clean", "cat"]);
  git(repo, ["config", "filter.mark.smudge", "echo ran >> filter-ran.txt; cat"]);
  git(repo, ["checkout", "-q", "-b", "other"]);
  commit(repo, [["f.txt", "two\n"]], "two");
  git(repo, ["checkout", "-q", "main"]);
  const marker = join(repo, "filter-ran.txt");
  rmSync(marker, { force: true });
  // Reading clears the filter drivers: none of it runs the person's filter.
  const p = await probe(repo);
  await fileDiff(repo, { path: "f.txt" });
  await commitFiles(repo, p.head, {});
  assert.equal(existsSync(marker), false, "reading runs no filter");
  // Switching branches checks files out; the person's own smudge filter runs for the write.
  const sw = await switchBranch(repo, { kind: "local", name: "other" });
  assert.equal(sw.ok, true, sw.sentence);
  assert.equal(existsSync(marker), true, "the person's smudge filter ran for the write");
  assert.equal(readFileSync(join(repo, "f.txt"), "utf8"), "two\n");
});

test("a hook that asks for input ends at the time limit: only git is killed, the remote untouched, honest report", async () => {
  const bare = bareRemote("hook hang");
  const repo = newRepo("hook hang");
  commit(repo, "a.txt", "one\n", "one");
  git(repo, ["remote", "add", "origin", bare]);
  const hook = join(repo, ".git", "hooks", "pre-push");
  writeFileSync(hook, "#!/bin/sh\necho $$ > hook.pid\necho started >> hook-out.txt\ni=0\nwhile [ $i -lt 60 ]; do sleep 1; i=$((i+1)); done\n");
  chmodSync(hook, 0o755);
  herdr.__state.waitForFile = join(repo, "hook-out.txt"); // the kill waits, bounded, for the hook to be up
  let hookPid = 0;
  try {
    const plan = await planPush(repo);
    assert.equal(plan.ok, true, plan.sentence);
    const started = Date.now();
    const r = await pushBranch(plan, { timeout: 900 });
    const took = Date.now() - started;
    assert.equal(r.ok, false);
    assert.equal(r.kind, "timeout");
    assert.match(r.sentence, /Meoworc stopped waiting/i);
    assert.match(r.sentence, /may still be finishing/i);
    assert.match(r.sentence, /remote check says what arrived/i);
    assert.match(r.sentence, /branch main is not on origin now/i, "the remote is read after the timeout and says it is not there");
    assert.match(r.sentence, /stay locked until the remote has the branch|Unlock anyway/);
    assert.ok(took >= 700 && took < 45000, `ended at the limit (took ${took} ms)`);
    // Herdr kills only git itself: the hook child keeps running until the test ends it.
    const out = join(repo, "hook-out.txt");
    hookPid = () => pidFromFile(join(repo, "hook.pid"));
    assert.ok(await until(() => existsSync(out) && hookPid() > 0 && alivePid(hookPid()), 30000), "the hook child outlives git (only git itself was killed)");
    assert.equal(git(bare, ["for-each-ref", "--format=%(refname)"]).stdout.trim(), "", "nothing was pushed");
  } finally {
    herdr.__state.waitForFile = null;
    await killWhenWritten(join(repo, "hook.pid"), 2000);
  }
  assert.ok(await until(() => !alivePid(pidFromFile(join(repo, "hook.pid"))), 5000), "the hook is ended");
  assert.ok(await endLeftovers("hook hang"), "nothing this test started is left alive");
  const held = await checkTimedOut(repo);
  assert.equal(held.blocked, true, "a push stays locked until the remote has the branch");
  assert.match(held.report.sentence, /not on origin now|remote has not shown the branch yet/);
  const unlocked = await unlockTimedOut(repo);
  assert.equal(unlocked.unlocked, true);
  assert.equal(timedOutWrite(repo), null, "Unlock anyway clears the lock");
});

// ------------------------------------------------------------------------------------------------ review fixes M1-M5
test("stash pop applies by commit id and drops only that id; another stash pushed or dropped in between is handled", async () => {
  const make = (label) => {
    const dir = newRepo(label);
    commit(dir, [["a.txt", "a\n"], ["b.txt", "base b\n"], ["c.txt", "base c\n"]], "base");
    write(dir, "b.txt", "B\n");
    return { dir, B: null };
  };
  const pushB = async (dir) => { const r = await stashPush(dir, { message: "B" }); assert.equal(r.ok, true, r.sentence); return r.stash; };
  const listOf = async (dir) => (await stashes(dir)).stashes;
  try {
    // 1. Another stash pushed between our first listing and the apply: apply still applies B by its id, and the
    //    fresh listing finds B at its new number; only B is dropped, C stays.
    {
      const { dir } = make("pop race push before apply");
      const B = await pushB(dir);
      let injected = false;
      herdr.__state.execBefore = (_cmd, args) => {
        if (!injected && args.includes("stash") && args.includes("apply")) {
          injected = true;
          write(dir, "c.txt", "C\n");
          git(dir, ["stash", "push", "-q", "-m", "Cext", "--", "c.txt"]);
        }
      };
      const r = await stashPop(dir, B);
      assert.equal(r.ok, true, r.sentence);
      assert.equal(r.sentence, "Popped the stash.");
      assert.equal(readFileSync(join(dir, "b.txt"), "utf8"), "B\n");
      const list = await listOf(dir);
      assert.deepEqual(list.map((s) => s.message), ["Cext"], "C remains, B dropped");
    }
    // 2. B dropped by somebody else before our apply: the commit id still applies it; the fresh list has no B, so
    //    nothing is dropped.
    {
      const { dir } = make("pop race drop before apply");
      const B = await pushB(dir);
      let dropped = false;
      herdr.__state.execBefore = (_cmd, args) => {
        if (!dropped && args.includes("stash") && args.includes("apply")) { dropped = true; git(dir, ["stash", "drop", "-q", "stash@{0}"]); }
      };
      const r = await stashPop(dir, B);
      assert.equal(r.ok, true, r.sentence);
      assert.match(r.sentence, /no longer in the list, so nothing was dropped/);
      assert.equal(readFileSync(join(dir, "b.txt"), "utf8"), "B\n");
      assert.equal((await listOf(dir)).length, 0);
    }
    // 3. B dropped by somebody else between our apply and our fresh listing: nothing is left to drop.
    {
      const { dir } = make("pop race drop before relist");
      const B = await pushB(dir);
      let lists = 0;
      herdr.__state.execBefore = (_cmd, args) => {
        if (args.includes("stash") && args.includes("list")) {
          lists++;
          if (lists === 2) git(dir, ["stash", "drop", "-q", "stash@{0}"]);
        }
      };
      const r = await stashPop(dir, B);
      assert.equal(r.ok, true, r.sentence);
      assert.match(r.sentence, /no longer in the list, so nothing was dropped/);
      assert.equal(readFileSync(join(dir, "b.txt"), "utf8"), "B\n");
      assert.equal((await listOf(dir)).length, 0);
    }
    // 4. Another stash pushed between the fresh listing and the drop: the number now points at C; git drops C and
    //    prints C's id; C is put back at once with git stash store and its message, B stays listed.
    {
      const { dir } = make("pop race push before drop");
      const B = await pushB(dir);
      let cHash = null;
      herdr.__state.execBefore = (_cmd, args) => {
        if (args.includes("stash") && args.includes("drop")) {
          write(dir, "c.txt", "C\n");
          git(dir, ["stash", "push", "-q", "-m", "Cext", "--", "c.txt"]);
          cHash = git(dir, ["rev-parse", "refs/stash"]).stdout.trim();
        }
      };
      const r = await stashPop(dir, B);
      assert.equal(r.ok, true, r.sentence);
      assert.match(r.sentence, /another stash had taken that number in between and was dropped instead; it was put back/i);
      const list = await listOf(dir);
      assert.equal(list.length, 2, "both B and the wrongly dropped C are listed");
      assert.equal(list.some((s) => s.hash === B), true);
      assert.equal(list.some((s) => s.hash === cHash), true);
      assert.equal(list.find((s) => s.hash === cHash).message, "Cext", "C's message was kept");
      assert.equal(readFileSync(join(dir, "b.txt"), "utf8"), "B\n");
    }
  } finally {
    herdr.__state.execBefore = null;
  }
});

test("cherry-pick, revert, bisect and am under way lock writes, name which, and count conflicted files", async () => {
  // Real cherry-pick conflict.
  const repo = newRepo("cherry pick");
  commit(repo, "a.txt", "base\n", "base");
  git(repo, ["checkout", "-q", "-b", "other"]);
  commit(repo, "a.txt", "other\n", "other");
  git(repo, ["checkout", "-q", "main"]);
  const mainHead = commit(repo, "a.txt", "main\n", "main");
  git(repo, ["cherry-pick", "other"], { ok: false });
  const p = await probe(repo);
  assert.equal(p.state.cherryPick, true);
  assert.ok(p.conflicted >= 1);
  const checks = [
    ["pull", () => pullFastForward(repo)],
    ["switch", () => switchBranch(repo, { kind: "local", name: "other" })],
    ["stash push", () => stashPush(repo, {})],
    ["stash pop", () => stashPop(repo, "a".repeat(40))],
    ["fetch", () => fetchRemote(repo)],
    ["push plan", () => planPush(repo)],
    ["push", () => pushBranch({ folder: repo, branch: "main", remote: "origin", remoteBranch: "main", head: mainHead, remoteTarget: null, setUpstream: false, upstream: "origin/main" })],
  ];
  for (const [name, fn] of checks) {
    const r = await fn();
    assert.equal(r.ok, false, `${name}: ok`);
    assert.equal(r.kind, "in-progress", `${name}: kind`);
    assert.match(r.sentence, /cherry-pick/i, name);
    assert.match(r.sentence, /1 conflicted file/i, `${name}: conflicted files counted`);
  }
  git(repo, ["cherry-pick", "--abort"]);
  // Real revert conflict.
  const rr = newRepo("revert");
  const c1 = commit(rr, "a.txt", "one\n", "one");
  commit(rr, "a.txt", "two\n", "two");
  git(rr, ["revert", "--no-edit", c1], { ok: false });
  assert.equal((await probe(rr)).state.revert, true);
  const rev = await switchBranch(rr, { kind: "local", name: "main" });
  assert.equal(rev.ok, false); assert.equal(rev.kind, "in-progress");
  assert.match(rev.sentence, /revert/i); assert.match(rev.sentence, /1 conflicted file/i);
  git(rr, ["revert", "--abort"]);
  // Bisect and git am states (real marker files).
  const bis = newRepo("bisect marker");
  commit(bis, "a.txt", "a\n", "one");
  writeFileSync(join(bis, ".git", "BISECT_LOG"), "# bisect log\n");
  assert.equal((await probe(bis)).state.bisect, true);
  const b = await switchBranch(bis, { kind: "local", name: "other" });
  assert.equal(b.ok, false); assert.equal(b.kind, "in-progress"); assert.match(b.sentence, /bisect/i);
  rmSync(join(bis, ".git", "BISECT_LOG"));
  const am = newRepo("am marker");
  commit(am, "a.txt", "a\n", "one");
  mkdirSync(join(am, ".git", "rebase-apply"), { recursive: true });
  writeFileSync(join(am, ".git", "rebase-apply", "applying"), "");
  assert.equal((await probe(am)).state.am, true);
  const a = await stashPush(am, {});
  assert.equal(a.ok, false); assert.equal(a.kind, "in-progress"); assert.match(a.sentence, /git am/i);
});

test("time limit under four host behaviours, a lock left named on Check again and never removed, remote read after push", async () => {
  const setup = (label) => {
    const bare = bareRemote(`${label} bare`);
    const repo = newRepo(label);
    commit(repo, "a.txt", "one\n", "one");
    git(repo, ["remote", "add", "origin", bare]);
    const hook = join(repo, ".git", "hooks", "pre-push");
    writeFileSync(hook, "#!/bin/sh\necho $$ > hook.pid\necho started >> hook-did.txt\ni=0\nwhile [ $i -lt 60 ]; do sleep 1; i=$((i+1)); done\n");
    chmodSync(hook, 0o755);
    return { bare, repo, hook };
  };
  try {
    // (a) Group ended (a host that kills the tree) and a lock left behind: named on Check again, never removed.
    herdr.__state.execTimeoutMode = "group";
    {
      const { bare, repo } = setup("timeout group");
      herdr.__state.waitForFile = join(repo, "hook-did.txt"); // the kill waits, bounded, for the hook to be up
      try {
        const plan = await planPush(repo);
        assert.equal(plan.ok, true, plan.sentence);
        const r = await pushBranch(plan, { timeout: 700 });
        assert.equal(r.kind, "timeout");
        assert.match(r.sentence, /Meoworc stopped waiting/);
        const marker = join(repo, "hook-did.txt");
        const hookPid = () => pidFromFile(join(repo, "hook.pid"));
        assert.ok(await until(() => existsSync(marker) && hookPid() > 0, 30000), "the hook started before the kill");
        assert.ok(await until(() => !alivePid(hookPid()), 5000), "group kill ended the hook too");
        assert.equal(git(bare, ["for-each-ref", "--format=%(refname)"]).stdout.trim(), "", "remote untouched");
        const folder = plan.folder;
        const lock = join(folder, ".git", "index.lock");
        writeFileSync(lock, "");
        const held = await checkTimedOut(folder);
        assert.equal(held.blocked, true, "a lock keeps the repository locked");
        assert.ok(hasPath(held.report.sentence, lock), "names the lock path");
        assert.equal(existsSync(lock), true, "Meoworc never removes a lock itself");
        rmSync(lock);
        const heldRemote = await checkTimedOut(folder);
        assert.equal(heldRemote.blocked, true, "push waits for the remote or Unlock anyway");
        assert.match(heldRemote.report.sentence, /remote has not shown the branch yet/i);
        assert.equal((await unlockTimedOut(folder)).unlocked, true);
        assert.equal(timedOutWrite(folder), null);
        assert.equal((await checkTimedOut(folder)).blocked, false, "never a lock for ever");
      } finally {
        herdr.__state.waitForFile = null;
        await killWhenWritten(join(repo, "hook.pid"), 2000);
      }
    }
    assert.ok(await endLeftovers("timeout group"), "nothing left from the group mode");
    // (b) Only git itself ended (real Herdr): the hook child keeps running; writes stay locked until a check.
    herdr.__state.execTimeoutMode = "git";
    {
      const { repo } = setup("timeout git only");
      herdr.__state.waitForFile = join(repo, "hook-did.txt");
      try {
        const plan = await planPush(repo);
        assert.equal(plan.ok, true, plan.sentence);
        const r = await pushBranch(plan, { timeout: 700 });
        assert.equal(r.kind, "timeout");
        const marker = join(repo, "hook-did.txt");
        const hookPid = () => pidFromFile(join(repo, "hook.pid"));
        assert.ok(await until(() => existsSync(marker) && hookPid() > 0 && alivePid(hookPid()), 30000), "the hook child outlives git");
        assert.ok(timedOutWrite(plan.folder));
        assert.ok(await killWhenWritten(join(repo, "hook.pid"), 2000), "the hook was running");
        assert.ok(await until(() => !alivePid(hookPid()), 5000), "the hook is ended");
        const held2 = await checkTimedOut(plan.folder);
        assert.equal(held2.blocked, true, "push still waits for the remote (not arrived)");
        assert.equal((await unlockTimedOut(plan.folder)).unlocked, true);
        assert.equal(timedOutWrite(plan.folder), null);
      } finally {
        herdr.__state.waitForFile = null;
        await killWhenWritten(join(repo, "hook.pid"), 2000);
      }
    }
    assert.ok(await endLeftovers("timeout git only"), "nothing left from the git-only mode");
    // (c) Nothing ended: git keeps running after the limit and the push completes; the lock holds until the
    //     remote read shows it arrived.
    herdr.__state.execTimeoutMode = "none";
    {
      const bare = bareRemote("timeout none bare");
      const repo = newRepo("timeout none");
      const one = commit(repo, "a.txt", "one\n", "one");
      git(repo, ["remote", "add", "origin", bare]);
      const hook = join(repo, ".git", "hooks", "pre-push");
      writeFileSync(hook, "#!/bin/sh\nsleep 1\nexit 0\n");
      chmodSync(hook, 0o755);
      const plan = await planPush(repo);
      assert.equal(plan.ok, true, plan.sentence);
      const r = await pushBranch(plan, { timeout: 400 });
      assert.equal(r.kind, "timeout");
      assert.match(r.sentence, /The branch main is not on origin now|did arrive/, "says what the remote showed at the time");
      const folder = plan.folder;
      assert.ok(timedOutWrite(folder));
      const again = await pushBranch(plan, { timeout: 400 });
      assert.equal(again.ok, false); assert.equal(again.kind, "blocked", "writes stay locked while it is unclear");
      // Wait for git (still running) to finish the push.
      let at = "";
      for (let i = 0; i < 60 && at !== one; i++) { await wait(100); const rr = git(bare, ["rev-parse", "--verify", "-q", "refs/heads/main"], { ok: false }); at = rr.status === 0 ? rr.stdout.trim() : ""; }
      assert.equal(at, one, "the push completed after we stopped waiting");
      const clear = await checkTimedOut(folder);
      assert.equal(clear.blocked, false);
      assert.match(clear.report.remoteText, /did arrive on origin\/main/);
      assert.equal((await fetchRemote(folder)).ok, true, "writes are unlocked after the check");
    }
    // (d) A host that answers with an error code at the limit instead of rejecting: still the timeout report.
    herdr.__state.execTimeoutMode = "resolve";
    {
      const bare = bareRemote("timeout resolve bare");
      const repo = newRepo("timeout resolve");
      const one = commit(repo, "a.txt", "one\n", "one");
      git(repo, ["remote", "add", "origin", bare]);
      const hook = join(repo, ".git", "hooks", "pre-push");
      writeFileSync(hook, "#!/bin/sh\nsleep 1\nexit 0\n");
      chmodSync(hook, 0o755);
      const plan = await planPush(repo);
      assert.equal(plan.ok, true, plan.sentence);
      const r = await pushBranch(plan, { timeout: 400 });
      assert.equal(r.ok, false); assert.equal(r.kind, "timeout");
      assert.match(r.sentence, /Meoworc stopped waiting/);
      let at = "";
      for (let i = 0; i < 60 && at !== one; i++) { await wait(100); const rr = git(bare, ["rev-parse", "--verify", "-q", "refs/heads/main"], { ok: false }); at = rr.status === 0 ? rr.stdout.trim() : ""; }
      assert.equal(at, one);
      const clear = await checkTimedOut(plan.folder);
      assert.equal(clear.blocked, false);
      assert.match(clear.report.remoteText, /did arrive on origin\/main/);
    }
  } finally {
    herdr.__state.execTimeoutMode = "git";
    herdr.__state.waitForFile = null;
  }
  assert.ok(await endLeftovers("timeout none") && await endLeftovers("timeout resolve") && await endLeftovers("timeout group") && await endLeftovers("timeout git only"), "nothing this test started is left alive");
});

test("a held output: when git ended and a program it started still holds its output, a write ends at our own limit and a late answer changes nothing", async () => {
  const bare = bareRemote("held pipes bare");
  const repo = newRepo("held pipes");
  commit(repo, "a.txt", "one\n", "one");
  git(repo, ["remote", "add", "origin", bare]);
  commit(repo, "b.txt", "two\n", "two");
  const plan = await planPush(repo);
  assert.equal(plan.ok, true, plan.sentence);
  const saved = { ...GIT_LIMITS };
  try {
    GIT_LIMITS.grace = 80; // Herdr's limit 80 ms, our own limit 80 ms past it
    herdr.__state.execTimeoutMode = "held";
    herdr.__state.heldWhen = (_c, args) => args.includes("push");
    herdr.__state.held = [];
    const started = Date.now();
    const outcome = await Promise.race([pushBranch(plan, { timeout: 80 }), wait(10000).then(() => ({ hung: true }))]);
    const took = Date.now() - started;
    assert.equal(outcome.hung, undefined, "the write ends at our own limit, not never");
    assert.equal(outcome.ok, false); assert.equal(outcome.kind, "timeout");
    assert.match(outcome.sentence, /Meoworc stopped waiting/i);
    assert.match(outcome.sentence, /may have finished and a program/i, "the words fit git ended and a holder left");
    assert.match(outcome.sentence, /branch main is not on origin now/i);
    assert.ok(took >= 150 && took < 8000, `Herdr's limit plus our grace (took ${took} ms)`);
    const first = timedOutWrite(plan.folder);
    assert.ok(first, "a lock is kept after the time-out");
    assert.equal(herdr.__state.held.length, 1, "the held exec was never answered by the stand-in");
    // A late success of the abandoned exec neither clears the lock nor replaces the report.
    herdr.__state.held[0].resolve({ code: 0, stdout: "", stderr: "" });
    await wait(40);
    assert.equal(timedOutWrite(plan.folder), first, "a late answer overwrites nothing and opens no lock");
    // The person unlocks; a newer action succeeds and a late failure opens no lock either.
    assert.equal((await unlockTimedOut(plan.folder)).unlocked, true);
    assert.equal(timedOutWrite(plan.folder), null);
    assert.equal((await fetchRemote(plan.folder, { timeout: 5000 })).ok, true);
    herdr.__state.held = [];
    const again = await planPush(plan.folder);
    assert.equal(again.ok, true, again.sentence);
    const second = await pushBranch(again, { timeout: 80 });
    assert.equal(second.kind, "timeout");
    assert.ok(timedOutWrite(plan.folder));
    assert.equal((await unlockTimedOut(plan.folder)).unlocked, true);
    herdr.__state.held[0].reject(new Error("late failure"));
    await wait(40);
    assert.equal(timedOutWrite(plan.folder), null, "a late failure opens no lock");
    assert.equal((await fetchRemote(plan.folder, { timeout: 5000 })).ok, true, "a newer action still works");
  } finally {
    Object.assign(GIT_LIMITS, saved);
    herdr.__state.execTimeoutMode = "git";
    herdr.__state.heldWhen = null;
    herdr.__state.held = [];
  }
});

test("a held output on a read: probe ends at our own limit instead of hanging", async () => {
  const repo = newRepo("held read");
  commit(repo, "a.txt", "one\n", "one");
  const saved = { ...GIT_LIMITS };
  try {
    Object.assign(GIT_LIMITS, { read: 60, grace: 80 });
    herdr.__state.execTimeoutMode = "held";
    herdr.__state.heldWhen = (_c, args) => args.includes("--absolute-git-dir");
    herdr.__state.held = [];
    const started = Date.now();
    const p = await Promise.race([probe(repo), wait(10000).then(() => ({ hung: true }))]);
    const took = Date.now() - started;
    assert.equal(p.hung, undefined, "the read ends at our own limit, not never");
    assert.equal(p.ok, false); assert.equal(p.kind, "timeout");
    assert.match(p.sentence, /took too long/i);
    assert.match(p.detail ?? "", /may have finished and a program/i);
    assert.ok(took >= 130 && took < 8000, `the read limit plus our grace (took ${took} ms)`);
  } finally {
    Object.assign(GIT_LIMITS, saved);
    herdr.__state.execTimeoutMode = "git";
    herdr.__state.heldWhen = null;
    herdr.__state.held = [];
  }
});

test("our upper limit uses the caller's timer; with no global setTimeout and a dead timer it still ends honestly", async () => {
  const saved = { ...GIT_LIMITS };
  const realSetTimeout = globalThis.setTimeout, realClearTimeout = globalThis.clearTimeout;
  try {
    GIT_LIMITS.grace = 40;
    herdr.__state.execTimeoutMode = "held";
    herdr.__state.heldWhen = null;
    // 1) The caller's own timer is asked for limit + grace and cancelled when the answer is there.
    herdr.__state.held = [];
    let asked = 0, fire = null, cancelled = false;
    const timer = { after(ms, handler) { asked = ms; fire = handler; return { cancel() { cancelled = true; } }; } };
    const p = boundedExec("git", ["push"], { timeout: 60, timer });
    assert.equal(asked, 100, "Herdr's limit plus our grace");
    assert.equal(typeof fire, "function");
    fire();
    await assert.rejects(p, (e) => e.ownLimit === true && /timed out waiting for its output/.test(e.message));
    assert.equal(cancelled, true, "the caller's timer is cancelled once the answer is there");
    // 2) Like the mod runtime: no global setTimeout at all. A dead caller timer throws: no throw, honest limit at once.
    globalThis.setTimeout = undefined; globalThis.clearTimeout = undefined;
    const dead = { after() { throw new Error("dead cx"); } };
    await assert.rejects(boundedExec("git", ["push"], { timeout: 60, timer: dead }), (e) => e.ownLimit === true);
    // 3) No global setTimeout, a live caller timer: our own limit fires from that timer.
    herdr.__state.held = [];
    const live = { after(ms, handler) { const t = realSetTimeout(handler, ms); return { cancel() { realClearTimeout(t); } }; } };
    const again = await Promise.race([
      boundedExec("git", ["push"], { timeout: 40, timer: live }).then(() => ({ ok: true }), (e) => ({ err: e })),
      new Promise((r) => realSetTimeout(() => r({ hung: true }), 5000)),
    ]);
    assert.equal(again.hung, undefined, "ends from the caller's timer");
    assert.equal(again.err?.ownLimit, true); assert.match(again.err.message, /timed out waiting for its output/);
    // 4) A read and a write run through git.js without any global setTimeout (as in Herdr).
    herdr.__state.execTimeoutMode = "git";
    const repo = newRepo("no settimeout");
    commit(repo, "a.txt", "one\n", "one");
    const pr = await probe(repo, { timer: live });
    assert.equal(pr.ok, true, pr.sentence);
    for (const [, , opts] of herdr.__state.calls.slice(-8)) {
      assert.equal("timer" in opts, false, "the host exec never gets our timer object");
      assert.equal(Object.values(opts).some((v) => typeof v === "function"), false, "host options are plain data only");
    }
    const bare = bareRemote("no settimeout bare");
    git(repo, ["remote", "add", "origin", bare]);
    const plan = await planPush(repo, { timer: live });
    assert.equal(plan.ok, true, plan.sentence);
    const pushed = await pushBranch(plan, { timeout: 30_000, timer: live });
    assert.equal(pushed.ok, true, pushed.sentence);
  } finally {
    globalThis.setTimeout = realSetTimeout; globalThis.clearTimeout = realClearTimeout;
    Object.assign(GIT_LIMITS, saved);
    herdr.__state.execTimeoutMode = "git";
    herdr.__state.held = [];
  }
});

test("mod code uses only globals the Herdr runtime has (no bare setTimeout, setInterval, AbortController and the like)", () => {
  const bad = /(^|[^.\w])(setTimeout|setInterval|setImmediate|clearTimeout|clearInterval|AbortController|AbortSignal|queueMicrotask|requestAnimationFrame)\s*\(/;
  const dir = new URL("../mods/meoworc/", import.meta.url);
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".js"))) {
    const src = readFileSync(new URL(f, dir), "utf8");
    for (const [i, line] of src.split("\n").entries()) {
      if (/^\s*(\/\/|\*)/.test(line)) continue;
      if (line.includes("typeof setTimeout === \"function\"") || line.includes("typeof clearTimeout === \"function\"")) continue; // guarded Node-test fallback
      const m = bad.exec(line);
      assert.equal(m, null, `${f}:${i + 1} uses ${m?.[2]} which the Herdr mod runtime may lack: ${line.trim().slice(0, 90)}`);
    }
  }
});

test("only a missing program is Git is not installed; other host refusals are Git could not finish with Details", async () => {
  const dir = newRepo("host refusal");
  commit(dir, "a.txt", "a\n", "one");
  const r = await runWrite(dir, { what: "fetch", timeout: 2000 }, async (run) => {
    herdr.__state.execReject = "Command killed by host";
    try { return await run(fetchCommand("origin")); } finally { herdr.__state.execReject = null; }
  });
  assert.equal(r.ok, false);
  assert.equal(r.kind, "finish");
  assert.match(r.sentence, /Git could not finish/);
  assert.match(r.detail, /Command killed by host/);
  // Another error whose words mention a timeout is not Herdr's time limit: it is Git could not finish, with Details.
  const confusing = await runWrite(dir, { what: "fetch", timeout: 2000 }, async (run) => {
    herdr.__state.execReject = "host said: connection timed out; timeout is not git's answer";
    try { return await run(fetchCommand("origin")); } finally { herdr.__state.execReject = null; }
  });
  assert.equal(confusing.ok, false);
  assert.equal(confusing.kind, "finish");
  assert.match(confusing.sentence, /Git could not finish/);
  assert.match(confusing.detail, /connection timed out/);
  const m = await runWrite(dir, { what: "fetch", timeout: 2000 }, async (run) => {
    herdr.__state.missing = true;
    try { return await run(fetchCommand("origin")); } finally { herdr.__state.missing = false; }
  });
  assert.equal(m.ok, false);
  assert.equal(m.kind, "no-git");
  assert.equal(m.sentence, NO_GIT);
});

test("a timeout during a stash pop reads the state: the stash is still there, changed files counted, Check again clears", async () => {
  const repo = newRepo("stash timeout report");
  commit(repo, "a.txt", "base\n", "base");
  write(repo, "a.txt", "saved\n");
  const st = await stashPush(repo, { message: "keep me" });
  assert.equal(st.ok, true, st.sentence);
  write(repo, "a.txt", "dirty after the stash\n");
  const r = await runWrite(repo, { what: "stashPop" }, async () => ({ ok: false, kind: "timeout", sentence: "took too long", timeoutContext: { stashHash: st.stash } }));
  assert.equal(r.kind, "timeout");
  assert.match(r.sentence, /The stash [0-9a-f]{7} is still in the list/);
  assert.match(r.sentence, /Changed files now \(1\): a\.txt/);
  assert.match(r.sentence, /Check again/);
  const entry = timedOutWrite(repo);
  assert.ok(entry);
  assert.equal(entry.report.stashText, `The stash ${st.stash.slice(0, 7)} is still in the list.`);
  const clear = await checkTimedOut(repo);
  assert.equal(clear.blocked, false);
});


// ------------------------------------------------------------------------------------------------ re-review at 1c2737c
test("every command that talks to a remote runs with the write prefix: no asking, ssh BatchMode", async () => {
  const bare = bareRemote("remote prefix");
  const repo = newRepo("remote prefix");
  commit(repo, "a.txt", "one\n", "one");
  git(repo, ["remote", "add", "origin", bare]);
  git(repo, ["push", "-q", "-u", "origin", "main"]);
  const two = commit(repo, "a.txt", "two\n", "two");
  herdr.__state.calls = [];
  assert.equal((await fetchRemote(repo)).ok, true);
  assert.equal((await pullFastForward(repo)).ok, true);
  const plan = await planPush(repo);
  assert.equal(plan.ok, true, plan.sentence);
  assert.equal((await pushBranch(plan)).ok, true);
  // The timeout report's ls-remote is a remote command too.
  await runWrite(repo, { what: "push", timeout: 1500 }, async () => ({
    ok: false, kind: "timeout", sentence: "Git took too long",
    timeoutContext: { push: { remote: "origin", remoteBranch: "main", head: two, branch: "main" } },
  }));
  await unlockTimedOut(repo);
  const commandOf = (args) => {
    let i = 0;
    while (i < args.length) {
      if (args[i] === "--no-pager") { i++; continue; }
      if (args[i] === "-c") { i += 2; continue; }
      return args[i];
    }
    return null;
  };
  const remoteCalls = herdr.__state.calls.filter(([cmd, args]) => cmd === "git" && ["fetch", "pull", "push", "ls-remote"].includes(commandOf(args)));
  const seen = new Set(remoteCalls.map(([, args]) => commandOf(args)));
  for (const c of ["fetch", "pull", "push", "ls-remote"]) assert.ok(seen.has(c), `a real ${c} call was checked`);
  for (const [, args] of remoteCalls) {
    assert.ok(args.includes("credential.interactive=false"), `${commandOf(args)}: credential.interactive=false`);
    assert.ok(args.includes("core.askPass="), `${commandOf(args)}: empty core.askPass`);
    assert.ok(args.some((a) => a.startsWith("core.sshCommand=")), `${commandOf(args)}: ssh BatchMode through core.sshCommand`);
    assert.equal(args[0], "--no-pager");
  }
});

test("ls-remote after a timed-out push never asks: a GIT_ASKPASS script does not run", async () => {
  const srv = await authServer();
  const marker = join(root, `${++n} askpass-ran.txt`);
  const script = join(root, `${++n} askpass.sh`);
  writeFileSync(script, `#!/bin/sh\ntouch '${marker}'\nexit 0\n`);
  chmodSync(script, 0o755);
  const oldAsk = process.env.GIT_ASKPASS, oldTerm = process.env.GIT_TERMINAL_PROMPT;
  try {
    process.env.GIT_ASKPASS = script;
    delete process.env.GIT_TERMINAL_PROMPT;
    const repo = httpClient("push timeout ls-remote askpass", `http://127.0.0.1:${srv.port}/repo.git`);
    const head = commit(repo, "a.txt", "a\n", "one");
    herdr.__state.calls = [];
    const r = await runWrite(repo, { what: "push", timeout: 2000 }, async () => ({
      ok: false, kind: "timeout", sentence: "Git took too long",
      timeoutContext: { push: { remote: "origin", remoteBranch: "main", head, branch: "main" } },
    }));
    assert.equal(r.ok, false); assert.equal(r.kind, "timeout");
    assert.equal(existsSync(marker), false, "the askpass script never ran");
    const ls = herdr.__state.calls.filter(([, args]) => args.includes("ls-remote"));
    assert.ok(ls.length >= 1, "the timeout report read the remote with ls-remote");
    const args = ls[0][1];
    assert.ok(args.includes("credential.interactive=false"));
    assert.ok(args.includes("core.askPass="));
    assert.match(r.sentence, /could not be checked|is not on origin now/i);
    await unlockTimedOut(repo);
  } finally {
    if (oldAsk == null) delete process.env.GIT_ASKPASS; else process.env.GIT_ASKPASS = oldAsk;
    if (oldTerm == null) delete process.env.GIT_TERMINAL_PROMPT; else process.env.GIT_TERMINAL_PROMPT = oldTerm;
    await srv.close();
  }
});

test("stash pop with a translated git or somebody else dropping at the drop time: restores only what the listings or git name as ours", async () => {
  const make = (label) => {
    const dir = newRepo(label);
    commit(dir, [["a.txt", "a\n"], ["b.txt", "base b\n"], ["c.txt", "base c\n"]], "base");
    return dir;
  };
  const pushStash = async (dir, message, file, body) => { write(dir, file, body); const r = await stashPush(dir, { message }); assert.equal(r.ok, true, r.sentence); return r.stash; };
  const listOf = async (dir) => (await stashes(dir)).stashes;
  try {
    // A. Translated drop output + another stash pushed above the chosen one before the drop: the drop by the
    //    fresh number takes the other stash D; the listings before/after name D, D is put back with its message,
    //    and the sentence says the chosen stash B is still listed.
    {
      const dir = make("pop translated wrong drop");
      const B = await pushStash(dir, "B", "b.txt", "B\n");
      const D = await pushStash(dir, "D", "c.txt", "D\n");
      let raced = false;
      herdr.__state.execBefore = (_cmd, args) => {
        if (!raced && args.includes("stash") && args.includes("drop")) {
          raced = true;
          write(dir, "a.txt", "C\n");
          git(dir, ["stash", "push", "-q", "-m", "Cext", "--", "a.txt"]);
        }
      };
      herdr.__state.execTransform = (cmd, args) => (cmd === "git" && args.includes("stash") && args.includes("drop") ? { stdout: "Stash-Eintrag entfernt\n", stderr: "" } : null);
      const r = await stashPop(dir, B);
      assert.equal(r.ok, true, r.sentence);
      assert.match(r.sentence, /another stash had taken that number in between and was dropped instead; it was put back/i);
      assert.match(r.sentence, new RegExp(`The chosen stash ${B.slice(0, 7)} is still listed`));
      const list = await listOf(dir);
      assert.equal(list.some((s) => s.hash === B), true, "the chosen stash is still listed");
      assert.equal(list.some((s) => s.hash === D), true, "the wrongly dropped stash was put back");
      assert.equal(list.find((s) => s.hash === D).message, "D", "its message was kept");
      assert.equal(readFileSync(join(dir, "b.txt"), "utf8"), "B\n", "the chosen stash was applied");
    }
    // B. English output: our drop printed D; somebody else dropped the chosen B at the same time. D is put back
    //    at once; B is named as another stash gone with how to restore it; the chosen stash is no longer listed.
    {
      herdr.__state.execBefore = null; herdr.__state.execTransform = null;
      const dir = make("pop other drop english");
      const B = await pushStash(dir, "B", "b.txt", "B\n");
      const D = await pushStash(dir, "D", "c.txt", "D\n");
      let raced = false, lists = 0;
      herdr.__state.execBefore = (_cmd, args) => {
        if (!raced && args.includes("stash") && args.includes("drop")) {
          raced = true;
          write(dir, "a.txt", "C\n");
          git(dir, ["stash", "push", "-q", "-m", "Cext", "--", "a.txt"]);
        }
        // Somebody else drops the chosen stash after our drop, before our re-list.
        if (raced && args.includes("stash") && args.includes("list")) {
          lists++;
          if (lists === 1) git(dir, ["stash", "drop", "-q", "stash@{1}"]);
        }
      };
      const r = await stashPop(dir, B);
      assert.equal(r.ok, true, r.sentence);
      assert.match(r.sentence, /another stash had taken that number in between and was dropped instead; it was put back/i);
      assert.match(r.sentence, new RegExp(`${B.slice(0, 7)} \\(${B}\\)`), "names the chosen stash gone at the same time");
      assert.match(r.sentence, /git stash store/);
      assert.match(r.sentence, new RegExp(`The chosen stash ${B.slice(0, 7)} is no longer listed`));
      const list = await listOf(dir);
      assert.equal(list.some((s) => s.hash === D), true, "our wrongly dropped D was put back");
      assert.equal(list.some((s) => s.hash === B), false, "the chosen stash was dropped by somebody else");
    }
    // C. Same race with a translated git: two ids left the list (D and B) and git printed no id we can read;
    //    nothing is put back, both ids are named with how to store them, and the chosen stash is said to be gone.
    {
      herdr.__state.execBefore = null; herdr.__state.execTransform = null;
      const dir = make("pop other drop translated");
      const B = await pushStash(dir, "B", "b.txt", "B\n");
      const D = await pushStash(dir, "D", "c.txt", "D\n");
      let raced = false, lists = 0;
      herdr.__state.execBefore = (_cmd, args) => {
        if (!raced && args.includes("stash") && args.includes("drop")) {
          raced = true;
          write(dir, "a.txt", "C\n");
          git(dir, ["stash", "push", "-q", "-m", "Cext", "--", "a.txt"]);
        }
        if (raced && args.includes("stash") && args.includes("list")) {
          lists++;
          if (lists === 1) git(dir, ["stash", "drop", "-q", "stash@{1}"]);
        }
      };
      herdr.__state.execTransform = (cmd, args) => (cmd === "git" && args.includes("stash") && args.includes("drop") ? { stdout: "Stash-Eintrag entfernt\n", stderr: "" } : null);
      const r = await stashPop(dir, B);
      assert.equal(r.ok, true, r.sentence);
      assert.match(r.sentence, /more than one entry left the list at the same time and no dropped id could be read, so nothing was put back/i);
      assert.ok(r.sentence.includes(D), "names the other gone id");
      assert.ok(r.sentence.includes(B), "names the chosen gone id");
      assert.match(r.sentence, /git stash store <id>/);
      assert.match(r.sentence, new RegExp(`The chosen stash ${B.slice(0, 7)} is no longer listed`));
      const list = await listOf(dir);
      assert.equal(list.some((s) => s.hash === D), false, "nothing was put back without a way to tell ours");
      assert.equal(list.some((s) => s.hash === B), false);
    }
    // D. A drop git refuses (a lock file): one plain sentence, says whether the chosen stash is still listed,
    //    never contradicts itself ("dropped it failed … the stash is still there").
    {
      herdr.__state.execBefore = null; herdr.__state.execTransform = null;
      const dir = make("pop drop fails");
      const B = await pushStash(dir, "B", "b.txt", "B\n");
      const lock = join(dir, ".git", "refs", "stash.lock");
      herdr.__state.execBefore = (_cmd, args) => { if (args.includes("stash") && args.includes("drop")) writeFileSync(lock, ""); };
      const r = await stashPop(dir, B);
      assert.equal(r.ok, true, r.sentence);
      assert.match(r.sentence, new RegExp(`^Applied the stash, but dropping it did not finish\\. The chosen stash ${B.slice(0, 7)} is still listed\\.$`));
      assert.equal(/no longer there|Nothing was changed/.test(r.sentence), false, "never contradicts itself");
      assert.ok(r.detail && /stash\.lock/.test(r.detail), "git's words stay under Details");
      rmSync(lock, { force: true });
      assert.equal((await listOf(dir)).some((s) => s.hash === B), true, "the chosen stash stayed");
    }
  } finally {
    herdr.__state.execBefore = null;
    herdr.__state.execTransform = null;
  }
});

test("a time limit lock is keyed by the real repository root, not the folder spelling (symlink, subfolder, case)", async () => {
  const bare = bareRemote("root lock remote");
  const repo = newRepo("root lock");
  commit(repo, "a.txt", "a\n", "one");
  git(repo, ["remote", "add", "origin", bare]);
  git(repo, ["push", "-q", "-u", "origin", "main"]);
  commit(repo, "b.txt", "b\n", "two");
  const folder = (await probe(repo)).folder;
  const t = await runWrite(folder, { what: "fetch", timeout: 1500 }, async () => ({ ok: false, kind: "timeout", sentence: "Git took too long", detail: "x" }));
  assert.equal(t.kind, "timeout");
  assert.ok(timedOutWrite(folder));
  assert.ok(timedOutWrite(repo), "another spelling of the same root (the macOS /var and /private/var pair) finds the entry");
  const link = join(root, `${++n} link to root lock`);
  symlinkSync(folder, link, "dir");
  const sub = join(folder, "src"); mkdirSync(sub, { recursive: true });
  // A write through a symlink is blocked and runs nothing: the fresh state resolves the real root.
  herdr.__state.calls = [];
  const viaLink = await fetchRemote(link);
  assert.equal(viaLink.ok, false); assert.equal(viaLink.kind, "blocked");
  assert.equal(herdr.__state.calls.some(([, args]) => args.includes("fetch")), false, "nothing ran through the symlink");
  assert.ok(timedOutWrite(link), "the symlink spelling finds the same entry once resolved");
  // A write through a subfolder is blocked too, and finds the same entry.
  herdr.__state.calls = [];
  const viaSub = await fetchRemote(sub);
  assert.equal(viaSub.ok, false); assert.equal(viaSub.kind, "blocked");
  assert.equal(herdr.__state.calls.some(([, args]) => args.includes("fetch")), false, "nothing ran through the subfolder");
  assert.ok(timedOutWrite(sub), "a subfolder is the same repository");
  // A different spelling that is not the real root is never matched by text alone.
  const lower = folder.toLowerCase();
  if (lower !== folder && !WIN) assert.equal(timedOutWrite(lower), null, "the entry is keyed by the root git gave, not a spelling");
  // Another case spelling where the filesystem resolves it (macOS/Windows): blocked via the resolved root.
  const upper = folder.toUpperCase();
  if (upper !== folder && existsSync(upper)) {
    herdr.__state.calls = [];
    const viaUpper = await fetchRemote(upper);
    assert.equal(viaUpper.ok, false); assert.equal(viaUpper.kind, "blocked");
    assert.equal(herdr.__state.calls.some(([, args]) => args.includes("fetch")), false, "nothing ran through the case variant");
    assert.ok(timedOutWrite(upper), "the resolved root is the same entry");
    assert.ok(timedOutWrite(folder));
  }
  // Pushing through another spelling is blocked too; the plan is only a read.
  const plan = await planPush(link);
  assert.equal(plan.ok, true, plan.sentence);
  const pushed = await pushBranch({ ...plan, timeout: 1000 });
  assert.equal(pushed.ok, false); assert.equal(pushed.kind, "blocked");
  // Check again and Unlock anyway work from another spelling (a lock keeps it blocked for the check).
  const lock = join(folder, ".git", "index.lock");
  writeFileSync(lock, "");
  const held = await checkTimedOut(link);
  assert.equal(held.blocked, true);
  assert.match(held.report.sentence, /index\.lock/);
  const unlocked = await unlockTimedOut(sub);
  assert.equal(unlocked.unlocked, true);
  assert.equal(timedOutWrite(folder), null);
  rmSync(lock);
  herdr.__state.calls = [];
  const after = await fetchRemote(link);
  assert.equal(after.ok, true, after.sentence);
});

test("a timed-out repository that disappears is cleared on check", async () => {
  const repo = newRepo("vanished root");
  commit(repo, "a.txt", "a\n", "one");
  const folder = (await probe(repo)).folder;
  const t = await runWrite(repo, { what: "fetch" }, async () => ({ ok: false, kind: "timeout", sentence: "Git took too long" }));
  assert.equal(t.kind, "timeout");
  assert.ok(timedOutWrite(folder));
  rmSync(folder, { recursive: true, force: true });
  assert.ok(timedOutWrite(folder), "still remembered until checked");
  const r = await checkTimedOut(folder);
  assert.equal(r.ok, true); assert.equal(r.blocked, false); assert.equal(r.vanished, true);
  assert.equal(timedOutWrite(folder), null, "the entry of a vanished repository is gone");
});

test("lock files the git paths name are found (every ref and the known names, never objects) and never removed", async () => {
  const repo = newRepo("locks general");
  commit(repo, "a.txt", "a\n", "one");
  const folder = (await probe(repo)).folder;
  git(repo, ["branch", "other"]);
  const rels = [".git/FETCH_HEAD.lock", ".git/ORIG_HEAD.lock", ".git/logs/refs/stash.lock", ".git/refs/heads/other.lock", ".git/logs/refs/heads/other.lock"];
  for (const rel of rels) { mkdirSync(dirname(join(folder, rel)), { recursive: true }); writeFileSync(join(folder, rel), ""); }
  const inObjects = join(folder, ".git", "objects", "keeper.lock");
  mkdirSync(dirname(inObjects), { recursive: true });
  writeFileSync(inObjects, "");
  const t = await runWrite(folder, { what: "fetch" }, async () => ({ ok: false, kind: "timeout", sentence: "Git took too long" }));
  assert.equal(t.kind, "timeout");
  for (const rel of rels) {
    assert.ok(hasPath(t.sentence, join(folder, rel)), `names ${rel}`);
    assert.equal(existsSync(join(folder, rel)), true, "never removed");
  }
  assert.equal(hasPath(t.sentence, inObjects), false, "objects is not walked");
  assert.equal(timedOutWrite(folder).report.locks.length, rels.length);
  const held = await checkTimedOut(folder);
  assert.equal(held.blocked, true);
  for (const rel of rels) rmSync(join(folder, rel));
  const clear = await checkTimedOut(folder);
  assert.equal(clear.blocked, false);
});

// ------------------------------------------------------------------------------------------------ third round at 0f944c0
test("lock files that cannot be read are could not be checked: stays locked, never says no lock file is left", async () => {
  const repo = newRepo("locks unreadable");
  commit(repo, "a.txt", "a\n", "one");
  const folder = (await probe(repo)).folder;
  const lock = join(folder, ".git", "index.lock");
  writeFileSync(lock, "");
  herdr.__state.readRefuse = (p) => /index\.lock$/.test(p);
  try {
    const t = await runWrite(folder, { what: "fetch" }, async () => ({ ok: false, kind: "timeout", sentence: "Git took too long" }));
    assert.equal(t.kind, "timeout");
    assert.match(t.sentence, /Lock files could not be checked/);
    assert.equal(/No lock file is left/.test(t.sentence), false, "never claims no lock when a path could not be read");
    assert.match(t.sentence, /Unlock anyway/);
    assert.equal(t.report.locksOk, false);
    assert.equal(t.report.locks.length, 0);
    assert.equal(t.report.unchecked.some((p) => p.endsWith("index.lock")), true, "names the path that could not be read");
    const held = await checkTimedOut(folder);
    assert.equal(held.blocked, true, "Check again stays locked while the path cannot be read");
    assert.match(held.report.sentence, /could not be checked/);
    assert.equal(/No lock file is left/.test(held.report.sentence), false);
    const blocked = await fetchRemote(folder);
    assert.equal(blocked.ok, false); assert.equal(blocked.kind, "blocked", "writes stay locked");
    const unlocked = await unlockTimedOut(folder);
    assert.equal(unlocked.unlocked, true);
    assert.equal(unlocked.report.locksOk, false);
    assert.equal(timedOutWrite(folder), null, "Unlock anyway clears the lock even when locks could not be checked");
  } finally {
    herdr.__state.readRefuse = null;
    rmSync(lock, { force: true });
  }
});

test("stash pop checks the number again directly before the drop", async () => {
  const dir = newRepo("pop recheck number");
  commit(dir, [["a.txt", "base a\n"], ["b.txt", "base b\n"]], "base");
  write(dir, "b.txt", "B\n");
  const B = (await stashPush(dir, { message: "B" })).stash;
  let lists = 0, cHash = null;
  herdr.__state.execBefore = (_cmd, args) => {
    if (args.includes("stash") && args.includes("list")) {
      lists++;
      // The check directly before the drop sees a stash pushed just then on top.
      if (lists === 3) {
        write(dir, "a.txt", "C\n");
        git(dir, ["stash", "push", "-q", "-m", "Cext", "--", "a.txt"]);
        cHash = git(dir, ["rev-parse", "refs/stash"]).stdout.trim();
      }
    }
  };
  try {
    const r = await stashPop(dir, B);
    assert.equal(r.ok, true, r.sentence);
    assert.equal(r.sentence, "Popped the stash.", "the fresh number pointed at the chosen stash, not the new top");
    const list = (await stashes(dir)).stashes;
    assert.deepEqual(list.map((s) => s.hash), [cHash], "the stash pushed just before the drop stays");
    assert.equal(list.some((s) => s.hash === B), false, "the chosen stash was dropped");
  } finally {
    herdr.__state.execBefore = null;
  }
});

test("stash pop reads the dropped id by its form in a translated output (top, not top, and our own id)", async () => {
  const make = (label) => {
    const dir = newRepo(label);
    commit(dir, [["a.txt", "base a\n"], ["b.txt", "base b\n"], ["c.txt", "base c\n"]], "base");
    return dir;
  };
  const german = (cmd, args, res) => {
    if (!(args.includes("stash") && args.includes("drop"))) return null;
    const id = /([0-9a-f]{40})/.exec(`${res.stdout}\n${res.stderr}`)?.[1];
    return { stdout: id ? `refs/stash@{0} (${id}) gelöscht\n` : res.stdout, stderr: "" };
  };
  try {
    // Top stash chosen, another pushed after the last listing: the drop takes the new top; its id in the
    // translated output puts it back at once with its message, and the chosen stash is still listed.
    {
      const dir = make("pop lang top");
      write(dir, "b.txt", "B\n"); const B = (await stashPush(dir, { message: "B" })).stash;
      let cHash = null;
      herdr.__state.execBefore = (_cmd, args) => {
        if (!cHash && args.includes("stash") && args.includes("drop")) {
          write(dir, "a.txt", "C\n");
          git(dir, ["stash", "push", "-q", "-m", "Cext", "--", "a.txt"]);
          cHash = git(dir, ["rev-parse", "refs/stash"]).stdout.trim();
        }
      };
      herdr.__state.execTransform = german;
      const r = await stashPop(dir, B);
      assert.match(r.sentence, /another stash had taken that number in between and was dropped instead; it was put back/i);
      assert.match(r.sentence, new RegExp(`The chosen stash ${B.slice(0, 7)} is still listed`));
      const list = (await stashes(dir)).stashes;
      assert.equal(list.some((s) => s.hash === cHash), true, "the top stash dropped by mistake was restored");
      assert.equal(list.find((s) => s.hash === cHash).message, "Cext", "with its message");
      assert.equal(list.some((s) => s.hash === B), true, "the chosen stash is still listed");
    }
    // Not-top stash chosen: the stack moved, the drop hits another entry (D); its translated id restores D.
    {
      herdr.__state.execBefore = null;
      const dir = make("pop lang not top");
      write(dir, "b.txt", "B\n"); const B = (await stashPush(dir, { message: "B" })).stash;
      write(dir, "c.txt", "D\n"); const D = (await stashPush(dir, { message: "D" })).stash;
      let cHash = null;
      herdr.__state.execBefore = (_cmd, args) => {
        if (!cHash && args.includes("stash") && args.includes("drop")) {
          write(dir, "a.txt", "C\n");
          git(dir, ["stash", "push", "-q", "-m", "Cext", "--", "a.txt"]);
          cHash = git(dir, ["rev-parse", "refs/stash"]).stdout.trim();
        }
      };
      herdr.__state.execTransform = german;
      const r = await stashPop(dir, B);
      assert.match(r.sentence, /another stash had taken that number in between and was dropped instead; it was put back/i);
      assert.match(r.sentence, new RegExp(`The chosen stash ${B.slice(0, 7)} is still listed`));
      const list = (await stashes(dir)).stashes;
      assert.equal(list.some((s) => s.hash === D), true, "D, the stash actually dropped, was restored");
      assert.equal(list.find((s) => s.hash === D).message, "D", "with its message");
      assert.equal(list.some((s) => s.hash === cHash), true, "the newly pushed stash stays");
      assert.equal(list.some((s) => s.hash === B), true, "the chosen stash is still listed");
    }
    // Translated output naming our own stash: done.
    {
      herdr.__state.execBefore = null;
      const dir = make("pop lang own id");
      write(dir, "b.txt", "B\n"); const B = (await stashPush(dir, { message: "B" })).stash;
      herdr.__state.execTransform = german;
      const r = await stashPop(dir, B);
      assert.equal(r.sentence, "Popped the stash.");
      assert.equal((await stashes(dir)).stashes.length, 0);
    }
  } finally {
    herdr.__state.execBefore = null;
    herdr.__state.execTransform = null;
  }
});

test("stash pop with no dropped id in the output: compares the lists; if ours is still listed, says another stash may have gone and how to find it", async () => {
  const make = (label) => {
    const dir = newRepo(label);
    commit(dir, [["a.txt", "base a\n"], ["b.txt", "base b\n"], ["c.txt", "base c\n"]], "base");
    return dir;
  };
  const noId = (cmd, args) => (args.includes("stash") && args.includes("drop") ? { stdout: "Stash-Eintrag entfernt\n", stderr: "" } : null);
  try {
    // Top chosen, another pushed after the last listing, no id in the output: our drop took the new top C;
    // the chosen B is still listed. Say another stash may have gone and how to find it, never "nothing happened".
    {
      const dir = make("pop noid top");
      write(dir, "b.txt", "B\n"); const B = (await stashPush(dir, { message: "B" })).stash;
      let cHash = null;
      herdr.__state.execBefore = (_cmd, args) => {
        if (!cHash && args.includes("stash") && args.includes("drop")) {
          write(dir, "a.txt", "C\n");
          git(dir, ["stash", "push", "-q", "-m", "Cext", "--", "a.txt"]);
          cHash = git(dir, ["rev-parse", "refs/stash"]).stdout.trim();
        }
      };
      herdr.__state.execTransform = noId;
      const r = await stashPop(dir, B);
      assert.equal(r.ok, true, r.sentence);
      assert.match(r.sentence, new RegExp(`chosen stash ${B.slice(0, 7)} is still listed`));
      assert.match(r.sentence, /Another stash may have been dropped instead/);
      assert.match(r.sentence, /git fsck --unreachable --no-reflogs/);
      assert.match(r.sentence, /git stash store <id>/);
      assert.equal(/nothing was dropped|nothing happened|drop could not be confirmed/i.test(r.sentence), false, "never claims nothing happened");
      const fsck = git(dir, ["fsck", "--unreachable", "--no-reflogs"], { ok: false });
      assert.ok(`${fsck.stdout}${fsck.stderr}`.includes(cHash), "the dropped commit can be found with git fsck --unreachable --no-reflogs");
      assert.equal((await stashes(dir)).stashes.some((s) => s.hash === B), true);
    }
    // Not top, no id: D left the before list, so the listings name it and it is put back at once.
    {
      herdr.__state.execBefore = null;
      const dir = make("pop noid not top");
      write(dir, "b.txt", "B\n"); const B = (await stashPush(dir, { message: "B" })).stash;
      write(dir, "c.txt", "D\n"); const D = (await stashPush(dir, { message: "D" })).stash;
      let cHash = null;
      herdr.__state.execBefore = (_cmd, args) => {
        if (!cHash && args.includes("stash") && args.includes("drop")) {
          write(dir, "a.txt", "C\n");
          git(dir, ["stash", "push", "-q", "-m", "Cext", "--", "a.txt"]);
          cHash = git(dir, ["rev-parse", "refs/stash"]).stdout.trim();
        }
      };
      herdr.__state.execTransform = noId;
      const r = await stashPop(dir, B);
      assert.match(r.sentence, /another stash had taken that number in between and was dropped instead; it was put back/i);
      assert.match(r.sentence, new RegExp(`The chosen stash ${B.slice(0, 7)} is still listed`));
      const list = (await stashes(dir)).stashes;
      assert.equal(list.some((s) => s.hash === D), true, "D was restored from the before/after lists");
      assert.equal(list.some((s) => s.hash === cHash), true);
      assert.equal(list.some((s) => s.hash === B), true);
    }
    // No id and no race: the listings still show the chosen stash gone, so it is popped normally.
    {
      herdr.__state.execBefore = null;
      const dir = make("pop noid normal");
      write(dir, "b.txt", "B\n"); const B = (await stashPush(dir, { message: "B" })).stash;
      herdr.__state.execTransform = noId;
      const r = await stashPop(dir, B);
      assert.equal(r.sentence, "Popped the stash.");
      assert.equal((await stashes(dir)).stashes.length, 0);
    }
  } finally {
    herdr.__state.execBefore = null;
    herdr.__state.execTransform = null;
  }
});
