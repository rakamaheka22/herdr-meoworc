// Helpers so the tests run on macOS, Linux and Windows alike.
import { existsSync, unlinkSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { delimiter, join } from "node:path";

export const WIN = process.platform === "win32";

/** Git for Windows' folder, from the usual places, or null. */
function gitRoot() {
  if (!WIN) return null;
  const bases = [process.env.ProgramFiles, process.env.ProgramW6432, "C:/Program Files", process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, "Programs")].filter(Boolean);
  for (const base of bases) {
    const root = join(base, "Git");
    if (existsSync(join(root, "bin", "sh.exe")) || existsSync(join(root, "usr", "bin", "sh.exe"))) return root;
  }
  return null;
}
export const GIT = WIN ? gitRoot() : null;

/** `sh`: Git for Windows' sh.exe (Git Bash) on Windows, the system sh elsewhere. */
export const SH = !WIN ? "sh" : GIT && existsSync(join(GIT, "bin", "sh.exe")) ? join(GIT, "bin", "sh.exe") : GIT ? join(GIT, "usr", "bin", "sh.exe") : "sh.exe";

/** A Windows path as Git's sh reads it: C:\a\b -> C:/a/b. Other strings are left alone. */
export const slashed = (value) => (!WIN || typeof value !== "string" ? value : /^[A-Za-z]:\\/.test(value) ? value.replaceAll("\\", "/") : value);

/** Runs sh. Path-like arguments and the env paths our scripts read get forward slashes on Windows. */
export function sh(args, options = {}) {
  const env = options.env && WIN ? Object.fromEntries(Object.entries(options.env).map(([k, v]) => [k, /^(HOME|XDG_CONFIG_HOME|HERDR_APP_HOME|LOG|UVX_LOG|PREVIEW_BROWSER|HC_SOCKET)$|^(MEOWORC|HERDR)_/.test(k) ? slashed(v) : v])) : options.env;
  return spawnSync(SH, WIN ? args.map(slashed) : args, { encoding: "utf8", ...options, ...(env && { env }) });
}

/** PATH with Git's own tools alone on Windows (never System32's bash), as today elsewhere. */
export const BASE_PATH = WIN ? [GIT && join(GIT, "usr", "bin"), GIT && join(GIT, "bin")].filter(Boolean).join(delimiter) : "/usr/bin:/bin";

/** Puts a folder first on PATH, with this system's separator. */
export const withPath = (folder, rest = process.env.PATH ?? "") => (rest ? `${folder}${delimiter}${rest}` : folder);

/** A name on PATH, as a full path where there is one. Windows tries PATHEXT. */
export function onPath(name) {
  const exts = WIN ? (process.env.PATHEXT ?? ".EXE;.CMD;.BAT;.COM").split(";").filter(Boolean) : [""];
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    if (!dir) continue;
    for (const ext of exts) {
      const file = join(dir, WIN && !/\.[A-Za-z0-9]+$/.test(name) ? `${name}${ext}` : name);
      if (existsSync(file)) return file;
    }
  }
  return null;
}

/** A Python 3 where the tests look: `python3` elsewhere; `py -3` or `python` on Windows.
 *  A full path when there is one, so tests that give a small PATH still find it. */
function findPython() {
  const candidates = WIN ? [["py", "-3"], ["python"], ["python3"]] : [["python3"]];
  for (const cmd of candidates) {
    const exe = onPath(cmd[0]);
    if (!exe) continue;
    const r = spawnSync(exe, [...cmd.slice(1), "--version"], { encoding: "utf8" });
    if (r.status === 0 && /^Python 3\./.test(`${r.stdout ?? ""}${r.stderr ?? ""}`.trim())) return [exe, ...cmd.slice(1)];
  }
  return WIN ? ["python"] : ["python3"];
}
export const PYTHON = findPython();
export const python = (args, options = {}) => spawnSync(PYTHON[0], [...PYTHON.slice(1), ...args], { encoding: "utf8", ...options });
export const pythonSpawn = (args, options = {}) => spawn(PYTHON[0], [...PYTHON.slice(1), ...args], options);

/** Removes a file or link; nothing when it is gone already. */
export function removeFile(path) {
  try { unlinkSync(path); } catch { /* absent */ }
}

/** Environment for a helper program with this home. Windows' Python reads USERPROFILE, not HOME. */
export const homeEnv = (home, extra = {}) => ({ PATH: process.env.PATH ?? "", HOME: home, ...(WIN ? { USERPROFILE: home } : {}), ...extra });
