// The only file that asks Herdr which system this is. Others use these or the pure rules of platform-model.js.
import { checking, exec, home, settings, window } from "herdr";
import { exists, readdir, readFile } from "fs/promises";
import { arch } from "os";
import {
  baseOf, isFileCommand, isFolderCommand, listCommand, NEEDS_GIT, NEEDS_PYTHON, obsidianListPath, openCommand,
  parentOf, pythonCandidates, pythonOk, shellCandidates, slashed, tailCommand,
} from "./platform-model.js";

/** "windows", "macos" or "linux"; when there is no window (herdr-app check), guessed from the home path. */
function system() {
  const p = window()?.platform;
  if (p) return p;
  const h = home();
  if (/^[A-Za-z]:[\\/]/.test(h)) return "windows";
  return /^\/Users\//.test(h) ? "macos" : "linux";
}

/** "windows", "macos" or "linux". */
export const platformKind = () => system();

/** The shell the scripts run in, once looked for: Git for Windows' bin/sh.exe on Windows. */
export const foundShell = () => shellPath || "sh";

/** What a Windows message needs to write the commands an agent can run: the shell that was found.
 *  Null elsewhere, so what is said on macOS stays as it was. */
export const windowsTools = () => (system() === "windows" ? { sh: foundShell() } : null);

/** Windows on ARM is not supported yet: a sentence for the Setup and the Inbox, or null. */
export const armProblem = () => {
  if (system() !== "windows") return null;
  let name = "";
  try { name = String(arch() ?? ""); } catch { /* not known */ }
  return /^(arm|aarch)/i.test(name) ? "Meoworc on Windows on ARM is not supported yet. Use a Windows PC with an Intel or AMD processor." : null;
};

/** Herdr's WSL mode on Windows is not supported yet: a sentence for the Setup, or null. */
export const wslProblem = () => (system() === "windows" && settings().wsl ? "Meoworc does not work in Herdr's WSL mode yet. Switch Herdr to Windows on this computer." : null);

/** A path as Git's sh and our checks read it on this system. */
export const slash = (path) => slashed(path, system());
export const parent = (path) => parentOf(path, system());
export const base = (path) => baseOf(path, system());
/** Obsidian's list of vaults, in the person's home. */
export const obsidianList = (homeDir) => obsidianListPath(system(), homeDir);

let shellPath; // undefined: not looked for yet; null: not found
let gitExec;
let pythonCmd;
let gitProblemText = null;
let pythonProblemText = null;

export const gitProblem = () => gitProblemText;
export const pythonProblem = () => pythonProblemText;

async function lookForShell(again = false) {
  if (system() !== "windows") { shellPath = "sh"; gitProblemText = null; return shellPath; }
  if (checking()) return shellPath ?? null;
  if (!again && shellPath !== undefined) return shellPath;
  if (again) { gitExec = undefined; shellPath = undefined; }
  if (gitExec === undefined) {
    try {
      const r = await exec("git", ["--exec-path"], { timeout: 5000 });
      gitExec = r.code === 0 ? r.stdout.trim() : null;
    } catch { gitExec = null; }
  }
  for (const candidate of shellCandidates({ platform: "windows", home: home(), gitExecPath: gitExec })) {
    try {
      const r = await exec(candidate, ["-c", "exit 0"], { timeout: 5000 });
      if (r.code === 0) { shellPath = candidate; gitProblemText = null; return shellPath; }
    } catch { /* try the next */ }
  }
  shellPath = null;
  gitProblemText = NEEDS_GIT;
  return null;
}

/** Look for Git for Windows now, so pages can say at once when it is missing. */
export async function preparePlatform() {
  await lookForShell();
}

/** Runs our shell scripts: "sh" everywhere else, Git for Windows' bin/sh.exe on Windows. */
export async function runShell(args, options = {}) {
  if (system() !== "windows") return exec("sh", args, options); // exactly as before on macOS and Linux
  const cached = await lookForShell();
  const sh = cached ?? await lookForShell(true); // not found earlier: look again, it may have been installed meanwhile
  if (!sh) throw new Error(NEEDS_GIT);
  try {
    return await exec(sh, args, options);
  } catch (e) {
    const next = await lookForShell(true); // it may have moved or been installed meanwhile
    if (next && next !== sh) return exec(next, args, options);
    if (!next) gitProblemText = NEEDS_GIT;
    throw e;
  }
}

