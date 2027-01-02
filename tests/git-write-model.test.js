// git-write-model.js: the pure write-side model — the exact argument lists the panel may build (and nothing
// else), SSH and sign-in settings, time limits and plain sentences. No Herdr, no git, no files.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  WRITE_TIMEOUTS, conflictSentence, fetchCommand, isHash, pathInside, pullCommand, pushCommand, pushQuestion, safeName, sshArgs,
  stashPopCommand, stashPushCommand, switchLocalCommand, switchRemoteCommand, writeArgumentSamples, writeFailure, writePrefix,
  writeTimeout,
} from "../mods/meoworc/git-write-model.js";

test("safe names and hashes: a name from git is checked, never read as an option", () => {
  assert.equal(safeName("main"), "main");
  assert.equal(safeName("feat/a,b"), "feat/a,b");
  assert.equal(safeName("origin"), "origin");
  for (const bad of ["--force", "-f", "", "a b", "a\nb", "a\tb", "a\u0000b", null, undefined, 42, "x".repeat(600)]) {
    assert.equal(safeName(bad), null, `refused: ${JSON.stringify(bad)}`);
  }
  assert.equal(isHash("0123456789abcdef0123456789abcdef01234567"), "0123456789abcdef0123456789abcdef01234567");
  assert.equal(isHash("0123456789ABCDEF0123456789ABCDEF0123456789ABCDEF0123456789ABCDEF"), "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef");
  for (const bad of ["--force", "0123", "g".repeat(40), "0123456789abcdef0123456789abcdef0123456z", null]) assert.equal(isHash(bad), null);
});

test("ssh: the person's own command is kept; BatchMode is only added where it can be appended, never replacing it", () => {
  assert.deepEqual(sshArgs(null), ["-c", "core.sshCommand=ssh -o BatchMode=yes"], "default ssh gets BatchMode");
  assert.deepEqual(sshArgs("ssh -i ~/.ssh/id_ed25519"), ["-c", "core.sshCommand=ssh -i ~/.ssh/id_ed25519 -o BatchMode=yes"], "appended, not replaced");
  assert.deepEqual(sshArgs("ssh.exe -i key"), ["-c", "core.sshCommand=ssh.exe -i key -o BatchMode=yes"]);
  assert.deepEqual(sshArgs("ssh -o BatchMode=no -i key"), [], "already set: their config stays exactly as it is");
  assert.deepEqual(sshArgs("/opt/company-ssh --fast"), [], "a wrapper is left exactly as it is");
  assert.deepEqual(sshArgs("plink -i key"), [], "another ssh program is left exactly as it is");
  assert.deepEqual(sshArgs("  "), ["-c", "core.sshCommand=ssh -o BatchMode=yes"]);
});

test("write settings: helpers are kept and only asking is forbidden; no filter, hook or signing setting is touched", () => {
  const prefix = writePrefix();
  assert.equal(prefix[0], "--no-pager");
  const pairs = [];
  for (let i = 0; i < prefix.length - 1; i++) if (prefix[i] === "-c") pairs.push(prefix[i + 1]);
  assert.deepEqual(pairs, ["credential.interactive=false", "core.askPass=", "core.sshCommand=ssh -o BatchMode=yes"]);
  assert.equal(prefix.some((a) => /credential\.helper|filter\.|hooksPath|gpg|sign/i.test(a)), false, "helpers, filters, hooks and signing stay the person's own");
  assert.ok(pairs.includes("core.askPass="), "empty askPass: no window");
  const mirror = writePrefix({ sshCommand: "ssh -i key", mirrorRemote: "origin" });
  assert.ok(mirror.includes("remote.origin.mirror=false"), "a mirror remote is turned off for a push");
  assert.ok(mirror.includes("core.sshCommand=ssh -i key -o BatchMode=yes"));
});

