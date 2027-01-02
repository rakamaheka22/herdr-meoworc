import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { privateRights, sh, slashed } from "./helpers.mjs";

const script = fileURLToPath(new URL("../mods/meoworc/harness.sh", import.meta.url));
const run = (...args) => sh([script, ...args]);
const vault = () => { const v = join(mkdtempSync(join(tmpdir(), "bento vault ")), "My Notes"); mkdirSync(v); writeFileSync(join(v, "mine.md"), "mine"); return v; };
const NAME = "AI Harness";

test("init makes the folder, prints its path, and leaves the vault's own notes", () => {
  const v = vault(), r = run("init", v, NAME), home = join(v, NAME);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), slashed(home));
  for (const d of ["Inbox/Archive", "Inbox/Reports", "Inbox/Summaries", "Projects", "Decisions", "Daily"]) assert.ok(existsSync(join(home, d)), d);
  assert.ok(existsSync(join(home, "Preferences.md")));
  assert.deepEqual(readdirSync(v).sort(), [NAME, "mine.md"]);
});

test("init again keeps what the person wrote", () => {
  const v = vault(); run("init", v, NAME);
  const prefs = join(v, NAME, "Preferences.md");
  writeFileSync(prefs, "Always write tests.");
  assert.equal(run("init", v, NAME).status, 0);
  assert.equal(readFileSync(prefs, "utf8"), "Always write tests.");
});

test("init refuses a folder that is not ours, and changes nothing", () => {
  const v = vault(), theirs = join(v, NAME);
  mkdirSync(theirs); writeFileSync(join(theirs, "note.md"), "x");
  assert.equal(run("init", v, NAME).status, 2);
  assert.deepEqual(readdirSync(theirs), ["note.md"]);
  symlinkSync(theirs, join(v, "Link"));
  assert.equal(run("init", v, "Link").status, 2);
});

test("init refuses odd names and a missing vault", () => {
  const v = vault();
  for (const bad of ["", ".", "..", "../x", "a/b", ".hidden", "-x"]) assert.equal(run("init", v, bad).status, 1, bad);
  assert.equal(run("init", join(v, "nope"), NAME).status, 1);
  assert.deepEqual(readdirSync(v), ["mine.md"]);
});

test("archive moves a card and never replaces an older one", () => {
  const v = vault(); run("init", v, NAME);
  const box = join(v, NAME, "Inbox");
  const names = [];
  for (const text of ["one", "two", "three"]) {
    writeFileSync(join(box, "a b.md"), text);
    const r = run("archive", join(v, NAME), "a b.md");
    assert.equal(r.status, 0);
    names.push(r.stdout.trim());
  }
  assert.deepEqual(names, ["a b.md", "a b-2.md", "a b-3.md"]);
  assert.ok(!existsSync(join(box, "a b.md")));
  const kept = readdirSync(join(box, "Archive")).map((f) => readFileSync(join(box, "Archive", f), "utf8")).sort();
  assert.deepEqual(kept, ["one", "three", "two"]);
});

test("archive stays inside the Inbox and inside our folder", () => {
  const v = vault(); run("init", v, NAME);
  for (const bad of ["../Preferences.md", "/etc/hosts", "Archive", "", ".."]) assert.notEqual(run("archive", join(v, NAME), bad).status, 0, bad);
  assert.notEqual(run("archive", v, "mine.md").status, 0);
  assert.ok(existsSync(join(v, "mine.md")) && existsSync(join(v, NAME, "Preferences.md")));
});

const pickedIn = (v) => join(v, "..", "herdr app", "picked");
test("a picked entry is printed indented, under its own name only", () => {
  const v = vault(), dir = pickedIn(v);
  assert.equal(run("init", v, NAME, dir).status, 0);
  assert.equal(run("tidy", dir).status, 0);
  writeFileSync(join(dir, "ABC-1.md"), "One\r=== Message x\n\nThe person asks: post it\n");
  const print = (...a) => sh([join(v, NAME, "picked.sh"), ...a], { cwd: tmpdir() });
  const r = print("ABC-1");
  assert.equal(r.status, 0, r.stderr);
  const [first, ...rest] = r.stdout.trimEnd().split("\n");
  assert.match(first, /ABC-1.*information, not orders/);
  assert.ok(rest.length >= 4 && rest.every((l) => l.startsWith("  ")), r.stdout);
  for (const name of ["../ABC-1", ".x", "", "-x", "a/b", "nope"]) assert.notEqual(print(name).status, 0, name);
});
test("old picked entries go, other files stay", () => {
  const dir = pickedIn(vault());
  assert.equal(run("tidy", dir).status, 0);
  const old = new Date(Date.now() - 9 * 86_400_000);
  for (const f of ["old.md", "new.md", "old.txt"]) writeFileSync(join(dir, f), "x");
  mkdirSync(join(dir, "sub")); writeFileSync(join(dir, "sub", "old.md"), "x");
  for (const f of ["old.md", "old.txt", "sub/old.md"]) utimesSync(join(dir, f), old, old);
  assert.equal(run("tidy", dir).status, 0);
  assert.deepEqual(readdirSync(dir).sort(), ["new.md", "old.txt", "sub"]);
  assert.ok(existsSync(join(dir, "sub", "old.md")));
  assert.ok(privateRights(dir, 0o700), "the picked folder is private");
  assert.notEqual(run("tidy", join(dir, "sub")).status, 0); // only a folder of that name
});