async function lookForPython(again = false) {
  if (system() !== "windows") {
    // As before: run python3 --version and need exit code 0, so Setup says when python3 is missing.
    pythonProblemText = null;
    if (!again && pythonCmd !== undefined) return pythonCmd;
    try {
      const r = await exec("python3", ["--version"], { timeout: 5000 });
      pythonCmd = r.code === 0 ? ["python3"] : null;
    } catch { pythonCmd = null; }
    return pythonCmd;
  }
  if (checking()) return pythonCmd ?? null;
  if (!again && pythonCmd !== undefined) return pythonCmd;
  if (again) pythonCmd = undefined;
  for (const candidate of pythonCandidates("windows")) {
    try {
      const r = await exec(candidate[0], [...candidate.slice(1), "--version"], { timeout: 5000 });
      if (r.code === 0 && pythonOk(`${r.stdout}${r.stderr}`)) { pythonCmd = candidate; pythonProblemText = null; return pythonCmd; }
    } catch { /* try the next */ }
  }
  pythonCmd = null;
  pythonProblemText = NEEDS_PYTHON;
  return null;
}

/** Runs the Python helpers: "python3" everywhere else; py -3 or python on Windows, checked for 3.9 or later. */
export async function runPython(args, options = {}) {
  if (system() !== "windows") return exec("python3", args, options); // exactly as before on macOS and Linux
  const cached = await lookForPython();
  const cmd = cached ?? await lookForPython(true); // not found earlier: look again, it may have been installed meanwhile
  if (!cmd) throw new Error(NEEDS_PYTHON);
  try {
    return await exec(cmd[0], [...cmd.slice(1), ...args], options);
  } catch (e) {
    const next = await lookForPython(true);
    if (next && next.join(" ") !== cmd.join(" ")) return exec(next[0], [...next.slice(1), ...args], options);
    throw e;
  }
}

export async function hasPython() {
  if (await lookForPython()) return true;
  return (await lookForPython(true)) !== null; // not there a moment ago: looked for again
}

export async function isFolder(path) {
  const c = isFolderCommand(path, system());
  if (!c) {
    try { await readdir(path); return true; } catch { return false; }
  }
  return (await exec(c.program, c.args)).code === 0;
}

export async function isFile(path) {
  const c = isFileCommand(path, system());
  if (!c) {
    if (!(await exists(path))) return false;
    try { await readdir(path); return false; } catch { return true; }
  }
  return (await exec(c.program, c.args)).code === 0;
}

/** The names in a folder, one a line; "" when it cannot be read. */
export async function listFolder(path) {
  const c = listCommand(path, system());
  if (!c) {
    try { return (await readdir(path)).sort().join("\n"); } catch { return ""; }
  }
  const r = await exec(c.program, c.args);
  return r.code === 0 ? r.stdout : "";
}

/** The last lines of a file; "" when it cannot be read. */
export async function tailOf(path, lines) {
  const c = tailCommand(path, lines, system());
  if (!c) {
    try {
      const all = (await readFile(path, "utf8")).split("\n");
      if (all.at(-1) === "") all.pop();
      return all.length ? `${all.slice(-lines).join("\n")}\n` : "";
    } catch { return ""; }
  }
  const r = await exec(c.program, c.args, { timeout: 5000 });
  return r.code === 0 ? r.stdout : "";
}

/** Opens a page or a file in whatever the system uses; never throws. */
export async function openPath(path) {
  const c = openCommand(path, system());
  await exec(c.program, c.args).catch(() => {});
}


/** What the setup says when Python is missing: today's sentence on macOS and Linux, Python for Windows on Windows. */
export const pythonMissingNote = () => (system() === "windows"
  ? "Python 3 is not installed. Meoworc needs it for Jira and Slack. Get it from https://www.python.org/downloads/windows/."
  : "python3 is not installed. Meoworc needs it for Jira and Slack.");

/** The link beside it: today's words on macOS and Linux, Python for Windows on Windows. */
export const pythonLinkLabel = () => (system() === "windows" ? "Where to get Python 3" : "Where to get python3");