test("the commands: exactly fetch, pull --ff-only, push with a full refspec, switch, stash push and stash pop", () => {
  assert.deepEqual(fetchCommand("origin"), ["fetch", "origin"]);
  assert.deepEqual(fetchCommand(null), ["fetch"]);
  assert.equal(fetchCommand("--force"), null);
  assert.deepEqual(pullCommand(), ["pull", "--ff-only"]);
  assert.deepEqual(
    pushCommand({ remote: "origin", local: "main", remoteBranch: "main", setUpstream: false }),
    ["push", "--no-follow-tags", "--porcelain", "origin", "refs/heads/main:refs/heads/main"],
  );
  assert.deepEqual(
    pushCommand({ remote: "origin", local: "feat/x", remoteBranch: "to/main", setUpstream: true }),
    ["push", "--no-follow-tags", "--porcelain", "--set-upstream", "origin", "refs/heads/feat/x:refs/heads/to/main"],
  );
  assert.equal(pushCommand({ remote: "--force", local: "main" }), null);
  assert.equal(pushCommand({ remote: "origin", local: "-f" }), null);
  assert.deepEqual(switchLocalCommand("feat/x"), ["switch", "--", "feat/x"]);
  assert.equal(switchLocalCommand("--force"), null);
  assert.deepEqual(
    switchRemoteCommand({ local: "feat/x", remote: "origin", remoteBranch: "feat/x" }),
    ["switch", "--track", "-c", "feat/x", "refs/remotes/origin/feat/x"],
  );
  assert.equal(switchRemoteCommand({ local: "-c", remote: "origin", remoteBranch: "feat/x" }), null);
  assert.deepEqual(stashPushCommand({ message: "", untracked: true }), ["stash", "push", "--include-untracked"]);
  assert.deepEqual(stashPushCommand({ message: "", untracked: false }), ["stash", "push"]);
  assert.deepEqual(stashPushCommand({ message: "before switch", untracked: true }), ["stash", "push", "--include-untracked", "--message=before switch"]);
  assert.deepEqual(stashPushCommand({ message: "--force --mirror\nline", untracked: true }), ["stash", "push", "--include-untracked", "--message=--force --mirror line"], "a message is one argument after --message=, never an option");
  const hash = "a".repeat(40);
  assert.deepEqual(stashPopCommand({ hash, number: 2 }), ["stash", "pop", "stash@{2}"], "the fresh number, found from the commit id");
  assert.equal(stashPopCommand({ hash: "--force", number: 0 }), null);
  assert.equal(stashPopCommand({ hash, number: -1 }), null);
  assert.equal(stashPopCommand({ hash, number: "0" }), null);
});

test("allow-list: every write argument list the panel can build is one of the six commands, with no force, drop, reset, clean, checkout, merge, rebase, amend or delete", () => {
  const ALLOWED_COMMANDS = new Set(["fetch", "pull", "push", "switch", "stash"]);
  const FORBIDDEN_FLAGS = new Set([
    "--force", "-f", "--force-with-lease", "--force-if-includes", "--mirror", "--all", "--tags", "--prune",
    "--delete", "-d", "-D", "--amend", "--no-verify", "--hard", "--soft", "--mixed", "--dry-run",
    "--set-upstream-to", "--unset-upstream", "--orphan", "--detach", "--ignore-other-worktrees",
  ]);
  const FORBIDDEN_WORDS = /^(reset|clean|checkout|merge|rebase|drop|clear|branch|tag|commit|rm|mv|restore|am|cherry-pick|revert|apply|gc|prune)$/;
  const lists = [];
  for (const sshCommand of [null, "ssh -i key", "/opt/wrap"]) {
    for (const mirrorRemote of [null, "origin"]) {
      const prefix = writePrefix({ sshCommand, mirrorRemote });
      for (const sample of writeArgumentSamples()) lists.push({ label: `${sample.label} (ssh=${sshCommand}, mirror=${mirrorRemote})`, prefix, args: sample.args });
      // A plain pair for each command too, as the panel builds them at run time.
      for (const args of [fetchCommand("origin"), pullCommand(), pushCommand({ remote: "origin", local: "main" }), switchLocalCommand("main"), stashPushCommand({ message: "x" }), stashPopCommand({ hash: "b".repeat(40), number: 0 })]) {
        lists.push({ label: "plain", prefix, args });
      }
    }
  }
  let checked = 0;
  for (const { label, prefix, args } of lists) {
    checked++;
    // Global options before the command: --no-pager and -c pairs only, with the allowed keys only.
    let i = 0;
    while (i < prefix.length && prefix[i] !== undefined) {
      if (prefix[i] === "--no-pager") { i++; continue; }
      assert.equal(prefix[i], "-c", `${label}: only -c global options`);
      const kv = prefix[i + 1];
      assert.match(kv, /^(credential\.interactive=false|core\.askPass=|core\.sshCommand=.*|remote\.[^.]+\.mirror=false)$/, `${label}: allowed write setting ${kv}`);
      i += 2;
    }
    const cmd = args[0];
    assert.ok(ALLOWED_COMMANDS.has(cmd), `${label}: command ${cmd}`);
    for (const a of args) {
      assert.equal(FORBIDDEN_FLAGS.has(a), false, `${label}: forbidden flag ${a}`);
      assert.ok(!/^--force\b/.test(a) || a.startsWith("--message="), `${label}: no force: ${a}`);
      assert.equal(FORBIDDEN_WORDS.test(a), false, `${label}: forbidden word ${a}`);
    }
    if (cmd === "push") {
      assert.ok(args.includes("--no-follow-tags"), `${label}: no tags`);
      assert.ok(args.includes("--porcelain"));
      const tail = args.filter((a) => !a.startsWith("-") && a !== "push");
      assert.equal(tail.length, 2, `${label}: remote and one full refspec, nothing else`);
      assert.match(tail[1], /^refs\/heads\/[^:]+:refs\/heads\/[^:]+$/, `${label}: full refspec`);
      assert.equal(tail.some((a) => a === "refs/heads/*" || a.includes("--mirror")), false);
    }
    if (cmd === "pull") assert.deepEqual(args, ["pull", "--ff-only"]);
    if (cmd === "switch") {
      const okLocal = args.length === 3 && args[1] === "--";
      const okRemote = args.length === 5 && args[1] === "--track" && args[2] === "-c" && args[4].startsWith("refs/remotes/");
      assert.ok(okLocal || okRemote, `${label}: switch is a local branch or a new tracking branch`);
    }
    if (cmd === "stash") {
      assert.ok(["push", "pop"].includes(args[1]), `${label}: only stash push or pop`);
      if (args[1] === "push") {
        for (const a of args.slice(2)) assert.ok(a === "--include-untracked" || a.startsWith("--message="), `${label}: stash push options only --include-untracked and --message= (never --all/ignored): ${a}`);
      } else {
        assert.match(args[2], /^stash@\{\d+\}$/, `${label}: pop by the fresh reflog number of the commit id`);
      }
    }
  }
  assert.ok(checked > 100, "many samples checked");
  assert.deepEqual(writeArgumentSamples().filter((s) => s.args == null), [], "unsafe samples build nothing");
});

