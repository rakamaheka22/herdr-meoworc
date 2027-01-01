// The rules that differ by system, without Herdr: Node can test them for every platform.

export const NEEDS_GIT = "Meoworc needs Git for Windows. Install it from https://git-scm.com/download/win, then restart Herdr.";
export const NEEDS_PYTHON = "Python 3 is not installed. Get it from https://www.python.org/downloads/windows/.";

/** Windows paths with / so Git's sh and our own checks read them alike; elsewhere unchanged. */
export const slashed = (path, platform) => (platform === "windows" && typeof path === "string" ? path.replaceAll("\\", "/") : path);

const clean = (path, platform) => {
  let p = slashed(String(path ?? ""), platform);
  const root = platform === "windows" ? /^[A-Za-z]:\/+$/ : "/";
  if (typeof root === "string" ? p === root : root.test(p)) return p;
  p = p.replace(/\/+$/, "");
  return p;
};

/** Whether a path is a full path (not relative, not a drive without its slash, not UNC). */
export function isFull(path, platform) {
  const p = String(path ?? "");
  if (platform === "windows") return /^[A-Za-z]:[\\/]/.test(p);
  return p.startsWith("/");
}

export function baseOf(path, platform) {
  const p = clean(path, platform);
  const cut = p.lastIndexOf("/");
  if (cut < 0) return p;
  return p.slice(cut + 1);
}

export function parentOf(path, platform) {
  const p = clean(path, platform);
  const cut = p.lastIndexOf("/");
  if (cut < 0) return p;
  if (cut === 0) return "/";
  const parent = p.slice(0, cut);
  return platform === "windows" && /^[A-Za-z]:$/.test(parent) ? `${parent}/` : parent;
}

/** Windows: letter case does not matter, and a trailing slash neither. */
export function samePath(a, b, platform) {
  const one = (p) => (platform === "windows" ? clean(p, platform).toLowerCase() : clean(p, platform));
  return one(a) === one(b);
}

/** Where sh is looked for, in order. Windows: bin/sh.exe of the nearest folder above git --exec-path
 *  that has one, then the usual two install folders; never System32's or WindowsApps' shell. */
export function shellCandidates({ platform, home, gitExecPath, exists } = {}) {
  if (platform !== "windows") return ["sh"];
  const out = [];
  const add = (p) => { if (p && !out.includes(p)) out.push(p); };
  const gc = slashed(gitExecPath, "windows");
  if (gc) {
    let dir = parentOf(gc, "windows");
    for (let n = 0; n < 8 && dir; n++) {
      const candidate = `${dir.replace(/\/$/, "")}/bin/sh.exe`;
      if (!exists || exists(candidate)) add(candidate);
      const up = parentOf(dir, "windows");
      if (up === dir) break;
      dir = up;
    }
  }
  const fallbacks = ["C:/Program Files/Git/bin/sh.exe", `${slashed(home ?? "", "windows").replace(/\/$/, "")}/AppData/Local/Programs/Git/bin/sh.exe`];
  for (const p of fallbacks) if (!exists || exists(p)) add(p);
  return out.filter((p) => !/\/windows\/system32\/|\/windowsapps\//i.test(p));
}

/** Python to try, as command and fixed arguments. */
export function pythonCandidates(platform) {
  return platform === "windows" ? [["py", "-3"], ["python"], ["python3"]] : [["python3"]];
}

/** Whether `--version` says Python 3.9 or later. Python 2 and the Store's stand-in do not. */
export function pythonOk(text) {
  const m = /^Python (\d+)\.(\d+)(?:\.\d+)?/.exec(String(text ?? "").trim());
  if (!m) return false;
  const major = Number(m[1]), minor = Number(m[2]);
  return major > 3 || (major === 3 && minor >= 9);
}

/** The commands that stay exactly as they were on macOS and Linux; null where Windows uses its own way. */
export const isFolderCommand = (path, platform) => (platform === "windows" ? null : { program: "test", args: ["-d", path] });
export const isFileCommand = (path, platform) => (platform === "windows" ? null : { program: "test", args: ["-f", path] });
export const listCommand = (path, platform) => (platform === "windows" ? null : { program: "ls", args: ["-1", path] });
export const tailCommand = (path, lines, platform) => (platform === "windows" ? null : { program: "tail", args: ["-n", String(lines), path] });

/** Opening a page or a file: no shell, so no &, ^ or % in the name is read as a command. */
export function openCommand(path, platform) {
  if (platform === "macos") return { program: "open", args: [path] };
  if (platform === "windows") return { program: "explorer.exe", args: [path] };
  return { program: "xdg-open", args: [path] };
}

/** Obsidian's list of vaults. */
export function obsidianListPath(platform, home) {
  if (platform === "macos") return `${slashed(home, platform)}/Library/Application Support/obsidian/obsidian.json`;
  if (platform === "windows") return `${slashed(home, platform)}/AppData/Roaming/obsidian/obsidian.json`;
  return `${slashed(home, platform)}/.config/obsidian/obsidian.json`;
}
