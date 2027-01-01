// On Windows the first message of a tab goes through PowerShell, and through cmd.exe for an npm agent.
// So the brief is a private file and the tab gets one plain line. This test starts a stand-in agent the
// way Herdr does it, in a folder whose name has a space, &, %, ^ and a quote, and runs the commands of the brief.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { makeActions } from "../mods/meoworc/actions.js";
import { formatCard, parseCard } from "../mods/meoworc/cards-model.js";
import { briefLine, briefName, plainLine } from "../mods/meoworc/brief-model.js";
import { onPath, privateRights, sh, slashed, WIN } from "./helpers.mjs";

const scripts = fileURLToPath(new URL("../mods/meoworc/", import.meta.url));
const BENTO = "C:/Program Files/Git/bin/sh.exe"; // stand-in for the shell that was found on Windows
const SPECIAL = "work & % ^ ' q";
const BRIEF_TEXT = 'Do "web": 100% & ^ done, in two lines';

/** Herdr's powershell_line: `& 'prog' 'arg'`, single quotes doubled. */
const psQuote = (word) => `'${[...word].map((c) => ("'\u2018\u2019\u201A\u201B".includes(c) ? c + c : c)).join("")}'`;
const psLine = (cmd) => `& ${cmd.map(psQuote).join(" ")}`;
const powershell = () => onPath("pwsh") ?? join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");

/** The brief of one worker, as the app makes it: the actions' message, with the Windows forms in it. */
async function workerMessage(folder, windows) {
  const text = formatCard({ kind: "plan", title: "Add login", from: "", created: 1, body: "Why\n", workers: [{ name: "web", folder: slashed(folder), agent: "claude", task: BRIEF_TEXT }] });
  const w = { files: { "c.md": text }, tabs: [] };
  w.io = {
    folder: slashed(folder), now: () => 5000, running: () => 0, isFolder: async () => true,
    agents: async () => [{ key: "claude", name: "Claude Code", run: ["agent"], installed: true }],
    read: async (n) => w.files[n] ?? null, write: async (n, next) => { w.files[n] = next; },
    reserve: () => () => {}, newTab: async (t) => { w.tabs.push(t); return "t1"; },
    refresh: async () => {}, leave: async () => {}, nudge: () => {}, archive: async (n) => n,
    windows,
  };
  await makeActions(w.io).start({ ...parseCard("c.md", text), text });
  return w.tabs[0].task;
}

