import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { sh, slashed } from "./helpers.mjs";

const repo = fileURLToPath(new URL("../", import.meta.url));
const MARKER = "mods/meoworc/.installed-by-meoworc";

// A Herdr folder, in a path with a space, holding someone's own things.
function herdrHome() {
  const home = join(mkdtempSync(join(tmpdir(), "bento test ")), "herdr app");
  for (const d of ["layouts/.state", "mods/files"]) mkdirSync(join(home, d), { recursive: true });
  for (const f of ["layouts/main.json", "layouts/.state/main.json", "mods/files/main.js", "keys.json", "settings.json"]) writeFileSync(join(home, f), f);
  return home;
}
// Every run gets a temporary HOME and XDG_CONFIG_HOME, so nothing ever looks at the person's own config.
const sandboxFor = () => mkdtempSync(join(tmpdir(), "bento home "));
const runEnv = (home, args = [], source = repo, sandbox = sandboxFor(), env = {}) =>
  sh([join(source, "install.sh"), ...args], {
    env: { ...process.env, HOME: sandbox, XDG_CONFIG_HOME: join(sandbox, ".config"), ...(home === undefined ? {} : { HERDR_APP_HOME: home }), ...env },
  });
const run = (home, args = [], source = repo) => runEnv(home, args, source);
const tree = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => !e.isDirectory())
  .map((e) => { const p = join(e.parentPath, e.name); return `${p.slice(dir.length + 1)}:${readFileSync(p, "base64")}`; }).sort();
const mine = (line) => /^(mods\/meoworc(-screen)?\/|layouts\/meoworc\.)/.test(line.replaceAll("\\", "/"));

test("installs the mod and layout and nothing else", () => {
  const home = herdrHome(), before = tree(home);
  const r = run(home);
  assert.equal(r.status, 0, r.stderr);
  for (const f of [MARKER, "mods/meoworc-screen/main.js", "mods/meoworc/preview.sh", "mods/meoworc/main.js", "mods/meoworc/fonts/OFL.txt", "layouts/meoworc.json", "layouts/meoworc.svg"]) {
    assert.ok(existsSync(join(home, f)), f);
  }
  assert.deepEqual(tree(home).filter((l) => !mine(l)), before);
  assert.match(r.stdout, /layout\.switch/);
});

test("running it twice succeeds and removes files dropped from the source", () => {
  const home = herdrHome();
  run(home);
  writeFileSync(join(home, "mods/meoworc/old.js"), "gone upstream");
  const r = run(home);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(!existsSync(join(home, "mods/meoworc/old.js")));
  assert.ok(existsSync(join(home, "mods/meoworc/main.js")));
});

test("refuses and changes nothing when someone else's mod has the name", () => {
  const home = herdrHome();
  mkdirSync(join(home, "mods/meoworc"));
  writeFileSync(join(home, "mods/meoworc/main.js"), "theirs");
  const before = tree(home);
  const r = run(home);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /not installed by/);
  assert.deepEqual(tree(home), before);
});

test("refuses and changes nothing when someone else's folder has the preview's name", () => {
  const home = herdrHome();
  mkdirSync(join(home, "mods/meoworc-screen"));
  writeFileSync(join(home, "mods/meoworc-screen/main.js"), "theirs");
  const before = tree(home);
  assert.equal(run(home).status, 1);
  assert.equal(run(home, ["--uninstall"]).status, 1);
  assert.deepEqual(tree(home), before);
});

test("a copy from before the preview is updated and removed", () => {
  const home = herdrHome(), before = tree(home);
  run(home);
  rmSync(join(home, "mods/meoworc-screen"), { recursive: true });
  assert.equal(run(home).status, 0);
  assert.ok(existsSync(join(home, "mods/meoworc-screen/main.js")));
  writeFileSync(join(home, "mods/meoworc-screen/frame-1.jpg"), "a picture");
  assert.equal(run(home, ["--uninstall"]).status, 0);
  assert.deepEqual(tree(home), before);
});

test("refuses and changes nothing when someone else's layout has the name", () => {
  const home = herdrHome();
  writeFileSync(join(home, "layouts/meoworc.json"), "theirs");
  const before = tree(home);
  assert.equal(run(home).status, 1);
  assert.deepEqual(tree(home), before);
});

test("refuses a mod folder that is a link, and leaves what it points to", () => {
  const home = herdrHome();
  const elsewhere = join(home, "../elsewhere");
  mkdirSync(elsewhere);
  writeFileSync(join(elsewhere, ".installed-by-meoworc"), "");
  symlinkSync(elsewhere, join(home, "mods/meoworc"));
  assert.equal(run(home).status, 1);
  assert.equal(run(home, ["--uninstall"]).status, 1);
  assert.ok(existsSync(join(elsewhere, ".installed-by-meoworc")));
});

