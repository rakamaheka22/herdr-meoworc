import { test } from "node:test";
import assert from "node:assert/strict";
import {
  baseOf, isFileCommand, isFolderCommand, isFull, listCommand, NEEDS_GIT, obsidianListPath, openCommand, parentOf,
  pythonCandidates, pythonOk, samePath, shellCandidates, slashed, tailCommand,
} from "../mods/meoworc/platform-model.js";

test("the shell: Git for Windows' bin/sh.exe, never WSL's or the Store's", () => {
  assert.deepEqual(shellCandidates({ platform: "macos", home: "/Users/mia" }), ["sh"]);
  assert.deepEqual(shellCandidates({ platform: "linux", home: "/home/mia" }), ["sh"]);
  const fromExec = shellCandidates({ platform: "windows", home: "C:\\Users\\mia", gitExecPath: "C:\\Program Files\\Git\\mingw64\\libexec\\git-core" });
  assert.ok(fromExec.includes("C:/Program Files/Git/bin/sh.exe")); // a folder above git --exec-path
  assert.ok(fromExec.indexOf("C:/Program Files/Git/bin/sh.exe") < fromExec.indexOf("C:/Users/mia/AppData/Local/Programs/Git/bin/sh.exe"));
  // with existence known, the nearest folder above git --exec-path that has one comes first
  const real = shellCandidates({ platform: "windows", home: "C:\\Users\\mia", gitExecPath: "C:\\Program Files\\Git\\mingw64\\libexec\\git-core", exists: (p) => p === "C:/Program Files/Git/bin/sh.exe" || p === "C:/Users/mia/AppData/Local/Programs/Git/bin/sh.exe" });
  assert.deepEqual(real, ["C:/Program Files/Git/bin/sh.exe", "C:/Users/mia/AppData/Local/Programs/Git/bin/sh.exe"]);
  assert.ok(fromExec.includes("C:/Users/mia/AppData/Local/Programs/Git/bin/sh.exe"));
  // a Git installed elsewhere: its own folder comes first, not Program Files
  const other = shellCandidates({ platform: "windows", home: "C:/Users/mia", gitExecPath: "D:/Apps/Git/mingw64/libexec/git-core" });
  assert.ok(other.indexOf("D:/Apps/Git/bin/sh.exe") < other.indexOf("C:/Program Files/Git/bin/sh.exe"));
  for (const c of [...fromExec, ...other]) {
    assert.ok(!/system32|windowsapps/i.test(c), c);
    assert.ok(!/usr\/bin\/sh\.exe/.test(c), c);
  }
  // no git found: the two usual places, Program Files first
  const bare = shellCandidates({ platform: "windows", home: "C:/Users/mia" });
  assert.deepEqual(bare, ["C:/Program Files/Git/bin/sh.exe", "C:/Users/mia/AppData/Local/Programs/Git/bin/sh.exe"]);
  const local = shellCandidates({ platform: "windows", home: "C:/Users/mia", gitExecPath: "C:/Users/mia/AppData/Local/Programs/Git/mingw64/libexec/git-core" });
  assert.ok(local.indexOf("C:/Users/mia/AppData/Local/Programs/Git/bin/sh.exe") < local.indexOf("C:/Program Files/Git/bin/sh.exe"));
  assert.ok(local.includes("C:/Program Files/Git/bin/sh.exe") && local.includes("C:/Users/mia/AppData/Local/Programs/Git/bin/sh.exe"));
});

test("Python: py -3, python, python3 on Windows; python3 elsewhere; 3.9 or later only", () => {
  assert.deepEqual(pythonCandidates("macos"), [["python3"]]);
  assert.deepEqual(pythonCandidates("linux"), [["python3"]]);
  assert.deepEqual(pythonCandidates("windows"), [["py", "-3"], ["python"], ["python3"]]);
  for (const ok of ["Python 3.9.0", "Python 3.15.3", "Python 4.0.0", "Python 3.10.1\r\n"]) assert.equal(pythonOk(ok), true, ok);
  for (const bad of ["Python 3.8.18", "Python 2.7.18", "Python 3.0.0a", "Python was not found; run without arguments to install from the Microsoft Store", "", null]) assert.equal(pythonOk(bad), false, String(bad));
});