test("the brief is a private file, the tab gets one plain line, and the commands of the brief run in a folder of special signs", async () => {
  const base = mkdtempSync(join(tmpdir(), "bento first "));
  const vault = join(base, "vault & % ' q"), workerFolder = join(base, SPECIAL);
  mkdirSync(vault); mkdirSync(workerFolder);
  // Another harness folder with the special signs, made by the real harness.sh: its scripts live there.
  const harness = join(vault, "AI Harness");
  assert.equal(sh([join(scripts, "harness.sh"), "init", vault, "AI Harness"]).status, 0);
  // The picked folder holds briefs too: private before the first file, removed after 7 days as picked entries are.
  const picked = join(base, "herdr app", "picked"); // the brief's own folder is plain: the line names it as it is
  assert.equal(sh([join(scripts, "harness.sh"), "tidy", picked]).status, 0);
  assert.ok(privateRights(picked, 0o700), "the brief's folder is private");

  const message = await workerMessage(harness, WIN ? { sh: BENTO } : null);
  assert.ok(message.includes(BRIEF_TEXT), "the task text is in the brief");
  const brief = join(picked, briefName(1700000000000, "ab"));
  writeFileSync(brief, `${message}\n`);
  const line = briefLine(slashed(brief));
  assert.ok(plainLine(line), "the line is plain words");
  assert.equal(plainLine(line), true);
  assert.equal(readFileSync(brief, "utf8"), `${message}\n`); // several lines, signs and quotes all as written

  // The stand-in agent: on Windows a .cmd that npm would make, recording the arguments it gets.
  const agentDir = join(base, "agent bin"); mkdirSync(agentDir);
  const out = join(base, "heard.json");
  writeFileSync(join(agentDir, "agent.mjs"), `import { writeFileSync } from "node:fs";\nwriteFileSync(process.env.AGENT_OUT, JSON.stringify(process.argv.slice(2)));\n`);
  let program;
  if (WIN) {
    program = join(agentDir, "agent.cmd");
    writeFileSync(program, `@echo off\r\nnode "%~dp0agent.mjs" %*\r\n`);
  } else {
    program = join(agentDir, "agent.sh");
    writeFileSync(program, `#!/bin/sh\nexec node "$(dirname "$0")/agent.mjs" "$@"\n`);
    chmodSync(program, 0o755);
  }
  const env = { ...process.env, AGENT_OUT: out };
  if (WIN) {
    // Herdr starts it as powershell.exe -NoLogo -NoExit -Command "& 'agent' 'line'" in the worker's folder.
    // -NoExit is left out here so the test ends; the command line is the same.
    const r = spawnSync(powershell(), ["-NoLogo", "-Command", psLine([program, line])], { cwd: workerFolder, env, encoding: "utf8", timeout: 120_000 });
    assert.equal(r.status, 0, `${r.stderr}${r.stdout}`);
  } else {
    const r = spawnSync(program, [line], { cwd: workerFolder, env, encoding: "utf8", timeout: 60_000 });
    assert.equal(r.status, 0, r.stderr);
  }
  // The stand-in agent heard the one line exactly as written: no & or % or ^ was read as a command.
  assert.deepEqual(JSON.parse(readFileSync(out, "utf8")), [line]);
  // And it can read the brief at the path named in the line.
  const named = /Read the brief at (.+) and follow it\./.exec(line)[1];
  assert.equal(readFileSync(named, "utf8").trimEnd(), message);

  // The commands the brief gives for progress and for the report, run as written in each shell.
  const card = "2026-01-31-1405-add-login.md";
  writeFileSync(join(harness, "Inbox", card), "---\nkind: plan\ntitle: \"Add login\"\n---\n");
  writeFileSync(join(workerFolder, "report.txt"), 'web: done & "checked" 100% ^\nsecond line\n');
  if (WIN) {
    const runPowerShell = (cmd, extra = {}) => spawnSync(powershell(), ["-NoLogo", "-Command", psLine(cmd)], { cwd: workerFolder, env: { ...env, ...extra }, encoding: "utf8", timeout: 120_000 });
    const progress = runPowerShell([BENTO, `${slashed(harness)}/progress.sh`, "1", "3"], { HC_TERMINAL_ID: "t5" });
    assert.equal(progress.status, 0, `${progress.stderr}${progress.stdout}`);
    assert.match(readFileSync(join(harness, ".progress"), "utf8"), / t5 1 3\n$/);
    // The forms written in the brief are the ones that work: Git Bash's and PowerShell's quotes are each right.
    assert.ok(message.includes(`PowerShell: & ${psQuote(BENTO)} ${psQuote(`${slashed(harness)}/progress.sh`)} <steps done> <steps in all>`), message);
    const report = runPowerShell([BENTO, `${slashed(harness)}/report.sh`, "done", card, "1", "--file", "report.txt"], { HC_TERMINAL_ID: "t5" });
    assert.equal(report.status, 0, `${report.stderr}${report.stdout}`);
  } else {
    const progress = sh([join(harness, "progress.sh"), "1", "3"], { cwd: workerFolder, env: { PATH: process.env.PATH ?? "", HC_TERMINAL_ID: "t5" } });
    assert.equal(progress.status, 0, progress.stderr);
    assert.match(readFileSync(join(harness, ".progress"), "utf8"), / t5 1 3\n$/);
    const report = sh([join(harness, "report.sh"), "done", card, "1", "--file", "report.txt"], { cwd: workerFolder, env: { PATH: process.env.PATH ?? "", HC_TERMINAL_ID: "t5" } });
    assert.equal(report.status, 0, report.stderr);
  }
  const kept = readdirSync(join(harness, "Inbox", "Reports")).map((f) => readFileSync(join(harness, "Inbox", "Reports", f), "utf8"));
  assert.deepEqual(kept, ['Report from t5: web: done & "checked" 100% ^\nsecond line\n']);
  assert.equal(readFileSync(join(workerFolder, "report.txt"), "utf8"), 'web: done & "checked" 100% ^\nsecond line\n', "the report file is left as the worker wrote it");
  assert.match(readFileSync(join(harness, ".done"), "utf8"), new RegExp(` t5 ${card.replaceAll(".", "\\.")}\\n$`));
});

test("the Windows brief names the project folder for the report file, where the shell starts", async () => {
  const folder = mkdtempSync(join(tmpdir(), "bento brief words "));
  const message = await workerMessage(folder, { sh: BENTO });
  assert.match(message, /write your report in a file of its own, such as report\.txt in your project folder \(where your shell starts\), then run:/);
  assert.match(message, /write your question in a file of its own, such as report\.txt in your project folder \(where your shell starts\), then run:/);
  assert.ok(!/in this folder/.test(message), "no second folder that could be read as the notes folder");
  assert.ok(!/removed once kept/.test(message), "the file is not removed");
  assert.ok(!/except for that report/.test(message), "the report file is not in the notes folder on Windows");
});