test("time limits: every write has one, and the sentence says what may be left (index.lock, working tree)", () => {
  for (const what of ["fetch", "pull", "push", "switch", "stashPush", "stashPop"]) {
    assert.ok(WRITE_TIMEOUTS[what] > 0 && WRITE_TIMEOUTS[what] <= 120_000, what);
    const s = writeTimeout(what);
    assert.match(s, /took too long and was stopped/i, what);
  }
  assert.match(writeTimeout("fetch"), /untouched/i);
  assert.equal(/index\.lock/.test(writeTimeout("fetch")), false);
  assert.match(writeTimeout("push"), /remote may or may not/i);
  assert.equal(/index\.lock/.test(writeTimeout("push")), false);
  for (const what of ["pull", "switch", "stashPush", "stashPop"]) assert.match(writeTimeout(what), /index\.lock/, what);
  assert.match(writeTimeout("pull"), /run git status in the terminal/);
  assert.match(writeTimeout("stashPop"), /stash is kept/i);
  assert.match(writeTimeout("unknown"), /run git status/i);
});

test("failed writes: one plain sentence per kind, no words of force or discard", () => {
  const kind = (text, what = "switch") => writeFailure(text, { what });
  assert.equal(kind("fatal: Unable to create '/r/.git/index.lock': File exists.").kind, "locked");
  assert.match(kind("fatal: Unable to create '/r/.git/index.lock': File exists.").sentence, /index\.lock/);
  assert.equal(kind("error: You are in the middle of a merge").kind, "in-progress");
  assert.equal(kind("error: Your local changes to the following files would be overwritten by checkout:\n\ta.txt").kind, "dirty");
  assert.match(kind("error: Your local changes to the following files would be overwritten by checkout:", "switch").sentence, /Stash changes/);
  const untrackedSwitch = kind("error: The following untracked working tree files would be overwritten by checkout:", "switch");
  assert.equal(untrackedSwitch.kind, "untracked");
  assert.match(untrackedSwitch.sentence, /untracked file would be overwritten/);
  const untrackedPop = kind("error: The following untracked working tree files would be overwritten by merge:", "stashPop");
  assert.equal(untrackedPop.kind, "untracked");
  assert.match(untrackedPop.sentence, /stash was kept/);
  assert.equal(kind("CONFLICT (content): Merge conflict in a.txt", "stashPop").kind, "conflict");
  assert.match(kind("CONFLICT (content): Merge conflict in a.txt", "stashPop").sentence, /stash was kept/i);
  assert.equal(kind("fatal: No stash entries found.").sentence.startsWith("That stash"), true);
  assert.equal(kind("fatal: No stash entries found.", "stashPop").kind, "no-stash");
  assert.equal(kind("fatal: There is no tracking information for the current branch.", "pull").kind, "no-upstream");
  assert.equal(kind("! [rejected] main -> main (non-fast-forward)", "push").kind, "push-rejected");
  assert.match(kind("! [rejected] main -> main (non-fast-forward)", "push").sentence, /Nothing was pushed/);
  assert.equal(kind("fatal: 'origin/feat' is already used by worktree at '/x'").kind, "worktree");
  assert.equal(kind("error: gpg failed to sign the data").kind, "sign");
  assert.equal(kind("remote: error: hook declined").kind, "hook");
  assert.equal(kind("fatal: could not read Username for 'https://h': terminal prompts disabled").kind, "auth");
  assert.match(kind("fatal: could not read Username for 'https://h': terminal prompts disabled").sentence, /no sign-in was available/i);
  assert.equal(kind("fatal: Authentication failed for 'https://h/'").kind, "auth");
  assert.equal(kind("ssh: connect to host: Connection refused\nfatal: Could not read from remote repository.").kind, "remote");
  assert.equal(kind("fatal: invalid reference: nope").kind, "no-branch");
  assert.deepEqual(kind("some unknown git error"), { kind: "git", sentence: "Git could not do that. Its words are under Details." });
  assert.match(conflictSentence(["a.txt", "b.txt"]), /a\.txt, b\.txt/);
  assert.match(conflictSentence(["a", "b", "c", "d", "e", "f"]), /and 1 more/);
  assert.match(conflictSentence([]), /stash was kept/i);
  for (const s of [writeFailure("fatal: something", { what: "push" }).sentence, writeTimeout("push")]) {
    assert.equal(/force|drop|reset|--force/i.test(s), false, `no danger words offered: ${s}`);
  }
});