test("slashed paths on Windows only, full paths, base, parent and same path", () => {
  assert.equal(slashed("C:\\a b\\web", "windows"), "C:/a b/web");
  assert.equal(slashed("/Users/mia/web", "macos"), "/Users/mia/web");
  assert.equal(slashed("C:/already/fine", "windows"), "C:/already/fine");
  for (const [p, win, posix] of [["C:/code/web", true, false], ["C:\\code\\web", true, false], ["C:", false, false], ["C:web", false, false], ["\\\\server\\share", false, false], ["/code/web", false, true], ["code/web", false, false], ["", false, false]]) {
    assert.equal(isFull(p, "windows"), win, `win ${p}`);
    assert.equal(isFull(p, "macos"), posix, `macos ${p}`);
  }
  assert.equal(baseOf("C:/a b/web", "windows"), "web");
  assert.equal(baseOf("C:/", "windows"), "");
  assert.equal(baseOf("/v/My Notes/", "macos"), "My Notes");
  assert.equal(parentOf("C:/a b/web", "windows"), "C:/a b");
  assert.equal(parentOf("C:/web", "windows"), "C:/");
  assert.equal(parentOf("/v/My Notes", "macos"), "/v");
  assert.equal(parentOf("/", "macos"), "/");
  assert.equal(samePath("C:/A b/web", "c:\\a B\\WEB\\", "windows"), true);
  assert.equal(samePath("C:/a/web", "C:/a/other", "windows"), false);
  assert.equal(samePath("/v/A", "/v/a", "macos"), false);
});

test("commands stay exactly as they are on macOS; Windows opens with explorer, no shell", () => {
  assert.deepEqual(isFolderCommand("/v/notes", "macos"), { program: "test", args: ["-d", "/v/notes"] });
  assert.deepEqual(isFileCommand("/v/report.html", "macos"), { program: "test", args: ["-f", "/v/report.html"] });
  assert.deepEqual(listCommand("/v/notes", "macos"), { program: "ls", args: ["-1", "/v/notes"] });
  assert.deepEqual(tailCommand("/v/notes/.progress", 30, "macos"), { program: "tail", args: ["-n", "30", "/v/notes/.progress"] });
  assert.deepEqual(openCommand("/v/notes/a.md", "macos"), { program: "open", args: ["/v/notes/a.md"] });
  assert.deepEqual(openCommand("/v/notes/a.md", "linux"), { program: "xdg-open", args: ["/v/notes/a.md"] });
  // no shell: a name with &, ^ or % reaches explorer as one argument
  const odd = "C:/v/a & b ^ c % d.md";
  assert.deepEqual(openCommand(odd, "windows"), { program: "explorer.exe", args: [odd] });
  assert.equal(isFolderCommand("/v", "windows"), null);
  assert.equal(listCommand("/v", "windows"), null);
});

test("Obsidian's vault list is in Application Support or AppData/Roaming, and Git's sentence is fixed", () => {
  assert.equal(obsidianListPath("macos", "/Users/mia"), "/Users/mia/Library/Application Support/obsidian/obsidian.json");
  assert.equal(obsidianListPath("linux", "/home/mia"), "/home/mia/.config/obsidian/obsidian.json");
  assert.equal(obsidianListPath("windows", "C:\\Users\\mia"), "C:/Users/mia/AppData/Roaming/obsidian/obsidian.json");
  assert.equal(NEEDS_GIT, "Meoworc needs Git for Windows. Install it from https://git-scm.com/download/win, then restart Herdr.");
});