test("uninstall removes everything it installed and leaves other files", () => {
  const home = herdrHome(), before = tree(home);
  run(home);
  writeFileSync(join(home, "layouts/.state/meoworc.json"), "{}");
  mkdirSync(join(home, "data/meoworc"), { recursive: true });
  const r = run(home, ["--uninstall"]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(tree(home), before);
  assert.ok(!existsSync(join(home, "data/meoworc")));
});

test("the coordinator's files arrive, and uninstall leaves the notes in the vault", () => {
  const home = herdrHome(), vault = join(home, "../My Vault"), mod = join(home, "mods/meoworc");
  mkdirSync(vault);
  const installed = run(home);
  assert.equal(installed.status, 0, installed.stderr);
  for (const f of ["coordinator.md", "harness.sh", "tell.sh", "report.sh", "progress.sh", "unread.sh", "pr.js", "issue.js", "kanban.js", "worker-panel.js", "icons/kanban.svg", "icons/stats.svg", "icons/git.svg", "icons/chevron-left.svg", "icons/chevron-right.svg", "icons/wide.svg", "icons/narrow.svg", "icons/wrap.svg", "icons/scroll.svg", "git.js", "git-model.js", "git-panel.js", "usage.py", "avatars.py", "copies.py", "prices.json", "stats.js", "icons/avatars/cat.jpg", ...Array.from({ length: 10 }, (_x, i) => `icons/avatars/worker-${i + 1}.jpg`)]) assert.ok(existsSync(join(mod, f)), f);
  const init = sh([join(mod, "harness.sh"), "init", vault, "AI Harness"]);
  assert.equal(init.status, 0, `harness.sh init exited ${init.status}: ${init.stderr || init.stdout}`);
  writeFileSync(join(vault, "AI Harness/Inbox/card.md"), "open");
  const choice = JSON.stringify({ layout: "main", "meoworc.harness": { folder: join(vault, "AI Harness") } });
  writeFileSync(join(home, "shared.json"), choice);
  const notes = tree(vault);
  const r = run(home, ["--uninstall"]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(tree(vault), notes);
  assert.equal(readFileSync(join(home, "shared.json"), "utf8"), choice); // Herdr's file, not edited behind its back
  assert.match(r.stdout, /notes/i); // says what stays
});

test("uninstall refuses while the layout is the one showing", () => {
  const home = herdrHome();
  run(home);
  writeFileSync(join(home, "shared.json"), '{\n  "layout": "meoworc",\n  "x": 1\n}');
  const before = tree(home);
  const r = run(home, ["--uninstall"]);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Switch to another layout/);
  assert.deepEqual(tree(home), before);
  writeFileSync(join(home, "shared.json"), '{"layout":"main","note":"meoworc"}');
  assert.equal(run(home, ["--uninstall"]).status, 0);
});

test("uninstall refuses when it did not install the mod", () => {
  const home = herdrHome();
  mkdirSync(join(home, "mods/meoworc"));
  writeFileSync(join(home, "mods/meoworc/main.js"), "theirs");
  const before = tree(home);
  assert.equal(run(home, ["--uninstall"]).status, 1);
  assert.deepEqual(tree(home), before);
});

test("an incomplete download installs nothing", () => {
  const home = herdrHome(), before = tree(home);
  const source = mkdtempSync(join(tmpdir(), "bento source "));
  cpSync(join(repo, "install.sh"), join(source, "install.sh"));
  assert.equal(run(home, [], source).status, 1);
  assert.deepEqual(tree(home), before);
});

test("fails clearly without a Herdr folder, and on an unknown option", () => {
  const missing = join(mkdtempSync(join(tmpdir(), "bento ")), "nope");
  const r = run(missing);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /No Herdr app folder/);
  assert.ok(!existsSync(missing));
  assert.equal(run(herdrHome(), ["--force"]).status, 1);
});

test("uninstall leaves the sounds chosen in Appearance in the app's folder and says where they are; chosen worker photos go with the app's data", () => {
  const home = herdrHome();
  run(home);
  mkdirSync(join(home, "sounds"), { recursive: true });
  const own = join(home, "sounds", "meoworc-needs-you-0123abcd.mp3");
  writeFileSync(own, "MP3");
  mkdirSync(join(home, "data/meoworc/avatars"), { recursive: true });
  writeFileSync(join(home, "data/meoworc/avatars/meoworc-avatar-0123456789abcdef.jpg"), "JPG");
  const r = run(home, ["--uninstall"]);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(readFileSync(own, "utf8") === "MP3", "the chosen sounds stay, since settings.json still names them");
  assert.match(r.stdout, /sounds/);
  assert.match(r.stdout, /settings\.json/);
  assert.ok(!existsSync(join(home, "data/meoworc")), "chosen worker photos go with the app's data folder");
  assert.match(r.stdout, /Worker photos chose/i);
  assert.match(r.stdout, /shipped ten stay/);
});

test("uninstall says that the saved numbers go too", () => {
  const home = herdrHome();
  run(home);
  assert.match(run(home, ["--uninstall"]).stdout, /saved Statistics numbers/);
});