test("the push question names the remote, both branches and the commits; a new upstream and a gone remote branch say so", () => {
  const q = pushQuestion({ branch: "main", remote: "origin", remoteBranch: "main", commits: 3 });
  assert.match(q, /Push branch main to remote origin's branch main\? 3 commits will be pushed\./);
  assert.match(pushQuestion({ branch: "feat/x", remote: "up", remoteBranch: "to/main", commits: 1 }), /Push branch feat\/x to remote up's branch to\/main\? 1 commit will be pushed\./);
  const fresh = pushQuestion({ branch: "feat/x", remote: "origin", remoteBranch: "feat/x", commits: 2, setUpstream: true });
  assert.match(fresh, /no upstream yet/);
  assert.match(fresh, /create origin\/feat\/x and set it as the upstream/);
  const gone = pushQuestion({ branch: "main", remote: "origin", remoteBranch: "main", commits: 2, remoteGone: true });
  assert.match(gone, /is gone; the push will create it again/);
  assert.equal(/force|mirror|tag/i.test(q), false);
});

test("pathInside: a folder in this repository or one of its worktrees, never a look-alike neighbour", () => {
  assert.equal(pathInside("/home/mia/projects/web-shop", "/home/mia/projects/web-shop"), true);
  assert.equal(pathInside("/home/mia/projects/web-shop/src", "/home/mia/projects/web-shop"), true);
  assert.equal(pathInside("/home/mia/projects/web-shop-wt", "/home/mia/projects/web-shop"), false, "not a shared prefix");
  assert.equal(pathInside("/home/mia/projects/web-shop/", "/home/mia/projects/web-shop/"), true);
  assert.equal(pathInside("C:\\work\\repo\\src", "c:/work/repo"), true, "Windows paths compare without case or slash direction");
  assert.equal(pathInside("C:\\work\\repo2", "C:\\work\\repo"), false);
  assert.equal(pathInside("/src", "/"), true);
  assert.equal(pathInside("", "/x"), false);
  assert.equal(pathInside("/x", ""), false);
});