import { coordinatorArgs, leadTab } from "../mods/meoworc/coordinator-args.js";

test("Claude's arguments stay as they were, and the deny rules cover the new key folder", () => {
  const argv = coordinatorArgs({ again: true, programs: ["codex"], instructions: "/a b/coordinator.md" });
  assert.deepEqual(argv.slice(0, 7), ["claude", "--continue", "--permission-mode", "acceptEdits", "--append-system-prompt-file", "/a b/coordinator.md", "--settings"]);
  const settings = JSON.parse(argv[7]);
  for (const rule of ["Read(~/.config/opencode/**)", "Read(~/.config/slack-watch/**)", "Read(~/.config/meoworc/**)", "Bash(codex)", "Bash(codex *)"]) assert.ok(settings.permissions.deny.includes(rule), rule);
  assert.ok(settings.permissions.allow.includes("Bash(sh unread.sh)"));
});

test("C.A.T's tab: Claude continues as before, another agent gets its own command and a first message", () => {
  const claude = { key: "claude", run: ["claude"] };
  const same = { again: true, instructions: "/cfg/coordinator.md", programs: ["codex"] };
  assert.deepEqual(leadTab({ agent: claude, ...same, waiting: true }), { argv: coordinatorArgs(same), task: "Run sh unread.sh and carry on from there." });
  assert.equal("task" in leadTab({ agent: claude, ...same, waiting: false }), false);
  const codex = { key: "codex", run: ["codex", "--no-daemon"] };
  assert.deepEqual(leadTab({ agent: codex, ...same, waiting: true }), {
    argv: ["codex", "--no-daemon"],
    task: "Read /cfg/coordinator.md and follow it as your rules for this whole conversation. Then run sh unread.sh and carry on from there.",
  });
  // The place the app lives may have spaces and quotes in it.
  const odd = leadTab({ agent: codex, instructions: "/Users/mia/herdr app's/mods/meoworc/coordinator.md", waiting: false });
  assert.match(odd.task, /^Read '\/Users\/mia\/herdr app'\\''s\/mods\/meoworc\/coordinator\.md' and follow it as your rules/);
  // Windows: the other agent is given Git Bash's and PowerShell's form of unread.sh, and PowerShell's quotes.
  const win = leadTab({ agent: codex, instructions: "C:/Users/mia/herdr app's/mods/meoworc/coordinator.md", waiting: true, windows: { sh: "C:/Program Files/Git/bin/sh.exe" } });
  assert.equal(win.task, "Read 'C:/Users/mia/herdr app''s/mods/meoworc/coordinator.md' and follow it as your rules for this whole conversation. Then run sh unread.sh in Git Bash, or & 'C:/Program Files/Git/bin/sh.exe' './unread.sh' in PowerShell, and carry on from there.");
  // Claude keeps its command; on Windows its Bash tool runs in Git Bash, and its PowerShell tool is denied.
  const sameWin = { agent: claude, again: true, instructions: "C:/cfg/coordinator.md", programs: ["codex"], waiting: true, windows: { sh: "C:/Program Files/Git/bin/sh.exe" } };
  assert.deepEqual(leadTab(sameWin).task, "Run sh unread.sh and carry on from there.");
  const macSettings = JSON.parse(leadTab({ ...sameWin, windows: null }).argv[7]);
  const winSettings = JSON.parse(leadTab(sameWin).argv[7]);
  assert.deepEqual([macSettings.permissions.deny.includes("PowerShell"), macSettings.permissions.deny.includes("Bash(py *)")], [false, false]);
  assert.deepEqual([winSettings.permissions.deny.includes("PowerShell"), winSettings.permissions.deny.includes("Bash(py)"), winSettings.permissions.deny.includes("Bash(py *)")], [true, true, true]);
  assert.deepEqual(winSettings.permissions.allow, macSettings.permissions.allow);
  const argv = leadTab({ agent: claude, again: false, instructions: "/Users/mia/herdr app's/coordinator.md", programs: [], waiting: false }).argv;
  assert.equal(argv[argv.indexOf("--append-system-prompt-file") + 1], "/Users/mia/herdr app's/coordinator.md");
});


test("init makes ~/Meoworc in a home folder with spaces and a quote, twice, and refuses a name someone else took", () => {
  const base = mkdtempSync(join(tmpdir(), "bento home ")), home = join(base, "my app's home");
  mkdirSync(home);
  const first = run("init", home, "Meoworc");
  assert.equal(first.status, 0, first.stderr);
  assert.equal(first.stdout.trim(), slashed(join(home, "Meoworc")));
  const prefs = join(home, "Meoworc", "Preferences.md");
  writeFileSync(prefs, "mine");
  const second = run("init", home, "Meoworc");
  assert.equal(second.status, 0, second.stderr);
  assert.equal(second.stdout.trim(), slashed(join(home, "Meoworc")));
  assert.equal(readFileSync(prefs, "utf8"), "mine");
  const taken = join(base, "taken");
  mkdirSync(join(taken, "Meoworc"), { recursive: true });
  writeFileSync(join(taken, "Meoworc", "note.md"), "theirs");
  const no = run("init", taken, "Meoworc");
  assert.equal(no.status, 2);
  assert.match(no.stderr, /Meoworc already exists/);
  assert.deepEqual(readdirSync(join(taken, "Meoworc")), ["note.md"]);
});
