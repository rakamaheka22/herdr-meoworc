import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../mods/modern-bento/harness.sh", import.meta.url));
const run = (...args) => spawnSync("sh", [script, ...args], { encoding: "utf8" });
const vault = () => { const v = join(mkdtempSync(join(tmpdir(), "bento vault ")), "My Notes"); mkdirSync(v); writeFileSync(join(v, "mine.md"), "mine"); return v; };
const NAME = "AI Harness";

test("init makes the folder, prints its path, and leaves the vault's own notes", () => {
  const v = vault(), r = run("init", v, NAME), home = join(v, NAME);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), home);
  for (const d of ["Inbox/Archive", "Inbox/Reports", "Projects", "Decisions", "Daily"]) assert.ok(existsSync(join(home, d)), d);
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