/** What a copy from before the new name left. */
function before(home, showing) {
  for (const d of ["mods/modern-bento", "mods/modern-bento-screen", "data/modern-bento/usage"]) mkdirSync(join(home, d), { recursive: true });
  for (const d of ["modern-bento", "modern-bento-screen"]) writeFileSync(join(home, "mods", d, ".installed-by-modern-bento"), "");
  for (const f of ["layouts/modern-bento.json", "layouts/modern-bento.svg", "layouts/.state/modern-bento.json", "modern-bento-prices.json", "data/modern-bento/usage/kept"]) writeFileSync(join(home, f), "mine");
  writeFileSync(join(home, "shared.json"), JSON.stringify({ layout: showing }));
}
const old = (home) => tree(home).filter((l) => l.includes("modern-bento"));
test("a copy with the old name gives way, and what it kept moves along", () => {
  const home = herdrHome(); before(home, "main");
  const r = run(home);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(readFileSync(join(home, "data/meoworc/usage/kept"), "utf8"), "mine");
  assert.equal(readFileSync(join(home, "meoworc-prices.json"), "utf8"), "mine");
  assert.deepEqual(old(home), []);
});
test("the old layout stays while it is the one showing, and goes the next time", () => {
  const home = herdrHome(); before(home, "modern-bento");
  const r = run(home);
  assert.match(r.stdout, /old name[\s\S]*run this again/);
  assert.ok(existsSync(join(home, "layouts/modern-bento.json")) && existsSync(join(home, "mods/modern-bento")));
  mkdirSync(join(home, "data/modern-bento/usage"), { recursive: true }); // it still ran
  writeFileSync(join(home, "shared.json"), '{"layout":"meoworc"}');
  assert.equal(run(home).status, 0);
  assert.deepEqual(old(home), []);
  assert.ok(!existsSync(join(home, "data/modern-bento")));
  assert.equal(readFileSync(join(home, "data/meoworc/usage/kept"), "utf8"), "mine");
});
test("someone else's things with the old name stay", () => {
  const home = herdrHome();
  mkdirSync(join(home, "mods/modern-bento")); writeFileSync(join(home, "mods/modern-bento/main.js"), "theirs"); writeFileSync(join(home, "layouts/modern-bento.json"), "theirs");
  assert.equal(run(home).status, 0);
  assert.equal(old(home).length, 2);
});


const putKeys = (dir, files = ["jira.json", "slack.json"]) => {
  mkdirSync(dir, { recursive: true });
  for (const f of files) writeFileSync(join(dir, f), "{}");
};
/** A Herdr folder at the default place of this temporary HOME. */
function defaultHerdr(sandbox) {
  const home = join(sandbox, ".config", "herdr-app");
  for (const d of ["layouts/.state", "mods/files"]) mkdirSync(join(home, d), { recursive: true });
  for (const f of ["layouts/main.json", "mods/files/main.js"]) writeFileSync(join(home, f), f);
  return home;
}

test("uninstall deletes the saved keys and their drafts, and leaves other files", () => {
  const sandbox = sandboxFor(), home = defaultHerdr(sandbox), dir = join(sandbox, ".config", "meoworc");
  assert.equal(runEnv(undefined, [], repo, sandbox).status, 0);
  putKeys(dir, ["jira.json", "slack.json", "jira.draft.json", "slack.draft.json"]);
  const r = runEnv(undefined, ["--uninstall"], repo, sandbox);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(!existsSync(dir), "the keys folder is gone when it holds only ours");
  assert.match(r.stdout, /saved Jira and Slack keys/i);
  // a file of someone else keeps the folder, and stays
  const other = sandboxFor(), home2 = defaultHerdr(other), dir2 = join(other, ".config", "meoworc");
  assert.equal(runEnv(undefined, [], repo, other).status, 0);
  putKeys(dir2, ["jira.json", "slack.json", "mine.txt"]);
  const r2 = runEnv(undefined, ["--uninstall"], repo, other);
  assert.equal(r2.status, 0, r2.stderr);
  assert.deepEqual(readdirSync(dir2), ["mine.txt"]);
  assert.match(r2.stdout, /saved Jira and Slack keys/i);
});

test("uninstall with another HERDR_APP_HOME leaves the keys and says where; installing never touches them", () => {
  const home = herdrHome(), sandbox = sandboxFor(), dir = join(sandbox, ".config", "meoworc");
  putKeys(dir);
  assert.equal(runEnv(home, [], repo, sandbox).status, 0);
  assert.deepEqual(readdirSync(dir).sort(), ["jira.json", "slack.json"]); // installing left them alone
  const r = runEnv(home, ["--uninstall"], repo, sandbox);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(readdirSync(dir).sort(), ["jira.json", "slack.json"]); // another app home: the keys stay
  assert.ok(r.stdout.includes(slashed(dir)), r.stdout); // says where they are
  assert.match(r.stdout, /keys/i);
});

test("the keys folder follows XDG_CONFIG_HOME", () => {
  const sandbox = sandboxFor(), xdg = join(sandbox, "my config"), home = defaultHerdr(sandbox);
  const env = { XDG_CONFIG_HOME: xdg }, dir = join(xdg, "meoworc");
  assert.equal(runEnv(undefined, [], repo, sandbox, env).status, 0);
  putKeys(dir);
  const r = runEnv(undefined, ["--uninstall"], repo, sandbox, env);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(!existsSync(dir));
  assert.ok(existsSync(join(home, "mods/files/main.js")));
});
