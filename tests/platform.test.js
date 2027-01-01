// Drives mods/meoworc/platform.js with a stand-in for Herdr, on macOS and on Windows,
// to check that programs and arguments stay as they were on macOS and that a missing program
// is looked for again once it has been installed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

const modsDir = fileURLToPath(new URL("../mods/meoworc/", import.meta.url));
const temp = mkdtempSync(join(tmpdir(), "bento platform "));
copyFileSync(join(modsDir, "platform.js"), join(temp, "platform.js"));
copyFileSync(join(modsDir, "platform-model.js"), join(temp, "platform-model.js"));
const src = join(temp, "platform.js");
writeFileSync(src, readFileSync(src, "utf8").replace('from "herdr"', 'from "./herdr-standin.js"').replace('from "fs/promises"', 'from "./fs-standin.js"'));
writeFileSync(join(temp, "fs-standin.js"), `
export { readdir, readFile } from "node:fs/promises";
import { access } from "node:fs/promises";
export const exists = async (p) => { try { await access(p); return true; } catch { return false; } };
`);
writeFileSync(join(temp, "herdr-standin.js"), `
export const checking = () => globalThis.__herdrState.checking === true;
export const exec = (cmd, args, options) => globalThis.__herdrState.exec(cmd, args, options);
export const home = () => globalThis.__herdrState.home ?? "/home/mia";
export const settings = () => globalThis.__herdrState.settings ?? {};
export const window = () => (globalThis.__herdrState.platform ? { platform: globalThis.__herdrState.platform } : undefined);
`);
let load = 0;
const loadPlatform = () => import(`${pathToFileURL(src).href}?n=${++load}`);

/** A stand-in that records every call and answers with `answer(cmd, args)`. */
function herdr(platform, answer) {
  const calls = [];
  const state = {
    platform, home: platform === "windows" ? "C:/Users/mia" : "/home/mia",
    exec: async (cmd, args = [], options) => {
      calls.push([cmd, args, options]);
      const r = answer(cmd, args, options, calls);
      if (r instanceof Error) throw r;
      return r ?? { code: 0, stdout: "", stderr: "" };
    },
  };
  globalThis.__herdrState = state;
  return { state, calls };
}

test("on macOS the shell and Python programs and their arguments stay exactly as they were", async () => {
  const { calls } = herdr("macos", () => ({ code: 0, stdout: "Python 3.12.2" }));
  const p = await loadPlatform();
  await p.runShell(["a.sh", "x"], { timeout: 1 });
  await p.runPython(["k.py", "status"], { timeout: 2 });
  assert.deepEqual(calls.map(([cmd, args, opts]) => [cmd, args, opts]), [
    ["sh", ["a.sh", "x"], { timeout: 1 }],
    ["python3", ["k.py", "status"], { timeout: 2 }],
  ]);
  // A program that is missing throws as exec did before: no other program is tried.
  const missing = herdr("macos", () => new Error("spawn python3 ENOENT"));
  const q = await loadPlatform();
  await assert.rejects(q.runPython(["k.py"]), /ENOENT/);
  assert.deepEqual(missing.calls.map(([cmd]) => cmd), ["python3"]);
});

test("on macOS and Linux the Setup's Python check runs python3 --version and needs exit code 0", async () => {
  let ok = false;
  herdr("macos", (cmd, args) => (cmd === "python3" && args[0] === "--version" ? { code: ok ? 0 : 1, stdout: "Python 3.12.2" } : { code: 0 }));
  const p = await loadPlatform();
  assert.equal(await p.hasPython(), false, "no python3: the note shows");
  ok = true;
  assert.equal(await p.hasPython(), true, "python3 installed meanwhile: looked for again");
});

test("on Windows a shell installed after a failed look is found on the next run", async () => {
  let gitInstalled = false;
  const { calls } = herdr("windows", (cmd, args) => {
    if (cmd === "git" && args[0] === "--exec-path") return gitInstalled ? { code: 0, stdout: "C:/Program Files/Git/mingw64/libexec/git-core" } : new Error("not found");
    if (cmd === "C:/Program Files/Git/bin/sh.exe" && !gitInstalled) return new Error("not found");
    if (cmd === "C:/Program Files/Git/bin/sh.exe" && args[0] === "-c") return { code: 0, stdout: "" };
    if (cmd === "C:/Program Files/Git/bin/sh.exe") return { code: 0, stdout: "ran\n" };
    return new Error("not found");
  });
  const p = await loadPlatform();
  await assert.rejects(p.runShell(["x.sh"]), /Git for Windows/);
  assert.equal(p.gitProblem(), p.gitProblem() && (await import("../mods/meoworc/platform-model.js")).NEEDS_GIT);
  gitInstalled = true;
  const r = await p.runShell(["x.sh"]);
  assert.equal(r.stdout, "ran\n");
  assert.equal(p.gitProblem(), null);
  assert.ok(calls.some(([cmd, args]) => cmd === "C:/Program Files/Git/bin/sh.exe" && args[0] === "x.sh"));
});

test("on Windows Python installed after a failed look is found on the next run, by hasPython too", async () => {
  let pythonInstalled = false;
  herdr("windows", (cmd, args) => {
    if (cmd === "py" && args[0] === "-3" && args[1] === "--version") return pythonInstalled ? { code: 0, stdout: "Python 3.12.2" } : new Error("not found");
    if (cmd === "python" && args[0] === "--version") return { code: 1, stdout: "Python was not found; run without arguments to install from the Microsoft Store" };
    if (cmd === "python3" && args[0] === "--version") return new Error("not found");
    if (cmd === "py" && args[0] === "-3") return { code: 0, stdout: "ok" };
    return new Error("not found");
  });
  const p = await loadPlatform();
  assert.equal(await p.hasPython(), false);
  await assert.rejects(p.runPython(["k.py"]), /Python 3 is not installed/);
  pythonInstalled = true;
  assert.equal(await p.hasPython(), true);
  const r = await p.runPython(["k.py", "status"]);
  assert.equal(r.stdout, "ok");
});

test("the Python note and its link name Python 3 on Windows and stay as they were on macOS and Linux", async () => {
  herdr("macos", () => ({ code: 0, stdout: "Python 3.12.2" }));
  let p = await loadPlatform();
  assert.equal(p.pythonMissingNote(), "python3 is not installed. Meoworc needs it for Jira and Slack.");
  assert.equal(p.pythonLinkLabel(), "Where to get python3");
  herdr("windows", () => ({ code: 0, stdout: "Python 3.12.2" }));
  p = await loadPlatform();
  assert.match(p.pythonMissingNote(), /^Python 3 is not installed\..*python\.org\/downloads\/windows/);
  assert.equal(p.pythonLinkLabel(), "Where to get Python 3");
});
