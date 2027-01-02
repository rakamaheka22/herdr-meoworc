// The Git panel's view: the head card, tabs, graph with lanes, detail card and changed files, and one file's
// changes, drawn over real temporary git repositories with small stand-ins for gpui-kit, gpui-base and herdr.
// Also: the keyboard, the calm rules (nothing read while hidden or inactive, one scan at a time, watchFolder),
// the detail card's drag, the wide and wrap switches, and contrast in light and dark pages.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const modsDir = fileURLToPath(new URL("../mods/meoworc/", import.meta.url));
const temp = mkdtempSync(join(tmpdir(), "bento git view "));
mkdirSync(join(temp, "mods/meoworc"), { recursive: true });
writeFileSync(join(temp, "package.json"), JSON.stringify({ type: "module" }));
for (const f of readdirSync(modsDir)) if (f.endsWith(".js")) copyFileSync(join(modsDir, f), join(temp, "mods/meoworc", f));
// Herdr's fs/promises has `exists` (used by platform.js); give the copied mods a stand-in and point them at it.
writeFileSync(join(temp, "mods/meoworc", "fs-standin.js"), `
import { access, mkdir as realMkdir, readFile as realReadFile, readdir as realReaddir, writeFile as realWriteFile, unlink as realUnlink } from "node:fs/promises";
const norm = (p) => String(p).replaceAll("\\\\", "/");
const root = () => norm(globalThis.__herdrAppHome ?? "/app");
const homeDir = () => norm(globalThis.__herdrHome ?? "/home/mia");
const allowed = (p) => typeof p === "string" && (norm(p) === root() || norm(p).startsWith(root() + "/"));
const inHome = (p) => typeof p === "string" && (norm(p) === homeDir() || norm(p).startsWith(homeDir() + "/"));
const deny = (p) => { const e = new Error(p + " is outside every granted write root"); e.code = "EACCES"; throw e; };
const denyRead = (p) => { const e = new Error(p + " is outside the home folder"); e.code = "EACCES"; throw e; };
// Herdr's fs/promises reads only inside the person's home (writes only under the app home).
export const readFile = async (p, ...a) => { if (!inHome(p)) denyRead(p); return realReadFile(p, ...a); };
export const mkdir = (...a) => realMkdir(...a);
export const readdir = async (p, ...a) => { if (!inHome(p)) denyRead(p); return realReaddir(p, ...a); };
export const exists = async (p) => { if (!inHome(p)) return false; try { await access(p); return true; } catch { return false; } };
export const writeFile = async (p, ...rest) => { if (!allowed(p)) deny(p); return realWriteFile(p, ...rest); };
export const unlink = async (p, ...rest) => { if (!allowed(p)) deny(p); return realUnlink(p); };
`);
for (const f of readdirSync(join(temp, "mods/meoworc"))) {
  if (!f.endsWith(".js") || f === "fs-standin.js") continue;
  const file = join(temp, "mods/meoworc", f), code = readFileSync(file, "utf8");
  if (code.includes('from "fs/promises"')) writeFileSync(file, code.replaceAll('from "fs/promises"', 'from "./fs-standin.js"'));
}
const pkg = (name, src) => {
  mkdirSync(join(temp, "node_modules", name), { recursive: true });
  writeFileSync(join(temp, "node_modules", name, "package.json"), JSON.stringify({ name, type: "module", main: "index.js" }));
  writeFileSync(join(temp, "node_modules", name, "index.js"), src);
};
pkg("gpui-kit", `
export function __el(tag) {
  const node = { tag, elId: null, kids: [], text: "", attrs: {}, handlers: {}, labels: [] };
  const api = new Proxy(node, {
    get(t, p) {
      if (p === "then" || p === "catch" || p === "finally") return undefined;
      if (p in t) return t[p];
      if (p === "child") return (c) => { if (c == null) return api; if (typeof c === "string") t.text += c; else if (Array.isArray(c)) c.forEach((x) => x != null && t.kids.push(x)); else t.kids.push(c); return api; };
      if (p === "children") return (list) => { for (const c of list ?? []) { if (c == null) continue; if (typeof c === "string") t.text += c; else t.kids.push(c); } return api; };
      if (p === "when") return (cond, fn) => (cond ? (fn(api) ?? api) : api);
      if (p === "id") return (v) => { t.elId = v; return api; };
      if (p === "on_click") return (fn) => { t.handlers.click = fn; return api; };
      if (p === "on_mouse_down") return (btn, fn) => { t.handlers[btn === "right" ? "right" : "mouseDown"] = fn; return api; };
      if (p === "on_mouse_up") return (btn, fn) => { t.handlers.mouseUp = fn; return api; };
      if (p === "on_window_mouse_move") return (fn) => { t.handlers.windowMove = fn; return api; };
      if (p === "on_key_down") return (fn) => { t.handlers.keyDown = fn; return api; };
      if (p === "on_size_change") return (fn) => { t.handlers.sizeChange = fn; return api; };
      if (p === "accessibility_label") return (v) => { t.labels.push(v); t.attrs.accessibility_label = v; return api; };
      if (p === "tooltip") return (v) => { t.attrs.tooltip = v; return api; };
      if (p === "hover") return (fn) => { const st = { bg(v) { t.attrs.hoverBg = v; return st; }, text_color(v) { t.attrs.hoverFg = v; return st; }, opacity(v) { return st; }, border() { return st; }, border_color() { return st; }, shadow() { return st; } }; fn(st); return api; };
      return (...args) => { t.attrs[p] = args[0]; return api; };
    },
  });
  return api;
}
export const div = () => __el("div");
export const svg = (path) => { const el = __el("svg"); if (path) el.attrs.path = path; return el; };
export const image = (path) => { const el = __el("img"); if (path) el.attrs.path = path; return el; };
export const list = (id, count, getKey, render) => {
  const el = __el("list"); el.elId = id; el.attrs.count = count; el.attrs.keys = [];
  for (let i = 0; i < Math.min(count, 800); i++) {
    el.attrs.keys.push(getKey(i));
    const row = render(i, { notify() { throw new Error("notify inside a list renderer"); } });
    if (row != null) el.kids.push(row);
  }
  return el;
};
class Builder {
  constructor() { this.ops = []; }
  move_to(x, y) { this.ops.push(["M", x, y]); return this; }
  line_to(x, y) { this.ops.push(["L", x, y]); return this; }
  curve_to(...a) { this.ops.push(["Q", ...a]); return this; }
  cubic_bezier_to(...a) { this.ops.push(["C", ...a]); return this; }
  arc_to(...a) { this.ops.push(["A", ...a]); return this; }
  dash_array(v) { this.dash = v; return this; }
  add_polygon(points, closed) { this.poly = [points, closed]; return this; }
  close() { return this; }
  build() { return { ops: this.ops, dash: this.dash, width: this.width, fill: this.fillFlag, poly: this.poly }; }
}
export class PathBuilder {
  static stroke(width) { const b = new Builder(); b.width = width; return b; }
  static fill() { const b = new Builder(); b.fillFlag = true; return b; }
}
export class Background { }
export class View { }
`);
pkg("gpui-base", `
import { __el } from "gpui-kit";
export const h_flex = () => __el("h_flex");
export const v_flex = () => __el("v_flex");
export class InputState {
  constructor(opts = {}) { this._value = opts.value ?? ""; }
  static new(opts) { return new InputState(opts); }
  value() { return this._value; }
  set_value(v) { this._value = v; }
  set_masked() {}
  on() {}
  focus() {}
}
export class TextareaState extends InputState { static new(opts) { return new TextareaState(opts); } }
export const ScrollHandle = { new: () => ({ scroll_to_item() {}, release() { return true; } }) };
export const Scrollbar = { vertical: (id) => { const el = __el("scrollbar"); el.attrs.scrollId = id; return el; } };
export const Input = { new: (state) => { const el = __el("input"); el.inputState = state; return el; } };
export const Textarea = { new: (state) => { const el = __el("textarea"); el.inputState = state; return el; } };
export const TextView = { markdown: () => __el("textview") };
`);
pkg("herdr", `
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
let s = {};
export const __set = (next) => { s = next; };
export const __get = () => s;
export const appHome = () => "/app";
export const checking = () => s.checking === true;
export const __state = { cutDiff: 0, readRefuse: null };
export const exec = (command, args, options = {}) => {
  (s.execCalls ??= []).push([command, args, options]);
  const run = () => new Promise((resolve, reject) => {
    if (s.execThrow) { reject(new Error(s.execThrow)); return; }
    if (options.cwd && !existsSync(options.cwd)) { reject(new Error("no such folder: " + options.cwd)); return; }
    const env = { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: process.platform === "win32" ? "NUL" : "/dev/null" };
    execFile(command, args, { cwd: options.cwd, timeout: options.timeout ?? 15000, maxBuffer: 16 * 1024 * 1024, encoding: "utf8", env }, (err, stdout, stderr) => {
      if (err && (typeof err.code === "string" || err.code == null)) { reject(new Error(err.message)); return; }
      let out = stdout ?? "";
      if (__state.cutDiff && args.includes("--unified=3")) out = out.slice(0, __state.cutDiff);
      resolve({ code: err ? (err.code ?? 1) : 0, stdout: out, stderr: stderr ?? "" });
    });
  });
  const delay = s.execDelay ? Number(s.execDelay(command, args, options) || 0) : 0;
  return delay > 0 ? new Promise((resolve, reject) => setTimeout(() => run().then(resolve, reject), delay)) : run();
};
export const readTextFile = async (p) => {
  if (__state.readRefuse && __state.readRefuse(p)) throw new Error("cannot read " + p);
  try { return await readFile(p, "utf8"); } catch { return null; }
};
export const writeTextFile = async () => null;
export const focused = () => s.focused ?? null;
export const home = () => "/home/mia";
export const layout = () => {
  if (s.layout) return s.layout;
  const show = s.panelShown !== false;
  return { id: "root", children: [{ id: "pages", active: "work" }, { id: "panel", hidden: !show, children: [{ id: "panel-body", active: "git", children: [{ id: "git" }] }] }] };
};
export const openOverlay = () => null;
export const closeOverlay = () => null;
export const panes = () => s.panes ?? [];
export const run = (cmd, args) => { (s.runs ??= []).push([cmd, args]); return null; };
export const setShared = (k, v) => { (s.shared ??= {})[k] = v; return null; };
export const shared = (k) => (s.shared ? s.shared[k] ?? null : null);
export const settings = () => s.settings ?? {};
export const spaces = () => s.spaces ?? [];
export const watchFolder = (path) => {
  (s.watches ??= []).push(path);
  const p = new Promise(() => {});
  p.cancel = () => { s.cancelled = (s.cancelled ?? 0) + 1; };
  return p;
};
export const window = () => s.window ?? { platform: "macos", visible: true, active: true };
export const agents = () => s.agents ?? [];
export const machines = () => [];
export const terminals = () => [];
export const keys = () => [];
export const props = () => ({});
export const notify = () => null;
export const playSound = () => null;
export const pickFiles = () => Promise.resolve(null);
export const pickFolder = () => Promise.resolve(null);
export const knownAgents = () => Promise.resolve([]);
`);
const kit = await import(pathToFileURL(join(temp, "node_modules/gpui-kit/index.js")));
globalThis.window = { paint_path: (path, colour) => { const el = kit.__el("path"); el.attrs.path = path; el.attrs.colour = colour; return el; } };
const herdr = await import(pathToFileURL(join(temp, "node_modules/herdr/index.js")));
const __herdrState = herdr.__state;
const palette = await import(pathToFileURL(join(temp, "mods/meoworc/palette.js")));
const model = await import(pathToFileURL(join(temp, "mods/meoworc/git-model.js")));
const panelMod = await import(pathToFileURL(join(temp, "mods/meoworc/git-panel.js")));
const gitMod = await import(pathToFileURL(join(temp, "mods/meoworc/git.js")));
const { GitPanel, LINES, PAGE, LANE_COLOURS, laneColour, diffColours, ROW_NARROW, ROW_WIDE, WIDE_AT, graphRowsAt } = panelMod;
const { C, contrast, setLook } = palette;

function context() {
  const timers = [], pending = [];
  const cx = {
    spawn(fn) { const p = Promise.resolve().then(() => fn(cx)); p.catch(() => {}); pending.push(p); return p; },
    notify() { this.notifies = (this.notifies ?? 0) + 1; },
    stop_propagation() { this.stopped = (this.stopped ?? 0) + 1; },
    write_to_clipboard(v) { (this.clipboard ??= []).push(v); },
    focus_handle() { const h = { focused: false, focus() { h.focused = true; }, blur() { h.focused = false; }, is_focused: () => h.focused }; return h; },
    timer: {
      after(ms, fn) { const t = { ms, fn, once: true, done: false }; timers.push(t); return { cancel() { t.done = true; }, is_done: () => t.done }; },
      every(ms, fn) { const t = { ms, fn, once: false, done: false }; timers.push(t); return { cancel() { t.done = true; }, is_done: () => t.done }; },
    },
  };
  const tick = async (n = 4) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };
  const runTimers = (ms) => { for (const t of [...timers]) if (!t.done && t.ms <= ms) { if (t.once) { t.done = true; timers.splice(timers.indexOf(t), 1); } t.fn(cx); } };
  const settle = async () => { await tick(); for (let i = 0; i < 12 && pending.length; i++) { const now = pending.splice(0); await Promise.race([Promise.allSettled(now), new Promise((d) => setTimeout(d, 25))]); await tick(1); } };
  return { cx, timers, runTimers, settle, tick };
}
const until = async (fn, ms = 4000) => {
  const start = Date.now();
  while (Date.now() - start < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 15)); }
  return false;
};

// ---------------------------------------------------------------- real temporary repositories
const root = mkdtempSync(join(tmpdir(), "bento git view repo "));
let n = 0;
// Paths compared on Windows: mkdtemp may give the 8.3 short name and git gives the long forward-slash root.
const canon = (p) => { let q = String(p); try { q = realpathSync.native(q); } catch { try { q = realpathSync(q); } catch { /* not there */ } } return q.replaceAll("\\", "/").replace(/\/+$/, ""); };
const hasPath = (text, p) => { const t = String(text ?? "").replaceAll("\\", "/"), q = canon(p); return process.platform === "win32" ? t.toLowerCase().includes(q.toLowerCase()) : t.includes(q); };
const samePath = (a, b) => { const x = String(a ?? "").replaceAll("\\", "/").replace(/\/+$/, ""), y = String(b ?? "").replaceAll("\\", "/").replace(/\/+$/, ""); return process.platform === "win32" ? x.toLowerCase() === y.toLowerCase() : x === y; };
const env = { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_TERMINAL_PROMPT: "0", GIT_AUTHOR_DATE: "@1700000000 +0000", GIT_COMMITTER_DATE: "@1700001000 +0000" };
const git = (cwd, args, { input } = {}) => {
  const r = spawnSync("git", args, { cwd, encoding: "utf8", env, input });
  assert.equal(r.status, 0, `git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout;
};
const write = (dir, name, body) => { mkdirSync(dirname(join(dir, name)), { recursive: true }); writeFileSync(join(dir, name), body); };
const newRepo = (label, { remote = null } = {}) => {
  const dir = join(root, `${++n} ${label}`);
  mkdirSync(dir, { recursive: true });
  git(dir, ["init", "-q", "-b", "main"]);
  git(dir, ["config", "user.name", "Mia Example"]);
  git(dir, ["config", "user.email", "mia@example.com"]);
  git(dir, ["config", "commit.gpgsign", "false"]);
  git(dir, ["config", "core.autocrlf", "false"]);
  if (remote) git(dir, ["remote", "add", "origin", remote]);
  return dir;
};
const commit = (dir, files, message, { date = "@1700000000 +0000" } = {}) => {
  for (const [name, body] of files) write(dir, name, body);
  git(dir, ["add", "-A", "--"]);
  const r = spawnSync("git", ["commit", "-q", "-m", message], { cwd: dir, encoding: "utf8", env: { ...env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } });
  assert.equal(r.status, 0, r.stderr);
  return git(dir, ["rev-parse", "HEAD"]).trim();
};

const walk = (node, fn, depth = 0) => { if (!node || depth > 80) return; fn(node); for (const k of node.kids ?? []) walk(k, fn, depth + 1); };
const byId = (node, id) => { let found = null; walk(node, (n) => { if (!found && n.elId === id) found = n; }); return found; };
const byList = (node) => { let found = null; walk(node, (n) => { if (!found && n.tag === "list") found = n; }); return found; };
const texts = (node) => { const out = []; walk(node, (n) => { if (n.text) out.push(n.text); }); return out.join(" "); };
const hasClass = (node, attr) => node.attrs && attr in node.attrs;

function world({ repo, repos = null, shown = true, active = true, checking = false } = {}) {
  const dirs = repos ?? (repo ? [repo] : []);
  const panes = dirs.map((cwd, i) => ({ pane: `p${i + 1}`, tab: `t${i + 1}`, terminal: `term${i + 1}`, cwd, focused: i === 0 }));
  const state = {
    checking, panelShown: shown, window: { platform: "macos", visible: true, active },
    spaces: [{ id: "s1", name: "work", active: true, machine: null, folder: dirs[0] ?? "/nowhere",
      tabs: dirs.map((_, i) => ({ id: `t${i + 1}`, active: i === 0, named: true, name: ["Checkout", "Delivery", `Worker ${i + 1}`][i] ?? `Worker ${i + 1}`, status: null })) }],
    panes, focused: panes[0] ? { pane: "p1", terminal: "term1" } : null,
    runs: [], execCalls: [], settings: {},
  };
  herdr.__set(state);
  return { state, ctx: context() };
}

/** Makes pane i the focused one in this space (the panel follows the focused pane's worker). */
const focusPane = (state, i) => {
  state.focused = { pane: `p${i + 1}`, terminal: `term${i + 1}` };
  state.panes = state.panes.map((p, j) => ({ ...p, focused: j === i }));
  state.spaces[0].tabs = state.spaces[0].tabs.map((t, j) => ({ ...t, active: j === i }));
};

const light = () => setLook({ dark: false, colours: null });
const dark = () => setLook({ dark: true, colours: null });

test("the view reads a real repository: head card, tabs, graph with lanes and labels, detail card and files", async () => {
  light();
  const repo = newRepo("demo", { remote: "git@github.com:example/demo-project.git" });
  const one = commit(repo, [["src/app.ts", "const count = 10;\nexport { count };\n"], ["README.md", "hello\n"]], "first commit");
  git(repo, ["tag", "v1.0"]);
  const two = commit(repo, [["src/app.ts", "const count = 20;\nexport { count };\n"]], "raise the count");
  const { state, ctx } = world({ repo });
  const panel = new GitPanel(ctx.cx);
  await panel.scan(ctx.cx);
  assert.equal(panel.repo.repoName, "demo-project", "the name comes from the remote");
  assert.equal(panel.repo.branch, "main");
  assert.equal(panel.commits.length, 2);
  assert.equal(panel.commitCount, 2);
  assert.deepEqual(panel.counts, { branches: 1, stashes: 0 });
  assert.equal(panel.graph.length, 2);
  const tree = panel.render(ctx.cx);
  assert.equal(byId(tree, "git-head") !== null, true);
  assert.equal(texts(byId(tree, "git-repo-name")), "demo-project");
  assert.match(texts(byId(tree, "git-repo-folder")), /demo$/);
  assert.equal(texts(byId(tree, "git-branch")), "main");
  assert.match(texts(byId(tree, "git-fetch-at")), /Not fetched yet/, "no fetch happened yet");
  // The head card: name with the branch badge beside it; folder and fetch below; then Fetch, Pull and Push.
  const head = byId(tree, "git-head");
  assert.equal(head.kids.length, 3, "name line, folder line, and the write buttons");
  assert.equal(head.kids[0].kids[0].elId, "git-repo-name");
  assert.equal(head.kids[0].kids[1].elId, "git-branch", "the branch badge stands beside the name");
  assert.ok(byId(head.kids[1], "git-repo-folder"));
  assert.ok(byId(head.kids[1], "git-fetch-at"));
  assert.equal(texts(byId(head.kids[1], "git-worker")), "Checkout's folder", "the head names the worker");
  assert.ok(byId(head.kids[2], "git-fetch") && byId(head.kids[2], "git-pull") && byId(head.kids[2], "git-push"), "Fetch, Pull and Push sit in one row");
  assert.equal(byId(tree, "git-panel").attrs.bg, undefined, "the panel has no background of its own: cards sit on the canvas");
  assert.equal(head.attrs.bg, C.surface);
  assert.equal(byId(tree, "git-graph-card").attrs.bg, C.surface, "graph rows sit in their own white card");
  assert.equal(texts(byId(tree, "git-tab-graph")), "Graph 2");
  assert.equal(texts(byId(tree, "git-tab-branches")), "Branches 1");
  assert.equal(texts(byId(tree, "git-tab-stashes")), "Stashes 0");
  assert.equal(byId(tree, "git-tab-branches").attrs.accessibility_label, "Branches, 1", "Branches can now be opened");
  assert.equal(typeof byId(tree, "git-tab-branches").handlers.click, "function");
  // Graph rows: uncommitted first (clean here), then both commits, with labels, avatars and painted lanes.
  const un = byId(tree, "git-uncommitted");
  assert.match(texts(un), /No uncommitted changes/);
  assert.ok(byId(tree, "git-open-changes-row") === null, "no Changes button on a clean row");
  const row0 = byId(tree, "git-row-0"), row1 = byId(tree, "git-row-1");
  assert.equal(texts(byId(row0, "git-title-0")), "raise the count");
  assert.equal(texts(byId(row1, "git-title-1")), "first commit");
  assert.match(texts(byId(row0, "git-labels-0")), /main/, "the branch label is on HEAD");
  assert.match(texts(byId(row1, "git-labels-1")), /v1\.0/, "the tag label is on the tagged commit");
  assert.ok(byId(row0, "git-head-ring"), "a ring marks HEAD");
  assert.ok(byId(row1, "git-head-ring") === null);
  // Compact, equal-height one-line rows at 368 px: labels and title are side by side, not stacked.
  assert.deepEqual([un.attrs.h, row0.attrs.h, row1.attrs.h], [ROW_NARROW, ROW_NARROW, ROW_NARROW]);
  assert.ok(row0.kids.some((k) => k.elId === "git-labels-0") && row0.kids.some((k) => k.elId === "git-title-0"), "labels stand beside the title on the one line");
  assert.equal(row0.kids.some((k) => k.tag === "v_flex"), false, "no second line at 368 px");
  assert.ok(row0.kids.some((k) => k.attrs?.tooltip === "Mia Example"), "the author's initials carry the name in the tooltip");
  assert.ok(row0.kids.some((k) => k.text === "ME"), "the initials stand at the right of the line");
  assert.match(texts(row0), /days ago|h ago|min ago|now/);
  assert.ok(row0.labels.some((s) => s.includes("raise the count") && s.includes("Mia Example")), "the row has a screen-reader label");
  let paths = 0, strokes = [], dash = [];
  walk(row0, (x) => { if (x.tag === "path") { paths++; strokes.push([x.attrs.path?.width, x.attrs.colour]); if (x.attrs.path?.dash) dash.push(x.attrs.path); } });
  assert.ok(paths >= 1, "the lanes are painted with paths");
  assert.equal(strokes.some(([w]) => w === 2), true);
  // Nothing is drawn above the uncommitted row's ring; the dashed line starts at its ring and reaches HEAD.
  let unDash = null;
  walk(un, (x) => { if (x.tag === "path" && x.attrs.path?.dash) unDash = x.attrs.path; });
  assert.ok(unDash, "the uncommitted row carries the dashed line");
  assert.equal(unDash.ops[0][0], "M");
  assert.equal(unDash.ops[0][2], ROW_NARROW / 2, "starts at the ring, not above it");
  assert.equal(unDash.ops[1][2], ROW_NARROW, "runs to the bottom of its row");
  assert.equal(dash.length, 1, "the HEAD row takes the dashed line in from its top");
  assert.deepEqual([dash[0].ops[0][2], dash[0].ops[1][2]], [0, ROW_NARROW / 2]);
  // Nine commits fit at a 1024 px window with the detail card open.
  assert.ok(graphRowsAt(1024) >= 10, `rows at 1024 px: ${graphRowsAt(1024)}`);
  // Keyboard: down picks the first row here (the clean uncommitted row is skipped), Enter opens the commit.
  const rootEl = panel.render(ctx.cx);
  rootEl.handlers.keyDown({ key: "down" }, ctx.cx);
  assert.equal(panel.cursor, 1);
  rootEl.handlers.keyDown({ key: "enter" }, ctx.cx);
  assert.ok(await until(() => panel.selected?.hash === two && !panel.filesLoading));
  const d = panel.render(ctx.cx);
  assert.equal(byId(d, "git-row-0").attrs.bg, C.linkWash, "the chosen row is distinct from the hover row");
  assert.equal(byId(d, "git-row-1").attrs.hoverBg, C.soft, "the row under the mouse is soft grey");
  assert.equal(byId(d, "git-row-0").attrs.hoverBg, C.linkWash, "hovering the chosen row keeps it chosen");
  // A wide panel gives rows a quiet second line with the author and age.
  panel.width = 760;
  const wideTree = panel.render(ctx.cx);
  const wrow = byId(wideTree, "git-row-0");
  assert.equal(wrow.attrs.h, ROW_WIDE);
  const lines = wrow.kids.find((k) => k.tag === "v_flex");
  assert.ok(lines, "wide rows have a content column");
  assert.equal(lines.kids.length, 2, "title line and quiet second line");
  assert.match(texts(lines.kids[0]), /main/);
  assert.match(texts(lines.kids[1]), /Mia Example/);
  assert.ok(byId(wideTree, "git-row-0").kids.every((k) => k.attrs?.h !== ROW_NARROW));
  panel.width = null;
  assert.equal(texts(byId(d, "git-detail-subject")), "raise the count");
  assert.equal(texts(byId(d, "git-detail-id")), two.slice(0, 7));
  assert.equal(texts(byId(d, "git-detail-author")), "Mia Example");
  assert.match(texts(byId(d, "git-detail-age")), /days ago|h ago|min ago|now/);
  assert.match(texts(byId(d, "git-detail-quiet")), /mia@example\.com/);
  assert.match(texts(byId(d, "git-detail-quiet")), new RegExp(`Parents ${one.slice(0, 7)}`));
  assert.ok(byId(d, "git-detail-quiet").attrs.tooltip.includes(one), "the quiet line's tooltip has the full parent id");
  assert.equal(byId(d, "git-detail-meta"), null, "no separate meta line: the files stand higher");
  assert.equal(byId(d, "git-detail-parents"), null);
  assert.ok(byId(d, "git-copy-id").kids[0].attrs.path.endsWith("/copy.svg"), "a copy icon");
  assert.equal(texts(byId(d, "git-files-total")), "1 file +1 −1");
  const fileRow = byId(d, "git-file-0");
  assert.equal(fileRow.attrs.bg, undefined, "the first file is not marked before a choice or keyboard move");
  // A keyboard move in the list marks the row; Enter would open it.
  const keyTree = panel.render(ctx.cx);
  keyTree.handlers.keyDown({ key: "down" }, ctx.cx);
  assert.equal(panel.fileCursor, 0);
  const marked = panel.render(ctx.cx);
  assert.equal(byId(marked, "git-file-0").attrs.bg, C.soft, "the keyboard cursor marks the file row");
  assert.match(texts(fileRow), /app\.ts/);
  assert.match(texts(fileRow), /src/);
  assert.match(texts(fileRow), /\+1/);
  assert.match(texts(fileRow), /−1/);
  assert.ok(fileRow.attrs.tooltip === undefined && fileRow.labels.some((s) => s.includes("Modified")), "the kind in words reaches the screen reader");
  assert.equal(fileRow.kids[0].attrs.tooltip, "Modified", "the letter carries its word as a tooltip");
  // Copy the id.
  byId(d, "git-copy-id").handlers.click({}, ctx.cx);
  assert.deepEqual(ctx.cx.clipboard, [two]);
  assert.ok(byId(panel.render(ctx.cx), "git-copy-id").kids[0].attrs.path.endsWith("/check.svg"), "the copy icon shows it was copied");
  // Choose the file: its changes show with hunk header, line numbers, signs and word marks.
  fileRow.handlers.click({}, ctx.cx);
  assert.ok(await until(() => panel.file && panel.fileState && !panel.fileState.loading));
  const ch = panel.render(ctx.cx);
  assert.equal(byId(ch, "git-head"), null, "the full head card steps aside for the code");
  const comp = byId(ch, "git-head-compact");
  assert.match(texts(comp), /demo-project/);
  assert.match(texts(comp), /·/);
  assert.match(texts(comp), /main/);
  assert.ok(comp.kids.length === 3, "one line: repository, dot, branch");
  assert.equal(byId(ch, "git-tabs"), null, "no tabs in the file view");
  assert.equal(byId(ch, "git-changes").attrs.bg, C.surface);
  assert.equal(texts(byId(ch, "git-file-title")), "app.ts");
  assert.equal(texts(byId(ch, "git-file-count")), "1 / 1");
  assert.match(byId(ch, "git-head-compact").attrs.tooltip, /Checkout's folder/);
  const iconPath = (id) => byId(ch, id).kids[0].attrs.path;
  assert.ok(iconPath("git-back").endsWith("/back.svg"));
  assert.ok(iconPath("git-prev-file").endsWith("/chevron-left.svg"), "previous is a chevron, not the back arrow");
  assert.ok(iconPath("git-next-file").endsWith("/chevron-right.svg"), "next is a chevron");
  assert.equal(byId(ch, "git-wide-panel").attrs.tooltip, "Widen the panel for the diff");
  assert.ok(byId(ch, "git-wide-panel").kids[0].attrs.path.endsWith("/wide.svg"));
  assert.equal(byId(ch, "git-wrap").attrs.tooltip, "Wrap lines: on. Press to scroll long lines sideways");
  assert.ok(byId(ch, "git-wrap").kids[0].attrs.path.endsWith("/wrap.svg"), "a wrap-text icon, not arrows");
  assert.equal(byId(ch, "git-wrap").attrs.bg, C.charcoal, "a visible on state while wrapping");
  assert.equal(byId(ch, "git-wide-panel").attrs.bg, C.soft, "the widen button is not confused with it");
  const toolIds = byId(ch, "git-file-tools").kids.map((k) => k.elId);
  for (const id of ["git-file-kind", "git-diff-add", "git-diff-remove", "git-wide-panel", "git-wrap"]) assert.ok(toolIds.includes(id), `tools in one line: ${id}`);
  assert.match(texts(byId(ch, "git-diff-add")), /\+1/);
  assert.match(texts(byId(ch, "git-diff-remove")), /−1/);
  const diffList = byList(ch);
  assert.ok(diffList && diffList.attrs.count === 4, "hunk header, context and the changed pair");
  const rowTexts = texts(diffList);
  assert.match(rowTexts, /@@ -1,2 \+1,2 @@/);
  assert.match(rowTexts, /const/);
  assert.match(rowTexts, /20/);
  let plusRow = null, minusRow = null, mark = null;
  walk(diffList, (x) => {
    if (x.attrs?.bg === diffColours().addGround) plusRow = x;
    if (x.attrs?.bg === diffColours().delGround) minusRow = x;
    if (x.attrs?.bg === diffColours().wordAddGround || x.attrs?.bg === diffColours().wordDelGround) mark = mark ?? [];
    if (x.attrs?.bg === diffColours().wordAddGround) mark.push(x);
  });
  assert.ok(plusRow && minusRow, "added and removed lines have their green and red grounds");
  assert.match(texts(plusRow), /^\+ /, "the plus sign is drawn, not colour alone");
  assert.match(texts(minusRow), /^− /, "the minus sign is drawn, not colour alone");
  assert.ok(mark && mark.length >= 1, "changed words are marked stronger");
  assert.equal(mark[0].attrs.font_weight, 700);
  assert.equal(mark[0].text, "20");
  // Back, then next/previous file by the buttons and the keyboard.
  byId(ch, "git-back").handlers.click({}, ctx.cx);
  assert.equal(panel.file, null);
  assert.match(texts(panel.render(ctx.cx)), /raise the count/);
  const root2 = panel.render(ctx.cx);
  root2.handlers.keyDown({ key: "right" }, ctx.cx);
  assert.equal(panel.file, null, "right on the file list does nothing");
  byId(root2, "git-file-0").handlers.click({}, ctx.cx);
  assert.ok(await until(() => panel.file && panel.fileState && !panel.fileState.loading));
  const root3 = panel.render(ctx.cx);
  root3.handlers.keyDown({ key: "escape" }, ctx.cx);
  assert.equal(panel.file, null, "Escape goes back to the files");
  assert.ok(panel.selected, "the commit stays selected");
  root3.handlers.keyDown({ key: "escape" }, ctx.cx);
  assert.equal(panel.selected, null, "Escape again clears the selection");
  assert.ok(state.execCalls.length > 0);
});

test("the uncommitted row: staged and not staged groups, untracked files, the Changes button and their diffs", async () => {
  light();
  const repo = newRepo("wip");
  commit(repo, [["tracked.txt", "one\ntwo\n"], ["other.txt", "a\nb\n"]], "base");
  write(repo, "tracked.txt", "one\nTWO\n");
  git(repo, ["add", "--", "tracked.txt"]);
  write(repo, "other.txt", "a\nB\nb\n");
  write(repo, "new file ü.txt", "fresh\n");
  const { state, ctx } = world({ repo });
  const panel = new GitPanel(ctx.cx);
  await panel.scan(ctx.cx);
  assert.equal(panel.uncommittedCount, 3);
  const tree = panel.render(ctx.cx);
  const un = byId(tree, "git-uncommitted");
  assert.match(texts(un), /Uncommitted changes · 3/);
  const changesBtn = byId(tree, "git-open-changes-row");
  assert.ok(changesBtn, "the uncommitted row has a button to the Changes panel");
  changesBtn.handlers.click({}, ctx.cx);
  assert.deepEqual(state.runs.slice(-2), [["layout.select", { stack: "panel-body", child: "changes" }], ["layout.show", { id: "panel" }]]);
  un.handlers.click({}, ctx.cx);
  assert.ok(await until(() => panel.selected?.kind === "uncommitted" && !panel.filesLoading));
  const d = panel.render(ctx.cx);
  assert.match(texts(byId(d, "git-uncommitted-counts")), /Staged: 1 file · Not staged: 2 files/);
  assert.match(texts(byId(d, "git-staged-head")), /Staged · 1/);
  assert.match(texts(byId(d, "git-unstaged-head")), /Not staged · 2/);
  const staged = byId(d, "git-file-0");
  assert.equal(staged.attrs.bg, undefined, "no file looks chosen before a choice or keyboard move");
  assert.match(texts(staged), /tracked\.txt/);
  assert.match(staged.labels[0], /staged/i);
  const untracked = byId(d, "git-file-2");
  assert.match(untracked.labels[0], /new file ü\.txt, Added, 1 added, 0 removed, untracked/);
  byId(d, "git-open-changes").handlers.click({}, ctx.cx);
  assert.equal(state.runs.at(-1)[0], "layout.show");
  // A staged file's diff.
  staged.handlers.click({}, ctx.cx);
  assert.ok(await until(() => panel.file && panel.fileState && !panel.fileState.loading));
  let ch = panel.render(ctx.cx);
  assert.match(texts(byId(ch, "git-file-tools")), /Staged/);
  assert.equal(texts(byId(ch, "git-file-count")), "1 / 3");
  assert.match(texts(byList(ch)), /TWO/);
  // Next file (the unstaged one) with the arrow key, then the untracked one.
  ch.handlers.keyDown({ key: "right" }, ctx.cx);
  assert.ok(await until(() => panel.fileIndex === 1 && panel.fileState && !panel.fileState.loading));
  ch = panel.render(ctx.cx);
  assert.equal(texts(byId(ch, "git-file-title")), "other.txt");
  assert.equal(texts(byId(ch, "git-file-count")), "2 / 3");
  ch.handlers.keyDown({ key: "right" }, ctx.cx);
  assert.ok(await until(() => panel.fileIndex === 2 && panel.fileState && !panel.fileState.loading));
  ch = panel.render(ctx.cx);
  assert.equal(texts(byId(ch, "git-file-title")), "new file ü.txt");
  assert.match(texts(byId(ch, "git-file-tools")), /Untracked/);
  assert.equal(texts(byId(ch, "git-diff-headline")), "A new file");
  assert.match(texts(byList(ch)), /fresh/);
  // The last file has no next; the first has no previous (disabled buttons rest).
  ch.handlers.keyDown({ key: "right" }, ctx.cx);
  assert.equal(panel.fileIndex, 2);
  assert.ok(byId(ch, "git-next-file").attrs.opacity <= 0.5, "the next button rests at the last file");
});

test("large diffs: the first part and Show more, a virtual list, and the wrap / scroll switch", async () => {
  light();
  const repo = newRepo("bigdiff");
  const lines = Array.from({ length: LINES + 40 }, (_, i) => `line ${i + 1}`);
  commit(repo, [["long.txt", lines.join("\n") + "\n"]], "a long file");
  const { state, ctx } = world({ repo });
  const panel = new GitPanel(ctx.cx);
  await panel.scan(ctx.cx);
  await panel.openCommit(panel.graph[0], ctx.cx);
  await panel.openFileAt(0, ctx.cx);
  let tree = panel.render(ctx.cx);
  let listEl = byList(tree);
  assert.equal(listEl.tag, "list", "the diff uses a virtual list");
  assert.equal(listEl.attrs.count, LINES, "only the first part is shown at first");
  assert.ok(byId(tree, "git-diff-more"), "Show more is offered");
  assert.match(texts(byId(tree, "git-diff-more")), /41 more/);
  byId(tree, "git-diff-more").handlers.click({}, ctx.cx);
  tree = panel.render(ctx.cx);
  listEl = byList(tree);
  assert.equal(listEl.attrs.count, LINES + 41);
  assert.equal(byId(tree, "git-diff-more"), null, "all lines are shown now");
  // Wrap is the default: lines wrap (whitespace normal).
  let wrapped = false;
  walk(listEl, (x) => { if (hasClass(x, "whitespace_normal")) wrapped = true; });
  assert.equal(wrapped, true);
  // Switch to scroll: one line per row, no wrap, a sideways scrolling box.
  byId(tree, "git-wrap").handlers.click({}, ctx.cx);
  tree = panel.render(ctx.cx);
  let sideways = false, nowrap = false;
  walk(tree, (x) => { if (hasClass(x, "overflow_x_scroll")) sideways = true; if (hasClass(x, "whitespace_nowrap")) nowrap = true; });
  assert.equal(sideways, true, "the changes view scrolls sideways");
  assert.equal(nowrap, true, "lines stay on one line");
  assert.ok(panel.fileState.longest >= 7);
  assert.ok(state.execCalls.some(([, args]) => args.includes("--no-ext-diff") && args.includes("--no-textconv")), "diffs never run an external diff or textconv");
});

test("the wide button widens the panel to 760 px and back, and the detail card's border drags", async () => {
  light();
  const repo = newRepo("drag");
  commit(repo, [["a.txt", "one\n"], ["b.txt", "two\n"]], "two files");
  const { state, ctx } = world({ repo });
  const panel = new GitPanel(ctx.cx);
  await panel.scan(ctx.cx);
  await panel.openCommit(panel.graph[0], ctx.cx);
  let tree = panel.render(ctx.cx);
  const rootEl = tree;
  rootEl.handlers.sizeChange({ width: 368, height: 800 });
  assert.equal(panel.height, 800);
  assert.ok(byId(tree, "git-detail"));
  // Drag the detail card's grip 50 px upward: it grows by 50.
  const grip = byId(tree, "git-detail-grip");
  assert.ok(hasClass(grip, "cursor_row_resize"), "the grip shows the row resize cursor");
  grip.handlers.mouseDown({ position: { y: 600 }, local_position: { y: 0 } }, ctx.cx);
  assert.equal(ctx.cx.stopped >= 1, true, "the grip's press does not drag the window");
  rootEl.handlers.windowMove({ position: { y: 550 } }, ctx.cx);
  assert.equal(panel.detailHeight, 380, "50 px more");
  rootEl.handlers.windowMove({ position: { y: -9000 } }, ctx.cx);
  assert.equal(panel.detailHeight, panel.detailMax(), "clamped to the most");
  assert.equal(panel.detailMax(), 590, "the panel is 800 px tall here");
  rootEl.handlers.windowMove({ position: { y: 9000 } }, ctx.cx);
  assert.equal(panel.detailHeight, panelMod.DETAIL_MIN, "clamped to the least");
  rootEl.handlers.mouseUp({}, ctx.cx);
  assert.equal(panel.drag, null);
  tree = panel.render(ctx.cx);
  assert.equal(byId(tree, "git-detail").attrs.h, panelMod.DETAIL_MIN);
  // Open a file and widen.
  await panel.openFileAt(0, ctx.cx);
  tree = panel.render(ctx.cx);
  byId(tree, "git-wide-panel").handlers.click({}, ctx.cx);
  assert.deepEqual(state.runs.at(-1), ["layout.resize", { id: "panel", px: 760 }]);
  assert.equal(panel.wide, true);
  tree = panel.render(ctx.cx);
  assert.equal(byId(tree, "git-wide-panel").attrs.tooltip, "Make the panel narrow again");
  assert.ok(byId(tree, "git-wide-panel").kids[0].attrs.path.endsWith("/narrow.svg"));
  assert.equal(byId(tree, "git-file-count").attrs.text, undefined);
  byId(tree, "git-wide-panel").handlers.click({}, ctx.cx);
  assert.deepEqual(state.runs.at(-1), ["layout.resize", { id: "panel", px: 368 }]);
  assert.equal(panel.wide, false);
  const backTree = panel.render(ctx.cx);
  assert.equal(byId(backTree, "git-wide-panel").attrs.tooltip, "Widen the panel for the diff");
  assert.ok(byId(backTree, "git-wide-panel").kids[0].attrs.path.endsWith("/wide.svg"));
  // The wrap-text button shows its on state and switches words; its icon stays the wrap icon.
  assert.equal(byId(tree, "git-wrap").attrs.tooltip, "Wrap lines: on. Press to scroll long lines sideways");
  assert.equal(byId(tree, "git-wrap").attrs.bg, C.charcoal);
  byId(tree, "git-wrap").handlers.click({}, ctx.cx);
  const scrolled = panel.render(ctx.cx);
  assert.equal(byId(scrolled, "git-wrap").attrs.tooltip, "Wrap lines: off. Press to wrap long lines");
  assert.equal(byId(scrolled, "git-wrap").attrs.bg, C.soft);
  assert.ok(byId(scrolled, "git-wrap").kids[0].attrs.path.endsWith("/wrap.svg"));
});

test("two repositories in one space: a chooser; picking one follows it", async () => {
  light();
  const a = newRepo("alpha", { remote: "git@github.com:example/alpha-repo.git" });
  commit(a, [["a.txt", "a\n"]], "alpha commit");
  const b = newRepo("beta", { remote: "git@github.com:example/beta-repo.git" });
  commit(b, [["b.txt", "b\n"]], "beta commit");
  const { ctx } = world({ repos: [a, b] });
  const panel = new GitPanel(ctx.cx);
  await panel.scan(ctx.cx);
  assert.equal(panel.repos.length, 2);
  assert.equal(panel.repo.repoName, "alpha-repo", "it follows the focused pane first");
  let tree = panel.render(ctx.cx);
  assert.ok(byId(tree, "git-repo-chooser"), "the chooser is shown");
  const choice1 = byId(tree, "git-repo-choice-1");
  assert.match(texts(choice1), /beta-repo/);
  choice1.handlers.click({}, ctx.cx);
  assert.ok(await until(() => panel.repo?.repoName === "beta-repo" && panel.commits[0]?.subject === "beta commit" && !panel.scanning));
  tree = panel.render(ctx.cx);
  assert.equal(texts(byId(tree, "git-repo-name")), "beta-repo");
  assert.equal(texts(byId(tree, "git-title-0")), "beta commit");
  assert.equal(byId(tree, "git-repo-choice-1").attrs.bg, C.charcoal, "the chosen one stands out");
});

test("empty repository, bare, detached, states and missing pieces say so in the head card and views", async () => {
  light();
  const repo = newRepo("plain");
  const { ctx } = world({ repo });
  const panel = new GitPanel(ctx.cx);
  await panel.scan(ctx.cx);
  let tree = panel.render(ctx.cx);
  assert.match(texts(byId(tree, "git-empty-chip")), /No commits yet/);
  assert.match(texts(byId(tree, "git-graph-empty")), /No commits yet\. Make the first commit in the Changes panel\./);
  assert.ok(byId(tree, "git-empty-open-changes"));
  // Inject the other head-card states to check their words and that they render calmly.
  panel.repo = {
    ...panel.repo, ahead: 2, behind: 1, branch: null, detached: true, headShort: "abc1234",
    state: { merge: true, rebase: false, cherryPick: false, revert: true, bisect: true, am: true }, worktree: true, shallow: true, upstream: "origin/main", upstreamGone: true, fetchAt: 1_700_000_000_000,
  };
  panel.repos = [{ folder: panel.repo.folder, machine: null, probe: panel.repo }];
  tree = panel.render(ctx.cx);
  assert.match(texts(byId(tree, "git-branch")), /Detached at abc1234/);
  assert.equal(texts(byId(tree, "git-ahead-behind")), "2 ahead, 1 behind");
  assert.match(texts(tree), /Upstream gone/);
  assert.match(texts(tree), /Worktree/);
  assert.match(texts(tree), /Shallow clone/);
  assert.match(texts(tree), /Merging/);
  assert.match(texts(tree), /Revert/);
  assert.match(texts(tree), /Bisecting/);
  assert.match(texts(tree), /Applying patches/);
  assert.match(texts(byId(tree, "git-fetch-at")), /Fetched /);
  // States and flags sit on a line of their own that wraps, so a long name or branch never cuts them off at 368 px.
  const headEl = byId(tree, "git-head");
  assert.equal(headEl.kids.length, 4, "name line, states and flags line, folder line, and the write buttons");
  assert.ok("flex_1" in byId(headEl, "git-repo-name").attrs, "the name gives way to the branch badge");
  const flagsRow = byId(tree, "git-head-flags");
  assert.ok(flagsRow && "flex_wrap" in flagsRow.attrs, "the states and flags wrap");
  for (const id of ["git-state-0", "git-state-1", "git-upstream-gone", "git-worktree", "git-shallow"]) assert.ok(byId(flagsRow, id), `${id} is on the flags line`);
  // A plain folder that is no repository: one friendly sentence, no error; no git work while hidden.
  const plain = mkdtempSync(join(root, "not a repo "));
  const w2 = world({ repo: plain });
  const p2 = new GitPanel(w2.ctx.cx);
  await p2.scan(w2.ctx.cx);
  const t2 = p2.render(w2.ctx.cx);
  assert.equal(texts(byId(t2, "git-problem")), "No git repository in Checkout's folder.");
  assert.equal(byId(t2, "git-error-details"), null, "no error details for no repository");
  assert.equal(byId(t2, "git-panel").attrs.bg, undefined, "no black frame: the card sits on the canvas");
  assert.equal(byId(t2, "git-waiting").attrs.bg, C.surface);
  // An error with git's words keeps Details folded at first.
  p2.problem = { kind: "untrusted", sentence: "Git does not trust this folder's owner (dubious ownership). Ask your administrator about the folder's owner; Meoworc adds no exception.", detail: "fatal: detected dubious ownership in repository at '/x'", folder: plain };
  const t3 = p2.render(w2.ctx.cx);
  assert.ok(byId(t3, "git-problem-view"));
  assert.ok(byId(t3, "git-error-detail") === null, "details stay folded at first");
  assert.equal(texts(byId(t3, "git-worker-problem")), "Checkout's folder");
  byId(t3, "git-error-details").handlers.click({}, w2.ctx.cx);
  const t4 = p2.render(w2.ctx.cx);
  assert.match(texts(byId(t4, "git-error-detail")), /dubious ownership/i);
});

test("calm: nothing is read while the panel is hidden or the window inactive; one scan at a time; watchFolder follows", async () => {
  light();
  const repo = newRepo("calm");
  commit(repo, [["a.txt", "a\n"]], "one");
  // Hidden panel: tick reads nothing.
  const hidden = world({ repo, shown: false });
  const p0 = new GitPanel(hidden.ctx.cx);
  p0.tick(hidden.ctx.cx);
  await hidden.ctx.settle();
  assert.equal(p0.repo, null);
  assert.equal((hidden.state.execCalls ?? []).length, 0, "no git call while the panel is hidden");
  // Inactive window: tick reads nothing either.
  const idle = world({ repo, active: false });
  const p1 = new GitPanel(idle.ctx.cx);
  p1.tick(idle.ctx.cx);
  await idle.ctx.settle();
  assert.equal(p1.repo, null);
  assert.equal((idle.state.execCalls ?? []).length, 0, "no git call while the window is inactive");
  // Visible and active: tick starts one scan; a second tick while it runs does not start another.
  const w = world({ repo });
  const p = new GitPanel(w.ctx.cx);
  p.tick(w.ctx.cx);
  p.tick(w.ctx.cx);
  assert.ok(await until(() => p.repo && p.commits.length === 1 && !p.scanning));
  assert.equal(p.scanning, false);
  assert.ok((w.state.execCalls ?? []).length > 0);
  // The watcher follows the repository folder now that one is known.
  w.ctx.runTimers(400);
  await w.ctx.tick(2);
  assert.deepEqual(w.state.watches, [p.repo.folder], "watchFolder follows the shown repository");
  // Hiding the panel stops the watch and reads nothing more.
  const before = w.state.execCalls.length;
  w.state.panelShown = false;
  p.tick(w.ctx.cx);
  assert.ok(w.state.cancelled >= 1, "the folder watch is cancelled when hidden");
  await w.ctx.settle();
  assert.equal(w.state.execCalls.length, before, "no read after hiding");
  // A repository on another machine is not watched here: only the slow poll.
  const remoteW = world({ repo });
  remoteW.state.spaces[0].machine = "build";
  remoteW.state.panes = remoteW.state.panes.map((x) => ({ ...x }));
  const pr = new GitPanel(remoteW.ctx.cx);
  pr.tick(remoteW.ctx.cx);
  assert.ok(await until(() => pr.repo && pr.commits.length === 1 && !pr.scanning));
  assert.equal(pr.machine, "build");
  remoteW.ctx.runTimers(400);
  await remoteW.ctx.tick(3);
  assert.deepEqual(remoteW.state.watches ?? [], [], "no folder watch for another machine's repository");
});

test("nothing is read during herdr-app check; the part draws a calm line", () => {
  light();
  const { state, ctx } = world({ checking: true, repo: null });
  const panel = new GitPanel(ctx.cx);
  const tree = panel.render(ctx.cx);
  assert.ok(byId(tree, "git-check"));
  assert.match(texts(byId(tree, "git-check")), /Git panel/);
  assert.equal((state.execCalls ?? []).length, 0);
  assert.equal(panel.timers, undefined);
});

test("contrast: text on cards and on the green and red grounds is 4.5:1 or more in light and dark pages; lanes 3:1", async () => {
  const repo = newRepo("contrast");
  commit(repo, [["app.ts", "const count = 10;\nconst keep = true;\n"]], "first");
  commit(repo, [["app.ts", "const count = 20;\nconst keep = true;\n"]], "second");
  write(repo, "app.ts", "const count = 30;\nconst keep = true;\n");
  write(repo, "new.txt", "fresh\n");
  const w = world({ repo });
  const panel = new GitPanel(w.ctx.cx);
  await panel.scan(w.ctx.cx);
  await panel.openCommit(panel.graph[0], w.ctx.cx);
  const audit = (tree, label) => {
    const problems = [];
    const visit = (node, bg, ink, inactive) => {
      const own = node.attrs?.bg ?? null;
      const curBg = own ?? bg;
      const curInk = node.attrs?.text_color ?? ink;
      const off = inactive || (typeof node.attrs?.opacity === "number" && node.attrs.opacity <= 0.5);
      if (!off) {
        const words = String(node.text ?? "").trim();
        if (words && curBg && curInk) {
          const c = contrast(curInk, curBg);
          if (c < 4.5) problems.push(`${label}: text "${words.slice(0, 30)}" ${curInk} on ${curBg} = ${c.toFixed(2)}`);
        }
        if (node.tag === "svg" && node.attrs?.text_color && curBg) {
          const c = contrast(node.attrs.text_color, curBg);
          if (c < 3) problems.push(`${label}: icon ${node.attrs.text_color} on ${curBg} = ${c.toFixed(2)}`);
        }
      }
      for (const k of node.kids ?? []) visit(k, curBg, curInk, off);
    };
    visit(tree, C.canvas, C.ink, false);
    return problems;
  };
  for (const [name, set] of [["light", light], ["dark", dark]]) {
    set();
    // Lanes and grounds.
    for (let i = 0; i < LANE_COLOURS.length; i++) assert.ok(contrast(laneColour(i), C.surface) >= 3, `${name}: lane ${i} on the card`);
    const cols = diffColours();
    for (const [a, b, least, what] of [
      [cols.addInk, cols.addGround, 4.5, "plus ink on the added ground"], [cols.delInk, cols.delGround, 4.5, "minus ink on the removed ground"],
      [C.ink, cols.addGround, 4.5, "text on the added ground"], [C.ink, cols.delGround, 4.5, "text on the removed ground"],
      [C.label, cols.addGround, 4.5, "line numbers on the added ground"], [C.label, cols.delGround, 4.5, "line numbers on the removed ground"],
      [C.ink, cols.wordAddGround, 4.5, "changed words, added"], [C.ink, cols.wordDelGround, 4.5, "changed words, removed"],
      [cols.addInk, C.surface, 4.5, "+ count on the card"], [cols.delInk, C.surface, 4.5, "− count on the card"],
      [C.ink, C.linkWash, 4.5, "ink on a chosen row"], [C.label, C.linkWash, 4.5, "quiet text on a chosen row"],
      [C.label, C.soft, 4.5, "quiet text on a hovered row"],
    ]) assert.ok(contrast(a, b) >= least, `${name}: ${what} ${contrast(a, b).toFixed(2)}`);
    // Graph with the detail card and files.
    const browse = panel.render(w.ctx.cx);
    assert.deepEqual(audit(browse, `${name} graph`), []);
    panel.width = 760;
    assert.deepEqual(audit(panel.render(w.ctx.cx), `${name} wide graph`), []);
    panel.width = null;
    // Uncommitted detail.
    await panel.openUncommitted(w.ctx.cx);
    assert.deepEqual(audit(panel.render(w.ctx.cx), `${name} uncommitted`), []);
    // File changes with an added, a removed and a marked word.
    await panel.openCommit(panel.graph[0], w.ctx.cx);
    await panel.openFileAt(0, w.ctx.cx);
    const diff = panel.render(w.ctx.cx);
    assert.deepEqual(audit(diff, `${name} diff`), []);
    // Error view.
    panel.repo = null;
    panel.problem = { sentence: "No repository here. Open a terminal in a project folder, or make one with git init.", detail: "fatal: not a git repository", kind: "none", folder: "/home/mia/empty" };
    assert.deepEqual(audit(panel.render(w.ctx.cx), `${name} problem`), []);
    panel.repo = w.state && panel.repo; // reset below from a fresh scan next loop
    await panel.scan(w.ctx.cx);
  }
  light();
});


test("switching workers: the other repository at once, never the old rows; each keeps its own place", async () => {
  light();
  const a = newRepo("alpha", { remote: "git@github.com:example/alpha-repo.git" });
  commit(a, [["a.txt", "a one\n"]], "alpha one");
  commit(a, [["a.txt", "a two\n"]], "alpha two");
  const b = newRepo("beta", { remote: "git@github.com:example/beta-repo.git" });
  commit(b, [["b.txt", "b one\n"]], "beta one");
  const { state, ctx } = world({ repos: [a, b] });
  const panel = new GitPanel(ctx.cx);
  await panel.scan(ctx.cx);
  assert.equal(panel.repo.repoName, "alpha-repo");
  await panel.openCommit(panel.graph[0], ctx.cx);
  await panel.openFileAt(0, ctx.cx);
  assert.equal(panel.file?.name, "a.txt");
  // A slow beta so the moment of switching can be looked at.
  state.execDelay = (_cmd, args, options) => (options?.cwd === b && args.includes("rev-parse") ? 70 : 0);
  focusPane(state, 1);
  let tree = panel.render(ctx.cx);
  assert.equal(panel.repo, null, "the old repository is gone at once");
  assert.equal(texts(tree).includes("alpha-repo"), false, "never the old repository's rows under the new name");
  assert.equal(texts(tree).includes("alpha two"), false);
  assert.match(texts(byId(tree, "git-problem")), /Delivery's folder|Looking in Delivery's folder/);
  assert.ok(await until(() => panel.repo?.repoName === "beta-repo" && panel.commits[0]?.subject === "beta one" && !panel.scanning));
  state.execDelay = null;
  tree = panel.render(ctx.cx);
  assert.equal(texts(byId(tree, "git-repo-name")), "beta-repo");
  assert.equal(texts(byId(tree, "git-worker")), "Delivery's folder");
  assert.equal(texts(byId(tree, "git-branch")), "main");
  assert.equal(panel.selected, null, "the new worker starts without the old worker's selection");
  assert.equal(panel.file, null);
  // Back to alpha: its own place (commit, file) is there again, without a new scan.
  const calls = state.execCalls.length;
  focusPane(state, 0);
  tree = panel.render(ctx.cx);
  await ctx.settle();
  assert.equal(state.execCalls.length, calls, "alpha's scan is shared and already fresh, so no new git call");
  assert.equal(panel.repo.repoName, "alpha-repo");
  assert.equal(panel.selected?.kind, "commit");
  assert.equal(panel.selected?.hash, panel.graph[0].commit.hash);
  assert.equal(panel.file?.name, "a.txt");
  assert.match(texts(byId(tree, "git-head-compact")), /alpha-repo/);
  assert.match(byId(tree, "git-head-compact").attrs.tooltip, /Checkout's folder/);
  assert.equal(texts(byId(tree, "git-file-title")), "a.txt");
  panel.backToFiles(ctx.cx);
  tree = panel.render(ctx.cx);
  assert.equal(texts(byId(tree, "git-worker")), "Checkout's folder");
});

test("a late answer of the old worker is thrown away", async () => {
  light();
  const a = newRepo("late-alpha", { remote: "git@github.com:example/alpha-repo.git" });
  commit(a, [["a.txt", "a\n"]], "alpha late commit");
  const b = newRepo("late-beta", { remote: "git@github.com:example/beta-repo.git" });
  commit(b, [["b.txt", "b\n"]], "beta fast commit");
  const { state, ctx } = world({ repos: [a, b] });
  state.execDelay = (_cmd, _args, options) => (options?.cwd === a ? 140 : 0);
  const panel = new GitPanel(ctx.cx);
  const slow = panel.scan(ctx.cx); // starts alpha's scan; it will answer long after we moved on
  await new Promise((r) => setTimeout(r, 15));
  focusPane(state, 1);
  state.execDelay = null;
  panel.render(ctx.cx);
  assert.ok(await until(() => panel.repo?.repoName === "beta-repo" && panel.commits[0]?.subject === "beta fast commit" && !panel.scanning));
  await slow.catch(() => {});
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(panel.repo.repoName, "beta-repo", "alpha's late answer never lands on beta");
  assert.equal(panel.commits[0].subject, "beta fast commit");
  const lateTree = texts(panel.render(ctx.cx));
  assert.equal(lateTree.includes("alpha late commit"), false, "no row of the old repository under the new name");
  assert.equal(texts(byId(panel.render(ctx.cx), "git-repo-name")), "beta-repo");
});

test("two workers in one folder share the scan, not the place", async () => {
  light();
  const repo = newRepo("shared", { remote: "git@github.com:example/shared-repo.git" });
  const first = commit(repo, [["a.txt", "a\n"]], "first commit");
  const second = commit(repo, [["a.txt", "a2\n"]], "second commit");
  const { state, ctx } = world({ repos: [repo, repo] });
  const panel = new GitPanel(ctx.cx);
  await panel.scan(ctx.cx);
  await panel.openCommit(panel.graph.find((r) => r.commit.hash === second), ctx.cx);
  assert.equal(panel.selected?.hash, second);
  const calls = state.execCalls.length;
  focusPane(state, 1);
  let tree = panel.render(ctx.cx);
  await ctx.settle();
  assert.equal(state.execCalls.length, calls, "the second worker reuses the shared scan, reading nothing again");
  assert.equal(panel.repo.repoName, "shared-repo");
  assert.ok(byId(tree, "git-row-0"), "the second worker sees the same rows");
  assert.equal(panel.selected, null, "but not the first worker's chosen commit");
  await panel.openCommit(panel.graph.find((r) => r.commit.hash === first), ctx.cx);
  assert.equal(panel.selected?.hash, first);
  focusPane(state, 0);
  panel.render(ctx.cx);
  assert.equal(panel.selected?.hash, second, "the first worker keeps its own chosen commit");
  focusPane(state, 1);
  panel.render(ctx.cx);
  assert.equal(panel.selected?.hash, first, "and the second keeps its own");
});

test("two worktrees of one repository: each worker reads its own branch and folder", async () => {
  light();
  const repo = newRepo("wtmain", { remote: "git@github.com:example/shared-repo.git" });
  commit(repo, [["a.txt", "a\n"]], "main commit");
  const wt = join(root, "wt-side");
  git(repo, ["worktree", "add", "-q", "-b", "feature/wt", wt]);
  const { state, ctx } = world({ repos: [repo, wt] });
  const panel = new GitPanel(ctx.cx);
  await panel.scan(ctx.cx);
  assert.equal(texts(byId(panel.render(ctx.cx), "git-branch")), "main");
  focusPane(state, 1);
  panel.render(ctx.cx);
  assert.ok(await until(() => panel.repo?.branch === "feature/wt" && panel.commits.length === 1 && !panel.scanning));
  const tree = panel.render(ctx.cx);
  assert.equal(texts(byId(tree, "git-repo-name")), "shared-repo");
  assert.equal(texts(byId(tree, "git-branch")), "feature/wt");
  assert.equal(texts(byId(tree, "git-worker")), "Delivery's folder");
  assert.match(texts(byId(tree, "git-repo-folder")), /wt-side/);
  assert.equal(panel.repo.worktree, true);
  focusPane(state, 0);
  panel.render(ctx.cx);
  assert.equal(texts(byId(panel.render(ctx.cx), "git-branch")), "main");
});

test("the folder is the pane's live cwd: a moved agent starts anew; an unknown folder is said plainly", async () => {
  light();
  const a = newRepo("old-folder", { remote: "git@github.com:example/alpha-repo.git" });
  commit(a, [["a.txt", "a\n"]], "old commit");
  const b = newRepo("new-folder", { remote: "git@github.com:example/beta-repo.git" });
  commit(b, [["b.txt", "b\n"]], "new commit");
  const { state, ctx } = world({ repo: a });
  const panel = new GitPanel(ctx.cx);
  await panel.scan(ctx.cx);
  await panel.openCommit(panel.graph[0], ctx.cx);
  assert.ok(panel.selected);
  // Herdr's cwd of the pane moves: the panel follows it, never keeping the old rows.
  state.panes = state.panes.map((p) => (p.pane === "p1" ? { ...p, cwd: b } : p));
  let tree = panel.render(ctx.cx);
  assert.equal(panel.selected, null, "the old place does not carry to another folder");
  assert.equal(texts(tree).includes("alpha-repo"), false);
  assert.ok(await until(() => panel.repo?.repoName === "beta-repo" && panel.commits[0]?.subject === "new commit" && !panel.scanning));
  tree = panel.render(ctx.cx);
  assert.match(byId(tree, "git-repo-folder").attrs.tooltip, /Herdr's cwd of this pane/);
  assert.match(texts(byId(tree, "git-repo-folder")), /new-folder/);
  // An unknown folder: a plain sentence, and no git read.
  const w3 = world({ repo: a });
  w3.state.panes = w3.state.panes.map((p) => ({ ...p, cwd: null }));
  w3.state.focused = { pane: "p1", terminal: "term1" };
  const p3 = new GitPanel(w3.ctx.cx);
  await p3.scan(w3.ctx.cx);
  const t3 = p3.render(w3.ctx.cx);
  assert.equal(texts(byId(t3, "git-problem")), "Checkout's folder is not known yet.");
  assert.equal((w3.state.execCalls ?? []).length, 0, "no git call when the folder is not known");
});

test("a filtered file, a cut diff, and untracked files past the limit say so in words", async () => {
  light();
  const repo = newRepo("words");
  commit(repo, [[".gitattributes", "*.bin filter=lfs\n"], ["big.bin", "version https://git-lfs.github.com/spec/v1\noid sha256:1111\nsize 3\n"]], null, "base");
  writeFileSync(join(repo, "big.bin"), "version https://git-lfs.github.com/spec/v1\noid sha256:2222\nsize 9\n");
  for (let i = 1; i <= 42; i++) writeFileSync(join(repo, `u${i}.txt`), `${i}\n`);
  const { ctx } = world({ repo });
  const panel = new GitPanel(ctx.cx);
  await panel.scan(ctx.cx);
  assert.equal(panel.uncommittedCount, 43, "one changed file and 42 untracked files");
  await panel.openUncommitted(ctx.cx);
  let tree = panel.render(ctx.cx);
  assert.match(texts(byId(tree, "git-uncommitted")), /Uncommitted changes · 43/, "the row has the same number");
  assert.ok(byId(tree, "git-uncommitted").labels.includes("Uncommitted changes, 43 files"));
  assert.equal(texts(byId(tree, "git-uncommitted-counts")), "Staged: 0 files · Not staged: 43 files", "the detail's counts agree with the row");
  assert.equal(texts(byId(tree, "git-unstaged-head")), "Not staged · 41", "41 rows are listed: the changed file and 40 untracked");
  assert.equal(texts(byId(tree, "git-untracked-more")), "2 more untracked files are not listed.", "untracked files past the limit are counted in words");
  // The filtered file: its pointer text is shown, and the panel says why.
  const at = panel.entries.findIndex((e) => e.file.name === "big.bin");
  assert.ok(at >= 0);
  await panel.openFileAt(at, ctx.cx);
  assert.equal(panel.fileState.filter, "lfs");
  tree = panel.render(ctx.cx);
  const note = byId(tree, "git-diff-filter");
  assert.ok(note, "a filtered file gets a note");
  assert.match(texts(note), /Git LFS filtered file/);
  assert.match(texts(note), /does not run the filter/);
  // A cut diff says it is too large and shows no cut piece as the whole.
  __herdrState.cutDiff = 120;
  await panel.openFileAt(at, ctx.cx);
  __herdrState.cutDiff = 0;
  assert.equal(panel.fileState.cut, true);
  tree = panel.render(ctx.cx);
  assert.match(texts(byId(tree, "git-diff-cut")), /too large to show/);
  assert.match(texts(byId(tree, "git-diff-cut")), /8 MB/);
  assert.equal(byList(tree), null, "no cut rows are shown");
  assert.equal(byId(tree, "git-diff-add"), null, "no partial + total from the cut piece");
  assert.equal(byId(tree, "git-diff-remove"), null, "no partial − total from the cut piece");
});

test("a new untracked folder counts its files in the row, label, counts and list; very many say 1,000+", async () => {
  light();
  const repo = newRepo("folders");
  commit(repo, [["tracked.txt", "one\n"]], "base");
  for (let i = 1; i <= 7; i++) write(repo, `newdir/f${i}.txt`, `${i}\n`);
  const { ctx } = world({ repo });
  const panel = new GitPanel(ctx.cx);
  await panel.scan(ctx.cx);
  assert.equal(panel.uncommittedCount, 7, "seven files in a new folder, not the folder as one");
  let tree = panel.render(ctx.cx);
  let un = byId(tree, "git-uncommitted");
  assert.match(texts(un), /Uncommitted changes · 7/);
  assert.ok(un.labels.includes("Uncommitted changes, 7 files"), "the row's label has the same seven");
  un.handlers.click({}, ctx.cx);
  assert.ok(await until(() => panel.selected?.kind === "uncommitted" && !panel.filesLoading));
  tree = panel.render(ctx.cx);
  assert.equal(texts(byId(tree, "git-uncommitted-counts")), "Staged: 0 files · Not staged: 7 files", "the detail's counts agree");
  assert.equal(texts(byId(tree, "git-unstaged-head")), "Not staged · 7");
  const rows = []; walk(tree, (n) => { if (/^git-file-\d+$/.test(n.elId ?? "")) rows.push(n); });
  assert.equal(rows.length, 7, "seven file rows are listed");
  // Past 1,000 untracked files the count stops at 1,000+ in the row and its label.
  const many = newRepo("pile");
  commit(many, [["tracked.txt", "one\n"]], "base");
  mkdirSync(join(many, "pile"), { recursive: true });
  for (let i = 1; i <= 1001; i++) writeFileSync(join(many, "pile", `u${i}.txt`), `${i}\n`);
  const w2 = world({ repo: many });
  const p2 = new GitPanel(w2.ctx.cx);
  await p2.scan(w2.ctx.cx);
  assert.equal(p2.uncommittedCount, 1000);
  assert.equal(p2.uncommittedCapped, true);
  const t2 = p2.render(w2.ctx.cx);
  const un2 = byId(t2, "git-uncommitted");
  assert.match(texts(un2), /Uncommitted changes · 1,000\+/);
  assert.ok(un2.labels.includes("Uncommitted changes, 1,000+ files"));
});

test("window px are divided by the zoom in one helper: wide rows, dragging and the detail cap at 0.8, 1, 1.25, 1.5", async () => {
  light();
  const repo = newRepo("zoom");
  commit(repo, [["a.txt", "one\n"], ["b.txt", "two\n"]], "two files");
  for (const zoom of [0.8, 1, 1.25, 1.5]) {
    const { state, ctx } = world({ repo });
    state.settings = { zoom };
    const panel = new GitPanel(ctx.cx);
    await panel.scan(ctx.cx);
    await panel.openCommit(panel.graph[0], ctx.cx);
    let tree = panel.render(ctx.cx);
    // A 368-script-px panel at any zoom: one-line rows, never the two-line wide rows.
    tree.handlers.sizeChange({ width: 368 * zoom, height: 500 * zoom });
    assert.equal(panel.width, 368, `zoom ${zoom}: width is kept in script px`);
    assert.equal(panel.height, 500, `zoom ${zoom}: height is kept in script px`);
    assert.equal(panel.wideRows(), false, `zoom ${zoom}: 368 script px is narrow`);
    tree = panel.render(ctx.cx);
    assert.equal(byId(tree, "git-row-0").attrs.h, ROW_NARROW, `zoom ${zoom}: narrow rows at 368 px`);
    assert.equal(panel.detailMax(), 290, `zoom ${zoom}: the cap is 500 - 210 script px, not 500 window px`);
    // A 760-script-px panel at any zoom: wide rows with the author on a second line.
    tree.handlers.sizeChange({ width: 760 * zoom, height: 500 * zoom });
    tree = panel.render(ctx.cx);
    assert.equal(panel.wideRows(), true, `zoom ${zoom}: 760 script px is wide`);
    assert.equal(byId(tree, "git-row-0").attrs.h, ROW_WIDE, `zoom ${zoom}: wide rows at 760 px`);
    // Dragging 50 script px (50 * zoom window px) grows the card by 50 script px, not 50 / zoom.
    tree.handlers.sizeChange({ width: 368 * zoom, height: 800 * zoom });
    panel.detailHeight = 330;
    tree = panel.render(ctx.cx);
    const grip = byId(tree, "git-detail-grip");
    grip.handlers.mouseDown({ position: { y: 600 * zoom }, local_position: { y: 0 } }, ctx.cx);
    tree.handlers.windowMove({ position: { y: 550 * zoom } }, ctx.cx);
    assert.equal(panel.detailHeight, 380, `zoom ${zoom}: 50 script px of drag moves the card 50 script px`);
    tree.handlers.windowMove({ position: { y: -9000 } }, ctx.cx);
    assert.equal(panel.detailHeight, 590, `zoom ${zoom}: the cap is 800 - 210 script px, whatever the zoom`);
    tree.handlers.windowMove({ position: { y: 9000 } }, ctx.cx);
    assert.equal(panel.detailHeight, panelMod.DETAIL_MIN, `zoom ${zoom}: clamped to the least`);
    tree.handlers.mouseUp({}, ctx.cx);
  }
});

test("the +N after two labels counts every label, and each hunk header has its own id", async () => {
  light();
  // Five labels on one commit: main plus four branches; two chips show and +3 says how many are left.
  const repo = newRepo("labels");
  const lines = Array.from({ length: 40 }, (_, i) => `line ${i + 1}`);
  commit(repo, [["long.txt", lines.join("\n") + "\n"]], "many labels");
  for (const b of ["b1", "b2", "b3", "b4"]) git(repo, ["branch", b]);
  const { ctx } = world({ repo });
  const panel = new GitPanel(ctx.cx);
  await panel.scan(ctx.cx);
  let tree = panel.render(ctx.cx);
  const labelsRow = byId(tree, "git-labels-0");
  assert.match(texts(labelsRow), /\+3/, "five labels: two chips and +3, not +2");
  assert.ok(byId(tree, "git-row-0").labels.some((l) => l.includes("b4")), "the screen-reader label names every label");
  // Two hunks in one file: the hunk headers have distinct ids.
  const changed = [...lines]; changed[1] = "line 2 changed"; changed[30] = "line 31 changed";
  write(repo, "long.txt", changed.join("\n") + "\n");
  await panel.scan(ctx.cx);
  await panel.openUncommitted(ctx.cx);
  const at = panel.entries.findIndex((e) => e.file.name === "long.txt");
  await panel.openFileAt(at, ctx.cx);
  tree = panel.render(ctx.cx);
  const ids = []; walk(tree, (n) => { if (String(n.elId ?? "").startsWith("git-line-h-")) ids.push(n.elId); });
  assert.equal(ids.length, 2, "two hunks");
  assert.equal(new Set(ids).size, 2, "two distinct hunk ids, not one repeated id");
});

test("two worktrees of one repository are told apart in the chooser by its folder or branch", async () => {
  light();
  const main = newRepo("shared", { remote: "git@github.com:example/shared-repo.git" });
  commit(main, [["a.txt", "a\n"]], "one");
  const wt = join(root, `${++n} shared-review`);
  git(main, ["worktree", "add", "-q", "-b", "review", wt]);
  const { ctx } = world({ repos: [main, wt] });
  const panel = new GitPanel(ctx.cx);
  await panel.scan(ctx.cx);
  assert.equal(panel.repos.length, 2, "both checkouts are offered");
  assert.equal(panel.repos[0].probe.repoName, panel.repos[1].probe.repoName, "both carry the same repository name");
  const tree = panel.render(ctx.cx);
  const a = texts(byId(tree, "git-repo-choice-0")), b = texts(byId(tree, "git-repo-choice-1"));
  assert.match(a, /shared-repo/); assert.match(b, /shared-repo/);
  assert.notEqual(a, b, "the two pills differ");
  assert.match(a, /shared$/, "the main folder names it"); assert.match(b, /shared-review$/, "the worktree folder names it");
});

// ------------------------------------------------------------------------------------------------ writing: fetch, pull, push
const bareRemote = (label = "remote") => {
  const dir = join(root, `${++n} ${label}.git`);
  git(root, ["init", "-q", "--bare", "-b", "main", dir]);
  return dir;
};
const panelFetch = (repo) => new Promise((resolve, reject) => {
  const r = spawnSync("git", ["fetch", "-q", "origin"], { cwd: repo, encoding: "utf8", env });
  if (r.status !== 0) reject(new Error(r.stderr)); else resolve();
});
const cloneOf = (bare, label = "clone") => {
  const dir = join(root, `${++n} ${label}`);
  git(root, ["clone", "-q", bare, dir]);
  git(dir, ["config", "user.name", "Mia Example"]);
  git(dir, ["config", "user.email", "mia@example.com"]);
  git(dir, ["config", "commit.gpgsign", "false"]);
  return dir;
};

test("Fetch, Pull and Push: fetch rescans and locks the buttons, pull --ff-only fast-forwards, push asks first", async () => {
  light();
  const bare = bareRemote("actions");
  const repo = newRepo("actions");
  commit(repo, [["a.txt", "one\n"]], "base");
  git(repo, ["remote", "add", "origin", bare]);
  git(repo, ["push", "-q", "-u", "origin", "main"]);
  const other = cloneOf(bare, "other actions");
  commit(other, [["b.txt", "from other\n"]], "remote work");
  git(other, ["push", "-q"]);
  const { state, ctx } = world({ repo });
  const panel = new GitPanel(ctx.cx);
  await panel.scan(ctx.cx);
  let tree = panel.render(ctx.cx);
  assert.equal(texts(byId(tree, "git-fetch")), "Fetch");
  assert.equal(byId(tree, "git-fetch").attrs.tooltip, "Fetch from origin");
  assert.equal(texts(byId(tree, "git-pull")), "Pull");
  assert.equal(texts(byId(tree, "git-push")), "Push");
  // Fetch: slow enough to see the lock. Buttons rest while it runs, with the running one saying so.
  state.execDelay = (cmd, args) => (cmd === "git" && args.includes("fetch") ? 150 : 0);
  byId(tree, "git-fetch").handlers.click({}, ctx.cx);
  await ctx.tick(2);
  assert.equal(panel.busy?.what, "fetch");
  tree = panel.render(ctx.cx);
  assert.equal(texts(byId(tree, "git-fetch")), "Fetching…");
  assert.equal(byId(tree, "git-fetch").handlers.click, undefined, "the fetch button is locked while it runs");
  assert.equal(byId(tree, "git-pull").handlers.click, undefined, "pull is locked too");
  assert.equal(byId(tree, "git-push").handlers.click, undefined, "push is locked too");
  assert.ok(byId(tree, "git-write-busy"), "the panel says a git action is running");
  assert.ok(await until(() => panel.writeDone && !panel.busy));
  state.execDelay = null;
  assert.ok(panel.writeDone.sentence.endsWith(": Fetched from origin."), panel.writeDone.sentence);
  assert.match(panel.writeDone.sentence, /^25 actions \(.+\): Fetched from origin\.$/, "the result names the repository and folder");
  assert.ok(await until(() => panel.repo?.behind === 1));
  tree = panel.render(ctx.cx);
  assert.equal(texts(byId(tree, "git-fetch")), "Fetch", "unlocked again");
  assert.equal(texts(byId(tree, "git-pull")), "Pull 1", "pull shows how many commits are behind");
  assert.match(texts(byId(tree, "git-write-done-text")), /: Fetched from origin\.$/);
  // Pull --ff-only brings the other commit, no question needed when no worker is there.
  byId(tree, "git-pull").handlers.click({}, ctx.cx);
  assert.ok(await until(() => panel.writeDone?.sentence?.includes("Pulled with a fast-forward") && !panel.busy));
  assert.equal(readFileSync(join(repo, "b.txt"), "utf8"), "from other\n");
  assert.ok(await until(() => panel.repo?.behind === 0));
  // Push: a question first, naming the remote, both branches and the commit count.
  commit(repo, [["c.txt", "three\n"]], "three");
  await panel.scan(ctx.cx, { force: true });
  tree = panel.render(ctx.cx);
  assert.equal(texts(byId(tree, "git-push")), "Push 1", "push shows how many commits are ahead");
  const remoteBefore = git(bare, ["rev-parse", "main"]).trim();
  byId(tree, "git-push").handlers.click({}, ctx.cx);
  assert.ok(await until(() => Boolean(panel.confirm)));
  tree = panel.render(ctx.cx);
  assert.match(texts(byId(tree, "git-confirm-question")), /^25 actions \(.+\): Push branch main to remote origin's branch main\? 1 commit will be pushed\.$/);
  assert.equal(texts(byId(tree, "git-confirm-yes")), "Push main");
  assert.equal(texts(byId(tree, "git-confirm-no")), "Cancel");
  // Cancel: nothing is pushed.
  byId(tree, "git-confirm-no").handlers.click({}, ctx.cx);
  assert.equal(panel.confirm, null);
  tree = panel.render(ctx.cx);
  assert.equal(byId(tree, "git-confirm"), null);
  assert.equal(git(bare, ["rev-parse", "main"]).trim(), remoteBefore, "cancel pushes nothing");
  // Yes: the push runs with the full refspec, never force, no follow-tags, and the helper setting stays theirs.
  state.execCalls.length = 0;
  byId(tree, "git-push").handlers.click({}, ctx.cx);
  assert.ok(await until(() => Boolean(panel.confirm)));
  tree = panel.render(ctx.cx);
  byId(tree, "git-confirm-yes").handlers.click({}, ctx.cx);
  assert.ok(await until(() => panel.writeDone?.sentence?.endsWith(": Pushed main to origin/main.") && !panel.busy));
  assert.equal(git(bare, ["rev-parse", "main"]).trim(), git(repo, ["rev-parse", "HEAD"]).trim());
  const pushCall = state.execCalls.map(([, args]) => args).find((args) => args.includes("push"));
  assert.ok(pushCall, "a push ran");
  assert.ok(pushCall.includes("refs/heads/main:refs/heads/main"), "full refspec");
  assert.ok(pushCall.includes("--no-follow-tags"));
  assert.equal(pushCall.some((a) => /^(--force|-f|--force-with-lease|--mirror|--tags|--all)$/.test(a)), false, "never force, tags or all");
  assert.ok(pushCall.join(" ").includes("credential.interactive=false"));
  assert.equal(pushCall.some((a) => /credential\.helper=/.test(a)), false, "the person's helpers are kept");
});

test("Push without upstream says it will create one; a changed HEAD after the question stops it; a failed hook shows Details", async () => {
  light();
  // No upstream: the question says a new upstream will be made, and the push sets it.
  const bare = bareRemote("fresh");
  const repo = newRepo("fresh push");
  commit(repo, [["a.txt", "one\n"]], "base");
  git(repo, ["remote", "add", "origin", bare]);
  const { state, ctx } = world({ repo });
  const panel = new GitPanel(ctx.cx);
  await panel.scan(ctx.cx);
  let tree = panel.render(ctx.cx);
  assert.equal(byId(tree, "git-push").attrs.tooltip, "Push main (a new upstream will be made)");
  byId(tree, "git-push").handlers.click({}, ctx.cx);
  assert.ok(await until(() => Boolean(panel.confirm)));
  tree = panel.render(ctx.cx);
  assert.match(texts(byId(tree, "git-confirm-question")), /no upstream yet; the push will create origin\/main/);
  byId(tree, "git-confirm-yes").handlers.click({}, ctx.cx);
  assert.ok(await until(() => panel.writeDone && !panel.busy));
  assert.match(panel.writeDone.sentence, /set origin\/main as its upstream/);
  assert.equal(git(repo, ["config", "--get", "branch.main.merge"]).trim(), "refs/heads/main");
  // A changed HEAD after the question: nothing is pushed.
  const before = git(bare, ["rev-parse", "main"]).trim();
  commit(repo, [["b.txt", "two\n"]], "two");
  await panel.scan(ctx.cx, { force: true });
  tree = panel.render(ctx.cx);
  byId(tree, "git-push").handlers.click({}, ctx.cx);
  assert.ok(await until(() => Boolean(panel.confirm)));
  commit(repo, [["c.txt", "three\n"]], "three");
  tree = panel.render(ctx.cx);
  byId(tree, "git-confirm-yes").handlers.click({}, ctx.cx);
  assert.ok(await until(() => Boolean(panel.writeError) && !panel.busy));
  assert.ok(panel.writeError.sentence.endsWith(": HEAD changed since you looked. Nothing was pushed; look again and push."), panel.writeError.sentence);
  assert.equal(git(bare, ["rev-parse", "main"]).trim(), before, "nothing was pushed");
  tree = panel.render(ctx.cx);
  assert.match(texts(byId(tree, "git-write-error")), /HEAD changed since you looked/);
  // A hook that stops the push: the sentence says so, and Details has git's words and the hook's message.
  const hook = join(repo, ".git", "hooks", "pre-push");
  writeFileSync(hook, "#!/bin/sh\necho no thanks >&2\nexit 1\n");
  chmodSync(hook, 0o755);
  await panel.scan(ctx.cx, { force: true });
  tree = panel.render(ctx.cx);
  byId(tree, "git-push").handlers.click({}, ctx.cx);
  assert.ok(await until(() => Boolean(panel.confirm)));
  tree = panel.render(ctx.cx);
  byId(tree, "git-confirm-yes").handlers.click({}, ctx.cx);
  assert.ok(await until(() => Boolean(panel.writeError) && !panel.busy, 30000), "the hook push ended");
  assert.match(panel.writeError.sentence, /hook or the remote stopped this action/);
  tree = panel.render(ctx.cx);
  assert.equal(panel.writeShowDetails, false, "details stay folded at first");
  byId(tree, "git-write-details").handlers.click({}, ctx.cx);
  tree = panel.render(ctx.cx);
  assert.match(texts(byId(tree, "git-write-detail")), /no thanks/);
  assert.equal(git(bare, ["rev-parse", "main"]).trim(), before, "the declined push changed nothing");
});

test("Pull asks before touching a repository where a worker is at work (in any of its worktrees), and names them", async () => {
  light();
  const bare = bareRemote("ask");
  const repo = newRepo("ask repo");
  commit(repo, [["a.txt", "one\n"]], "base");
  git(repo, ["remote", "add", "origin", bare]);
  git(repo, ["push", "-q", "-u", "origin", "main"]);
  const other = cloneOf(bare, "other ask");
  commit(other, [["b.txt", "from other\n"]], "remote work");
  git(other, ["push", "-q"]);
  // A linked worktree of the same repository, with a worker in it.
  const wt = join(root, `${++n} agent worktree`);
  git(repo, ["worktree", "add", "-q", "-b", "agent-work", wt]);
  const { state, ctx } = world({ repo });
  state.spaces[0].tabs.push({ id: "t2", active: false, named: true, name: "Delivery", status: null });
  state.panes.push({ pane: "p2", tab: "t2", terminal: "term2", cwd: wt, focused: false });
  state.agents = [{ pane: "p2", address: "term2", tab: "t2", tab_name: "Delivery", space: "s1", space_name: "work" }];
  const panel = new GitPanel(ctx.cx);
  await panel.scan(ctx.cx);
  let tree = panel.render(ctx.cx);
  byId(tree, "git-pull").handlers.click({}, ctx.cx);
  assert.ok(await until(() => Boolean(panel.confirm)));
  tree = panel.render(ctx.cx);
  const q = texts(byId(tree, "git-confirm-question"));
  assert.match(q, /: Delivery is working in this repository or one of its worktrees\. Pull --ff-only anyway\?$/);
  assert.equal(texts(byId(tree, "git-confirm-yes")), "Pull anyway");
  assert.equal(texts(byId(tree, "git-confirm-no")), "Cancel");
  // Cancel: nothing is pulled.
  byId(tree, "git-confirm-no").handlers.click({}, ctx.cx);
  assert.equal(panel.confirm, null);
  assert.equal(existsSync(join(repo, "b.txt")), false, "cancel pulled nothing");
  // Again, and yes this time.
  tree = panel.render(ctx.cx);
  byId(tree, "git-pull").handlers.click({}, ctx.cx);
  assert.ok(await until(() => Boolean(panel.confirm)));
  tree = panel.render(ctx.cx);
  byId(tree, "git-confirm-yes").handlers.click({}, ctx.cx);
  assert.ok(await until(() => panel.writeDone?.sentence?.includes("Pulled with a fast-forward") && !panel.busy));
  assert.equal(readFileSync(join(repo, "b.txt"), "utf8"), "from other\n");
});

test("Pull with no upstream says so plainly in the panel and runs no git write", async () => {
  light();
  const repo = newRepo("no upstream");
  commit(repo, [["a.txt", "one\n"]], "base");
  const { state, ctx } = world({ repo });
  const panel = new GitPanel(ctx.cx);
  await panel.scan(ctx.cx);
  state.execCalls.length = 0;
  const tree = panel.render(ctx.cx);
  byId(tree, "git-pull").handlers.click({}, ctx.cx);
  await ctx.settle();
  const after = panel.render(ctx.cx);
  assert.ok(panel.writeError.sentence.endsWith(": This branch has no upstream branch yet. Push it first, then pull."), panel.writeError.sentence);
  assert.match(panel.writeError.sentence, /^34 no upstream \(.+\): /, "the result names the repository and folder");
  assert.match(texts(byId(after, "git-write-error-text")), /no upstream branch yet/);
  assert.equal(state.execCalls.some(([, args]) => args.includes("pull")), false, "no pull was run");
});

// ------------------------------------------------------------------------------------------------ writing: branches
test("Branches tab: current first with last commit and ahead/behind, search, a local switch, and the branch list follows", async () => {
  light();
  const bare = bareRemote("branch ui");
  const repo = newRepo("branch ui");
  commit(repo, [["a.txt", "one\n"]], "first");
  git(repo, ["remote", "add", "origin", bare]);
  git(repo, ["push", "-q", "-u", "origin", "main"]);
  git(repo, ["checkout", "-q", "-b", "feat/x"]);
  commit(repo, [["b.txt", "two\n"]], "second");
  git(repo, ["push", "-q", "-u", "origin", "feat/x"]);
  git(repo, ["checkout", "-q", "main"]);
  commit(repo, [["c.txt", "three\n"]], "third");
  const { state, ctx } = world({ repo });
  const panel = new GitPanel(ctx.cx);
  await panel.scan(ctx.cx);
  let tree = panel.render(ctx.cx);
  byId(tree, "git-tab-branches").handlers.click({}, ctx.cx);
  assert.equal(panel.tab, "branches");
  tree = panel.render(ctx.cx);
  assert.ok(await until(() => Boolean(panel.branches)));
  tree = panel.render(ctx.cx);
  assert.equal(texts(byId(tree, "git-branches-local-head")), "Local branches · 2");
  assert.match(texts(byId(tree, "git-branches-remote-head")), /Remote branches · 2/);
  const row0 = byId(tree, "git-branch-local-0");
  assert.equal(texts(byId(row0, "git-branch-local-0-name")), "main", "the current branch comes first");
  assert.ok(byId(row0, "git-branch-local-0-current"), "marked Current");
  assert.match(texts(byId(row0, "git-branch-local-0-counts")), /1 ahead/);
  assert.match(texts(byId(row0, "git-branch-local-0-last")), /third ·/);
  assert.equal(texts(byId(row0, "git-branch-switch-local-0")), "Current", "the current branch cannot be switched to");
  assert.equal(byId(row0, "git-branch-switch-local-0").handlers.click, undefined);
  assert.equal(texts(byId(tree, "git-branch-local-1-name")), "feat/x");
  assert.equal(texts(byId(tree, "git-branch-switch-local-1")), "Switch");
  assert.match(texts(byId(tree, "git-branch-remote-0-name")), /origin\//);
  assert.ok(byId(tree, "git-branch-remote-0-local-exists"), "a remote branch with a local branch of that name says so");
  // Search filters local and remote branches.
  panel.branchSearch.set_value("feat");
  tree = panel.render(ctx.cx);
  assert.equal(byId(tree, "git-branch-local-0-name") && texts(byId(tree, "git-branch-local-0-name")), "feat/x");
  assert.equal(byId(tree, "git-branch-local-1"), null);
  assert.equal(texts(byId(tree, "git-branch-remote-0-name")), "origin/feat/x");
  panel.branchSearch.set_value("zzzz");
  tree = panel.render(ctx.cx);
  assert.equal(texts(byId(tree, "git-branches-none")), "No branches match.");
  panel.branchSearch.set_value("");
  tree = panel.render(ctx.cx);
  // Switch to feat/x: no worker about, so no question.
  byId(tree, "git-branch-switch-local-1").handlers.click({}, ctx.cx);
  assert.ok(await until(() => panel.writeDone?.sentence?.endsWith(": Switched to feat/x.") && !panel.busy));
  assert.ok(await until(() => panel.repo?.branch === "feat/x"));
  // The list reloads after the scan: feat/x is now first and current.
  tree = panel.render(ctx.cx);
  assert.ok(await until(() => panel.branches?.locals?.[0]?.name === "feat/x" && panel.branches.locals[0].current));
  tree = panel.render(ctx.cx);
  assert.equal(texts(byId(tree, "git-branch-local-0-name")), "feat/x");
  assert.ok(byId(tree, "git-branch-local-0-current"));
  assert.equal(texts(byId(tree, "git-branch-local-1-name")), "main");
  assert.equal(typeof byId(tree, "git-branch-switch-local-1").handlers.click, "function");
});

test("Branches: remote switch asks first, a branch in another worktree says where, a worker there is named, and a dirty switch offers Stash changes", async () => {
  light();
  const bare = bareRemote("branch ask");
  const repo = newRepo("branch ask");
  commit(repo, [["a.txt", "one\n"]], "first");
  git(repo, ["remote", "add", "origin", bare]);
  git(repo, ["push", "-q", "-u", "origin", "main"]);
  const other = cloneOf(bare, "branch other ui");
  git(other, ["checkout", "-q", "-b", "remote-only"]);
  commit(other, [["r.txt", "remote\n"]], "remote commit");
  git(other, ["push", "-q", "-u", "origin", "remote-only"]);
  await panelFetch(repo);
  const wt = join(root, `${++n} wt ui`);
  git(repo, ["worktree", "add", "-q", "-b", "wt-only", wt]);
  const { state, ctx } = world({ repo });
  const panel = new GitPanel(ctx.cx);
  await panel.scan(ctx.cx);
  let tree = panel.render(ctx.cx);
  byId(tree, "git-tab-branches").handlers.click({}, ctx.cx);
  tree = panel.render(ctx.cx);
  assert.ok(await until(() => Boolean(panel.branches)));
  tree = panel.render(ctx.cx);
  // Remote branch with no local branch: Switch asks with the new tracking branch named.
  const remoteIndex = panel.branches.remotes.findIndex((b) => b.name === "origin/remote-only");
  assert.ok(remoteIndex >= 0);
  const rsw = byId(tree, `git-branch-switch-remote-${remoteIndex}`);
  assert.equal(texts(rsw), "Switch");
  assert.match(rsw.attrs.tooltip, /new local branch remote-only, tracking origin\/remote-only/);
  rsw.handlers.click({}, ctx.cx);
  assert.ok(await until(() => Boolean(panel.confirm)));
  tree = panel.render(ctx.cx);
  assert.match(texts(byId(tree, "git-confirm-question")), /: Switch to a new local branch remote-only, tracking origin\/remote-only\?$/);
  assert.equal(texts(byId(tree, "git-confirm-yes")), "Create and switch");
  byId(tree, "git-confirm-yes").handlers.click({}, ctx.cx);
  assert.ok(await until(() => panel.writeDone?.sentence?.includes("tracking origin/remote-only") && !panel.busy));
  assert.ok(await until(() => panel.repo?.branch === "remote-only"));
  assert.equal(git(repo, ["config", "--get", "branch.remote-only.merge"]).trim(), "refs/heads/remote-only");
  // Refresh the list; the branch in another worktree says where and cannot be switched to from here.
  await panel.scan(ctx.cx, { force: true });
  tree = panel.render(ctx.cx);
  assert.ok(await until(() => panel.branches && panel.branches.locals.some((b) => b.name === "wt-only")));
  tree = panel.render(ctx.cx);
  const wtIndex = panel.branches.locals.findIndex((b) => b.name === "wt-only");
  const wtRow = byId(tree, `git-branch-local-${wtIndex}`);
  assert.match(texts(byId(wtRow, `git-branch-local-${wtIndex}-worktree`)), /In another worktree: /);
  const wtBtn = byId(wtRow, `git-branch-switch-local-${wtIndex}`);
  assert.equal(wtBtn.handlers.click, undefined, "a branch open in another worktree cannot be switched to here");
  assert.ok(hasPath(wtBtn.attrs.tooltip, wt), "the tooltip says where");
  // A worker in the other worktree is named and asked before switching to main.
  state.spaces[0].tabs.push({ id: "t2", active: false, named: true, name: "Delivery", status: null });
  state.panes.push({ pane: "p2", tab: "t2", terminal: "term2", cwd: wt, focused: false });
  state.agents = [{ pane: "p2", address: "term2", tab: "t2", tab_name: "Delivery", space: "s1", space_name: "work" }];
  const mainIndex = panel.branches.locals.findIndex((b) => b.name === "main");
  tree = panel.render(ctx.cx);
  byId(tree, `git-branch-switch-local-${mainIndex}`).handlers.click({}, ctx.cx);
  assert.ok(await until(() => Boolean(panel.confirm)));
  tree = panel.render(ctx.cx);
  assert.match(texts(byId(tree, "git-confirm-question")), /: Delivery is working in this repository or one of its worktrees\. Switch to main anyway\?$/);
  assert.equal(texts(byId(tree, "git-confirm-yes")), "Switch anyway");
  byId(tree, "git-confirm-no").handlers.click({}, ctx.cx);
  assert.equal(panel.repo.branch, "remote-only", "cancel switches nothing");
  // Dirty switch: git refuses in plain words and the error offers Stash changes, which opens the Stashes tab.
  write(repo, "r.txt", "dirty\n");
  tree = panel.render(ctx.cx);
  byId(tree, `git-branch-switch-local-${mainIndex}`).handlers.click({}, ctx.cx);
  assert.ok(await until(() => Boolean(panel.confirm)));
  tree = panel.render(ctx.cx);
  byId(tree, "git-confirm-yes").handlers.click({}, ctx.cx);
  assert.ok(await until(() => Boolean(panel.writeError) && !panel.busy));
  assert.match(panel.writeError.sentence, /uncommitted changes would be overwritten/i);
  assert.equal(panel.repo.branch, "remote-only");
  tree = panel.render(ctx.cx);
  assert.equal(texts(byId(tree, "git-write-stash")), "Stash changes");
  byId(tree, "git-write-stash").handlers.click({}, ctx.cx);
  assert.equal(panel.tab, "stashes", "Stash changes opens the Stashes tab");
  assert.ok(byId(panel.render(ctx.cx), "git-stashes"));
});

// ------------------------------------------------------------------------------------------------ writing: stashes
test("Stashes tab: Stash changes with message and untracked, the list, a stash's files and changes, and Pop", async () => {
  light();
  const repo = newRepo("stash ui");
  commit(repo, [["a.txt", "one\n"]], "base");
  write(repo, "a.txt", "one\nchange\n");
  write(repo, "untracked.txt", "new file\n");
  const { ctx } = world({ repo });
  const panel = new GitPanel(ctx.cx);
  await panel.scan(ctx.cx);
  let tree = panel.render(ctx.cx);
  byId(tree, "git-tab-stashes").handlers.click({}, ctx.cx);
  assert.equal(panel.tab, "stashes");
  tree = panel.render(ctx.cx);
  assert.ok(await until(() => Boolean(panel.stashes)));
  tree = panel.render(ctx.cx);
  assert.equal(texts(byId(tree, "git-stashes-none")), "No stashes.");
  assert.ok(byId(tree, "git-stash-message"));
  assert.equal(byId(tree, "git-stash-untracked").attrs.accessibility_label, "Include untracked files: on", "untracked included at first");
  assert.equal(texts(byId(tree, "git-stash-push")), "Stash changes");
  // Stash with a message, untracked included.
  panel.stashMessage.set_value("before switch");
  byId(tree, "git-stash-push").handlers.click({}, ctx.cx);
  assert.ok(await until(() => panel.writeDone?.sentence?.endsWith(": Stashed your changes, untracked files included.") && !panel.busy));
  assert.equal(existsSync(join(repo, "untracked.txt")), false, "untracked file went into the stash");
  tree = panel.render(ctx.cx);
  assert.ok(await until(() => panel.stashes?.length === 1));
  tree = panel.render(ctx.cx);
  assert.equal(texts(byId(tree, "git-stash-0-message")), "before switch");
  assert.match(texts(byId(tree, "git-stash-0-meta")), /^On main · .* · 2 files$/);
  assert.ok(byId(tree, "git-stash-pop-0"));
  assert.equal(panel.stashMessage.value(), "", "the message box is cleared after stashing");
  // Choose the stash: its files as for a commit, the untracked one marked.
  byId(tree, "git-stash-0").handlers.click({}, ctx.cx);
  assert.ok(await until(() => panel.stashSelected && panel.stashFiles && !panel.stashFilesLoading));
  tree = panel.render(ctx.cx);
  assert.equal(texts(byId(tree, "git-stash-title")), "before switch");
  assert.match(texts(byId(tree, "git-stash-sub")), /^On main · /);
  assert.equal(texts(byId(tree, "git-stash-total")), "2 files +2 −0");
  assert.match(texts(byId(tree, "git-stash-file-0")), /a\.txt/);
  assert.match(texts(byId(tree, "git-stash-file-1")), /untracked\.txt/);
  // A file's changes: the untracked file as an added file.
  byId(tree, "git-stash-file-1").handlers.click({}, ctx.cx);
  assert.ok(await until(() => panel.stashFile && panel.stashFileState && !panel.stashFileState.loading));
  tree = panel.render(ctx.cx);
  assert.equal(texts(byId(tree, "git-file-title")), "untracked.txt");
  assert.equal(texts(byId(tree, "git-file-kind")), "Added");
  assert.equal(texts(byId(tree, "git-file-untracked")), "Untracked");
  assert.equal(texts(byId(tree, "git-file-count")), "2 / 2");
  assert.equal(texts(byId(tree, "git-diff-headline")), "A new file");
  assert.match(texts(byList(tree)), /new file/);
  assert.equal(byId(tree, "git-back").attrs.tooltip, "Back to the stash's files");
  // Back to the stash's files, then to the list.
  byId(tree, "git-back").handlers.click({}, ctx.cx);
  assert.equal(panel.stashFile, null);
  tree = panel.render(ctx.cx);
  assert.ok(byId(tree, "git-stash-title"), "back to the stash's files");
  byId(tree, "git-stash-back-to-list").handlers.click({}, ctx.cx);
  assert.equal(panel.stashSelected, null);
  tree = panel.render(ctx.cx);
  assert.ok(byId(tree, "git-stash-0"));
  // Pop from the list: the changes come back and the list empties.
  byId(tree, "git-stash-pop-0").handlers.click({}, ctx.cx);
  assert.ok(await until(() => panel.writeDone?.sentence?.endsWith(": Popped the stash.") && !panel.busy));
  assert.equal(readFileSync(join(repo, "a.txt"), "utf8"), "one\nchange\n");
  assert.equal(readFileSync(join(repo, "untracked.txt"), "utf8"), "new file\n");
  tree = panel.render(ctx.cx);
  assert.ok(await until(() => panel.stashes?.length === 0));
  tree = panel.render(ctx.cx);
  assert.equal(texts(byId(tree, "git-stashes-none")), "No stashes.");
});

test("Stashes: untracked off, a worker named and asked before stashing and popping, a conflict lists its files and keeps the stash", async () => {
  light();
  const repo = newRepo("stash ask");
  commit(repo, [["a.txt", "base\n"]], "base");
  write(repo, "a.txt", "changed\n");
  write(repo, "left.txt", "left\n");
  const wt = join(root, `${++n} stash wt`);
  git(repo, ["worktree", "add", "-q", "-b", "wt-stash", wt]);
  const { state, ctx } = world({ repo });
  state.spaces[0].tabs.push({ id: "t2", active: false, named: true, name: "Delivery", status: null });
  state.panes.push({ pane: "p2", tab: "t2", terminal: "term2", cwd: wt, focused: false });
  state.agents = [{ pane: "p2", address: "term2", tab: "t2", tab_name: "Delivery", space: "s1", space_name: "work" }];
  const panel = new GitPanel(ctx.cx);
  await panel.scan(ctx.cx);
  let tree = panel.render(ctx.cx);
  byId(tree, "git-tab-stashes").handlers.click({}, ctx.cx);
  tree = panel.render(ctx.cx);
  assert.ok(await until(() => Boolean(panel.stashes)));
  tree = panel.render(ctx.cx);
  // The untracked box is a visible checkbox, on at first, and can be switched off.
  assert.equal(byId(tree, "git-stash-untracked").attrs.accessibility_label, "Include untracked files: on");
  byId(tree, "git-stash-untracked").handlers.click({}, ctx.cx);
  tree = panel.render(ctx.cx);
  assert.equal(byId(tree, "git-stash-untracked").attrs.accessibility_label, "Include untracked files: off");
  // Stash changes asks first because Delivery is working in a worktree of this repository.
  byId(tree, "git-stash-push").handlers.click({}, ctx.cx);
  assert.ok(await until(() => Boolean(panel.confirm)));
  tree = panel.render(ctx.cx);
  assert.match(texts(byId(tree, "git-confirm-question")), /: Delivery is working in this repository or one of its worktrees\. Stash changes anyway\?$/);
  assert.equal(texts(byId(tree, "git-confirm-yes")), "Stash anyway");
  byId(tree, "git-confirm-no").handlers.click({}, ctx.cx);
  assert.equal(panel.confirm, null);
  assert.equal(readFileSync(join(repo, "a.txt"), "utf8"), "changed\n", "cancel stashed nothing");
  byId(panel.render(ctx.cx), "git-stash-push").handlers.click({}, ctx.cx);
  assert.ok(await until(() => Boolean(panel.confirm)));
  tree = panel.render(ctx.cx);
  byId(tree, "git-confirm-yes").handlers.click({}, ctx.cx);
  assert.ok(await until(() => panel.writeDone?.sentence?.endsWith(": Stashed your changes.") && !panel.busy));
  assert.equal(existsSync(join(repo, "left.txt")), true, "the untracked file was not stashed when the box was off");
  tree = panel.render(ctx.cx);
  assert.ok(await until(() => panel.stashes?.length === 1));
  tree = panel.render(ctx.cx);
  assert.match(texts(byId(tree, "git-stash-0-meta")), / · 1 file$/);
  // Pop asks too, naming Delivery; yes pops it.
  byId(tree, "git-stash-pop-0").handlers.click({}, ctx.cx);
  assert.ok(await until(() => Boolean(panel.confirm)));
  tree = panel.render(ctx.cx);
  assert.match(texts(byId(tree, "git-confirm-question")), /: Delivery is working in this repository or one of its worktrees\. Pop the stash anyway\?$/);
  assert.equal(texts(byId(tree, "git-confirm-yes")), "Pop anyway");
  byId(tree, "git-confirm-yes").handlers.click({}, ctx.cx);
  assert.ok(await until(() => panel.writeDone?.sentence?.endsWith(": Popped the stash.") && !panel.busy));
  assert.equal(readFileSync(join(repo, "a.txt"), "utf8"), "changed\n");
  // Conflict: the stash is kept and the conflicted file is named in the sentence.
  const repo2 = newRepo("stash conflict ui");
  commit(repo2, [["a.txt", "base\n"]], "base");
  write(repo2, "a.txt", "stashed\n");
  git(repo2, ["stash", "push", "-q", "-m", "conflict"]);
  commit(repo2, [["a.txt", "current\n"]], "current");
  const w2 = world({ repo: repo2 });
  const p2 = new GitPanel(w2.ctx.cx);
  await p2.scan(w2.ctx.cx);
  let t2 = p2.render(w2.ctx.cx);
  byId(t2, "git-tab-stashes").handlers.click({}, w2.ctx.cx);
  t2 = p2.render(w2.ctx.cx);
  assert.ok(await until(() => p2.stashes?.length === 1));
  t2 = p2.render(w2.ctx.cx);
  byId(t2, "git-stash-pop-0").handlers.click({}, w2.ctx.cx);
  assert.ok(await until(() => Boolean(p2.writeError) && !p2.busy));
  assert.equal(p2.writeError.kind, "conflict");
  assert.match(p2.writeError.sentence, /stash was kept/i);
  assert.match(p2.writeError.sentence, /a\.txt/);
  t2 = p2.render(w2.ctx.cx);
  assert.match(texts(byId(t2, "git-write-error-text")), /Conflicts in a\.txt/);
  assert.equal(p2.stashes?.[0]?.hash?.length > 0, true, "the stash is still listed");
  assert.equal(git(repo2, ["stash", "list"]).trim().split("\n").length, 1, "the stash was kept in git");
});

// ------------------------------------------------------------------------------------------------ review fixes M2, M5, nits
test("a question belongs to one repository: cleared on repo, worker, branch and tab changes, named with repo and folder, identity checked at yes", async () => {
  light();
  const bareA = bareRemote("alpha remote");
  const a = newRepo("alpha", { remote: "git@github.com:example/alpha-repo.git" });
  commit(a, [["a.txt", "a\n"]], "alpha one");
  git(a, ["config", "remote.origin.pushurl", bareA]);
  git(a, ["push", "-q", "-u", "origin", "main"]);
  commit(a, [["b.txt", "b\n"]], "alpha two");
  const bareB = bareRemote("beta remote");
  const b = newRepo("beta", { remote: "git@github.com:example/beta-repo.git" });
  commit(b, [["c.txt", "c\n"]], "beta one");
  git(b, ["config", "remote.origin.pushurl", bareB]);
  git(b, ["push", "-q", "-u", "origin", "main"]);
  commit(b, [["d.txt", "d\n"]], "beta two");
  const { state, ctx } = world({ repos: [a, b] });
  const panel = new GitPanel(ctx.cx);
  await panel.scan(ctx.cx);
  let tree = panel.render(ctx.cx);
  // Push question for alpha: names the repository and its folder.
  byId(tree, "git-push").handlers.click({}, ctx.cx);
  assert.ok(await until(() => Boolean(panel.confirm)));
  tree = panel.render(ctx.cx);
  assert.match(texts(byId(tree, "git-confirm-question")), /^alpha-repo \(.*alpha\): Push branch main to remote origin's branch main\? 1 commit will be pushed\.$/);
  // Picking beta in the chooser clears the question and any result for alpha.
  panel.writeDone = { sentence: "alpha result" };
  byId(tree, "git-repo-choice-1").handlers.click({}, ctx.cx);
  assert.ok(await until(() => panel.repo?.repoName === "beta-repo" && !panel.scanning));
  assert.equal(panel.confirm, null, "the alpha question does not follow to beta");
  assert.equal(panel.writeError, null); assert.equal(panel.writeDone, null, "old results are cleared too");
  tree = panel.render(ctx.cx);
  assert.equal(byId(tree, "git-confirm"), null);
  // Beta push question: names beta and its folder; changing the branch clears it.
  byId(tree, "git-push").handlers.click({}, ctx.cx);
  assert.ok(await until(() => Boolean(panel.confirm)));
  tree = panel.render(ctx.cx);
  assert.match(texts(byId(tree, "git-confirm-question")), /^beta-repo \(.*beta\): Push branch main/);
  git(b, ["checkout", "-q", "-b", "other"]);
  await panel.scan(ctx.cx, { force: true });
  tree = panel.render(ctx.cx);
  assert.equal(panel.confirm, null, "a branch change clears the question");
  // Tab change clears a question too.
  commit(b, [["e.txt", "e\n"]], "beta three");
  await panel.scan(ctx.cx, { force: true });
  tree = panel.render(ctx.cx);
  byId(tree, "git-push").handlers.click({}, ctx.cx);
  assert.ok(await until(() => Boolean(panel.confirm)));
  tree = panel.render(ctx.cx);
  byId(tree, "git-tab-branches").handlers.click({}, ctx.cx);
  assert.equal(panel.confirm, null, "changing the tab clears the question");
  // Worker switch clears a question.
  tree = panel.render(ctx.cx);
  byId(tree, "git-tab-graph").handlers.click({}, ctx.cx);
  tree = panel.render(ctx.cx);
  byId(tree, "git-push").handlers.click({}, ctx.cx);
  assert.ok(await until(() => Boolean(panel.confirm)));
  focusPane(state, 1);
  tree = panel.render(ctx.cx);
  assert.equal(panel.confirm, null, "changing worker clears the question");
  // The identity is compared again at yes: if the shown repository changed behind the question, nothing is done.
  await panel.scan(ctx.cx, { force: true });
  tree = panel.render(ctx.cx);
  byId(tree, "git-push").handlers.click({}, ctx.cx);
  assert.ok(await until(() => Boolean(panel.confirm)));
  const before = git(bareA, ["rev-parse", "main"]).trim();
  panel.repo = { ...panel.repo, folder: a, repoName: "alpha-repo", branch: "main" };
  tree = panel.render(ctx.cx);
  byId(tree, "git-confirm-yes").handlers.click({}, ctx.cx);
  await ctx.settle();
  assert.equal(panel.confirm, null);
  assert.match(panel.writeError.sentence, /That question was for another repository or branch; nothing was done/);
  assert.equal(git(bareA, ["rev-parse", "main"]).trim(), before, "alpha was not pushed from beta's screen");
  assert.equal(panel.busy, null);
});

test("each panel's commands use that caller's own timer: a closed panel or its dead timer does not affect another", async () => {
  light();
  const a = newRepo("timer panel a"); commit(a, [["a.txt", "a\n"]], "one");
  const b = newRepo("timer panel b"); commit(b, [["b.txt", "b\n"]], "one");
  const wa = world({ repo: a }), wb = world({ repo: b });
  const asks = { a: 0, b: 0 };
  const wrap = (w, k) => {
    const t = w.ctx.cx.timer;
    w.ctx.cx.timer = { after(ms, fn) { if (ms >= 15000) asks[k]++; return t.after(ms, fn); }, every(ms, fn) { return t.every(ms, fn); } };
  };
  wrap(wa, "a"); wrap(wb, "b");
  const pa = new GitPanel(wa.ctx.cx), pb = new GitPanel(wb.ctx.cx);
  await pa.scan(wa.ctx.cx);
  assert.ok(asks.a > 0, "panel A asked its own timer for the exec upper limit");
  assert.equal(asks.b, 0, "panel B's timer was not used for panel A's reads");
  pa.close();
  await pb.scan(wb.ctx.cx);
  assert.ok(asks.b > 0, "panel B asks its own timer after panel A closed");
  assert.ok(pb.repo?.folder, "panel B read its repository");
  const beforeA = asks.a;
  await pb.scan(wb.ctx.cx, { force: true });
  assert.equal(asks.a, beforeA, "no read of panel B used panel A's timer");
  // A dead cx timer throws when asked: nothing throws out of a read and B keeps working (Node falls back to setTimeout).
  wb.ctx.cx.timer = { after() { throw new Error("dead cx"); }, every() { return { cancel() {} }; } };
  await pb.scan(wb.ctx.cx, { force: true });
  assert.ok(pb.repo?.folder, "a dead timer never throws out of a read nor leaves the panel unreadable");
});

test("after a time limit the panel says Still running with the time, has no Stop button, and keeps a timeout card with Check again", async () => {
  light();
  const repo = newRepo("timeout card");
  commit(repo, [["a.txt", "a\n"]], "one");
  const { ctx } = world({ repo });
  const panel = new GitPanel(ctx.cx);
  await panel.scan(ctx.cx);
  // Busy for 12 s: the Still running card shows the time; the panel stays readable; no Stop button anywhere.
  panel.busy = { what: "switch", worker: panel.workerKey, folder: panel.repo.folder, since: Date.now() - 12_000 };
  let tree = panel.render(ctx.cx);
  const still = byId(tree, "git-write-still-text");
  assert.ok(still, "a Still running card after 10 s");
  assert.match(texts(still), /Still running: Switch — 1[0-9] s\./, "names what and the time");
  assert.match(texts(still), /keep reading the panel/i);
  assert.equal(byId(tree, "git-row-0") !== null, true, "the graph stays readable");
  const stopNode = []; walk(tree, (n) => { if (/\bstop\b/i.test(n.text ?? "") || /\bstop\b/i.test(n.attrs?.accessibility_label ?? "")) stopNode.push(n.elId ?? n.text); });
  assert.deepEqual(stopNode, [], "no Stop button for a folder-changing write");
  assert.equal(byId(tree, "git-fetch").handlers.click, undefined, "writes stay locked");
  // At 9 s it is not shown yet.
  panel.busy.since = Date.now() - 9_000;
  tree = panel.render(ctx.cx);
  assert.equal(byId(tree, "git-write-still"), null);
  panel.busy = null;
  // Make a real timeout record in this repository (runWrite with a timeout result).
  const folder = panel.repo.folder;
  const timed = await gitMod.runWrite(folder, { what: "fetch" }, async () => ({ ok: false, kind: "timeout", sentence: "Git took too long", detail: "host words" }));
  assert.equal(timed.kind, "timeout");
  tree = panel.render(ctx.cx);
  assert.ok(byId(tree, "git-write-timeout"), "the timeout card is shown");
  let txt = texts(byId(tree, "git-write-timeout-text"));
  assert.match(txt, /^\d+ timeout card \(.+\): Git took too long; Meoworc stopped waiting/);
  assert.match(txt, /No lock file is left/);
  assert.match(txt, /Check again/);
  assert.equal(byId(tree, "git-fetch").handlers.click, undefined, "writes locked after the timeout");
  // Details shows the host's words.
  byId(tree, "git-write-timeout-details").handlers.click({}, ctx.cx);
  tree = panel.render(ctx.cx);
  assert.equal(texts(byId(tree, "git-write-timeout-detail")), "host words");
  assert.equal(byId(tree, "git-write-unlock"), null, "Unlock anyway is for a push waiting on its remote");
  // A lock left behind is named with its path, keeps the panel locked and is never removed by Meoworc.
  const lock = join(folder, ".git", "index.lock");
  writeFileSync(lock, "");
  const beforeCheck = ctx.cx.notifies ?? 0;
  byId(tree, "git-write-recheck").handlers.click({}, ctx.cx);
  await ctx.settle();
  assert.ok(await until(() => (ctx.cx.notifies ?? 0) > beforeCheck, 10000), "Check again ended");
  tree = panel.render(ctx.cx);
  txt = texts(byId(tree, "git-write-timeout-text"));
  assert.match(txt, /Lock file still left:/);
  assert.ok(hasPath(txt, lock), "names the lock path");
  assert.equal(existsSync(lock), true, "never removes a lock itself");
  assert.equal(byId(tree, "git-fetch").handlers.click, undefined, "still locked");
  // Removing the lock in the terminal and pressing Check again unlocks, with a result naming repo and folder.
  rmSync(lock);
  byId(tree, "git-write-recheck").handlers.click({}, ctx.cx);
  assert.ok(await until(() => panel.writeDone?.sentence?.includes("Git looks clear") && !panel.busy));
  await ctx.settle();
  tree = panel.render(ctx.cx);
  assert.equal(byId(tree, "git-write-timeout"), null, "the timeout card goes when the check clears it");
  assert.match(texts(byId(tree, "git-write-done-text")), /^\d+ timeout card \(.+\): Git looks clear/);
  assert.match(texts(byId(tree, "git-write-done-text")), /may still be running — check git status/);
  assert.equal(typeof byId(tree, "git-fetch").handlers.click, "function", "writes unlock after the check");
});

test("bare repositories offer no Fetch/Pull/Push; an agent whose folder is not known is named, another machine's is not", async () => {
  light();
  // A bare repository: no working tree, so no write buttons.
  const bare = join(root, `${++n} real bare.git`);
  git(root, ["init", "-q", "--bare", "-b", "main", bare]);
  const wb = world({ repo: bare });
  const pb = new GitPanel(wb.ctx.cx);
  await pb.scan(wb.ctx.cx);
  const tb = pb.render(wb.ctx.cx);
  assert.equal(byId(tb, "git-fetch"), null);
  assert.equal(byId(tb, "git-pull"), null);
  assert.equal(byId(tb, "git-push"), null);
  assert.ok(byId(tb, "git-bare-note"), "the bare note is there");
  // A worker in a pane whose folder is not known yet is named and asked before pulling.
  const bareRemoteDir = bareRemote("unknown agent remote");
  const repo = newRepo("unknown agent");
  commit(repo, [["a.txt", "a\n"]], "base");
  git(repo, ["remote", "add", "origin", bareRemoteDir]);
  git(repo, ["push", "-q", "-u", "origin", "main"]);
  const other = cloneOf(bareRemoteDir, "unknown agent other");
  commit(other, [["b.txt", "b\n"]], "remote work");
  git(other, ["push", "-q"]);
  const { state, ctx } = world({ repo });
  state.spaces[0].tabs.push({ id: "t2", active: false, named: true, name: "Delivery", status: null });
  state.panes.push({ pane: "p2", tab: "t2", terminal: "term2", cwd: null, focused: false });
  // Another machine's agent with the same path spelling must not be asked.
  state.spaces.push({ id: "s2", name: "remote", active: false, machine: "vps", folder: repo, tabs: [{ id: "t3", active: true, named: true, name: "Remote", status: null }] });
  state.panes.push({ pane: "p3", tab: "t3", terminal: "term3", cwd: repo, focused: false });
  state.agents = [
    { pane: "p2", address: "term2", tab: "t2", tab_name: "Delivery", space: "s1", space_name: "web-shop" },
    { pane: "p3", address: "term3", tab: "t3", tab_name: "Remote", space: "s2", space_name: "remote" },
  ];
  const panel = new GitPanel(ctx.cx);
  await panel.scan(ctx.cx);
  let tree = panel.render(ctx.cx);
  byId(tree, "git-pull").handlers.click({}, ctx.cx);
  assert.ok(await until(() => Boolean(panel.confirm)));
  tree = panel.render(ctx.cx);
  const q = texts(byId(tree, "git-confirm-question"));
  assert.match(q, /^.+unknown agent remote \(.+\): Delivery has no folder known yet and may be working in this repository\. Pull --ff-only anyway\?$/);
  assert.equal(q.includes("Remote"), false, "an agent on another machine with the same path is not taken for one here");
  byId(tree, "git-confirm-no").handlers.click({}, ctx.cx);
});

test("after a timed-out push: Check again reads the remote, stays locked until it has the branch, Unlock anyway unlocks honestly", async () => {
  light();
  const repo = newRepo("push timeout card");
  commit(repo, [["a.txt", "a\n"]], "one");
  const { state, ctx } = world({ repo });
  const panel = new GitPanel(ctx.cx);
  await panel.scan(ctx.cx);
  const folder = panel.repo.folder;
  const head = (await gitMod.probe(folder)).head;
  await gitMod.runWrite(folder, { what: "push" }, async () => ({
    ok: false, kind: "timeout", sentence: "Git took too long", detail: "host words",
    timeoutContext: { push: { remote: "origin", remoteBranch: "main", head, branch: "main" } },
  }));
  let tree = panel.render(ctx.cx);
  let txt = texts(byId(tree, "git-write-timeout-text"));
  assert.match(txt, /stay locked until the remote has the branch, or you press Unlock anyway/i);
  assert.equal(texts(byId(tree, "git-write-unlock")), "Unlock anyway");
  assert.equal(byId(tree, "git-fetch").handlers.click, undefined, "locked while the push waits");
  // Check again reads the remote each time (no remote origin here: not known yet) and stays locked.
  const lsCount = () => (state.execCalls ?? []).filter(([, args]) => args.includes("ls-remote")).length;
  const beforeLs = lsCount();
  assert.ok(beforeLs >= 1, "the timeout report read the remote once");
  byId(tree, "git-write-recheck").handlers.click({}, ctx.cx);
  await ctx.settle(); await new Promise((r) => setTimeout(r, 400));
  tree = panel.render(ctx.cx);
  assert.ok(byId(tree, "git-write-timeout"), "still locked while the remote has not shown the branch");
  assert.match(texts(byId(tree, "git-write-timeout-text")), /not yet known|has not shown the branch|not on origin/i);
  assert.equal(lsCount(), beforeLs + 1, "Check again read the remote again");
  byId(tree, "git-write-recheck").handlers.click({}, ctx.cx);
  await ctx.settle(); await new Promise((r) => setTimeout(r, 400));
  tree = panel.render(ctx.cx);
  assert.equal(lsCount(), beforeLs + 2, "every Check again reads the remote");
  assert.equal(byId(tree, "git-actions") !== null, true);
  // Unlock anyway: honest wording; card goes; writes unlock.
  byId(tree, "git-write-unlock").handlers.click({}, ctx.cx);
  assert.ok(await until(() => panel.writeDone?.sentence?.includes("Unlocked anyway before the remote showed the branch") && !panel.busy));
  await ctx.settle();
  tree = panel.render(ctx.cx);
  assert.equal(byId(tree, "git-write-timeout"), null);
  assert.match(texts(byId(tree, "git-write-done-text")), /Unlocked anyway before the remote showed the branch/);
  assert.match(texts(byId(tree, "git-write-done-text")), /may still be running — check git status/);
  assert.equal(typeof byId(tree, "git-fetch").handlers.click, "function", "writes unlock after Unlock anyway");
});

test("a waiting question is keyed by the real repository root, not the folder spelling (symlink, subfolder, case)", async () => {
  light();
  const bare = bareRemote("spell remote");
  const repo = newRepo("spell", { remote: "git@github.com:example/spell-repo.git" });
  commit(repo, [["a.txt", "a\n"]], "one");
  git(repo, ["config", "remote.origin.pushurl", bare]);
  git(repo, ["push", "-q", "-u", "origin", "main"]);
  commit(repo, [["b.txt", "b\n"]], "two");
  const real = canon(repo);
  const sub = `${real}/src`; mkdirSync(sub, { recursive: true });
  const variants = [sub];
  const link = join(root, `${++n} link-spell`);
  try { symlinkSync(real, link, "dir"); variants.unshift(link); } catch { /* Windows without symlink rights */ }
  const upper = real.toUpperCase();
  if (upper !== real && existsSync(upper)) variants.push(upper);
  for (const shown of variants) {
    const { ctx } = world({ repo: shown });
    const panel = new GitPanel(ctx.cx);
    await panel.scan(ctx.cx);
    assert.ok(samePath(panel.repo.folder, real), `probe resolves ${shown} to the real root`);
    let tree = panel.render(ctx.cx);
    byId(tree, "git-push").handlers.click({}, ctx.cx);
    assert.ok(await until(() => Boolean(panel.confirm)));
    assert.ok(process.platform === "win32" ? panel.confirm.repoId.toLowerCase().includes(real.toLowerCase()) : panel.confirm.repoId.includes(real), "the question identity holds the real root");
    assert.equal(panel.confirm.repoId.includes(JSON.stringify(shown).slice(1, -1)), shown === real, "never the folder spelling");
    await panel.pickRepo(real, ctx.cx);
    assert.ok(panel.confirm, "the same repository under another spelling keeps the question");
    await panel.scan(ctx.cx, { force: true });
    assert.ok(panel.confirm, "still the same repository and branch");
    const other = newRepo("spell other", { remote: "git@github.com:example/other-repo.git" });
    commit(other, [["c.txt", "c\n"]], "one");
    panel.writeDone = { sentence: "old" };
    await panel.pickRepo(other, ctx.cx);
    assert.equal(panel.confirm, null, "another repository clears the question");
    assert.equal(panel.writeDone, null, "and the old result");
  }
});

test("a timed-out repository that vanishes clears its timeout card and entry on the next scan", async () => {
  light();
  const repo = newRepo("timeout vanished");
  commit(repo, [["a.txt", "a\n"]], "one");
  const { ctx } = world({ repo });
  const panel = new GitPanel(ctx.cx);
  await panel.scan(ctx.cx);
  const folder = panel.repo.folder;
  await gitMod.runWrite(folder, { what: "fetch" }, async () => ({ ok: false, kind: "timeout", sentence: "Git took too long", detail: "" }));
  let tree = panel.render(ctx.cx);
  assert.ok(byId(tree, "git-write-timeout"));
  rmSync(folder, { recursive: true, force: true });
  await panel.scan(ctx.cx, { force: true });
  await ctx.settle();
  assert.equal(gitMod.timedOutWrite(folder), null, "the entry of a vanished repository is gone");
  tree = panel.render(ctx.cx);
  assert.equal(byId(tree, "git-write-timeout"), null);
});

test("lock files of a repository outside home are checked through git; the mod fs refuses reads outside home", async () => {
  light();
  const repo = newRepo("outside home lock");
  commit(repo, [["a.txt", "a\n"]], "one");
  const { ctx } = world({ repo });
  const panel = new GitPanel(ctx.cx);
  await panel.scan(ctx.cx);
  const folder = panel.repo.folder;
  const lock = join(folder, ".git", "index.lock");
  writeFileSync(lock, "");
  await gitMod.runWrite(folder, { what: "switch" }, async () => ({ ok: false, kind: "timeout", sentence: "Git took too long", detail: "" }));
  let tree = panel.render(ctx.cx);
  let txt = texts(byId(tree, "git-write-timeout-text"));
  assert.ok(hasPath(txt, lock), "the stale lock outside home is named");
  assert.equal(/No lock file is left/.test(txt), false, "never says no lock while a lock is there");
  assert.equal(byId(tree, "git-write-unlock"), null, "locks could be checked; Unlock anyway is for a waiting push or an unreadable check");
  assert.equal(byId(tree, "git-fetch").handlers.click, undefined, "still locked");
  const beforeCheck = ctx.cx.notifies ?? 0;
  byId(tree, "git-write-recheck").handlers.click({}, ctx.cx);
  await ctx.settle();
  assert.ok(await until(() => (ctx.cx.notifies ?? 0) > beforeCheck, 10000), "Check again ended");
  tree = panel.render(ctx.cx);
  assert.ok(byId(tree, "git-write-timeout"), "Check again stays locked while the lock is there");
  assert.ok(hasPath(texts(byId(tree, "git-write-timeout-text")), lock));
  assert.equal(existsSync(lock), true, "Meoworc never removes the lock");
  rmSync(lock);
  byId(tree, "git-write-recheck").handlers.click({}, ctx.cx);
  assert.ok(await until(() => Boolean(panel.writeDone?.sentence?.includes("Git looks clear")), 10000), "Check again ended clear");
  await ctx.settle();
  tree = panel.render(ctx.cx);
  assert.equal(byId(tree, "git-write-timeout"), null);
  assert.match(texts(byId(tree, "git-write-done-text")), /Git looks clear/);
  assert.equal(typeof byId(tree, "git-fetch").handlers.click, "function", "writes unlock once the lock is gone");
});

test("lock files that cannot be read: could not be checked, stays locked with Check again and Unlock anyway", async () => {
  light();
  const repo = newRepo("unreadable locks");
  commit(repo, [["a.txt", "a\n"]], "one");
  const { ctx } = world({ repo });
  const panel = new GitPanel(ctx.cx);
  await panel.scan(ctx.cx);
  const folder = panel.repo.folder;
  __herdrState.readRefuse = (p) => /index\.lock$/.test(p);
  await gitMod.runWrite(folder, { what: "fetch" }, async () => ({ ok: false, kind: "timeout", sentence: "Git took too long", detail: "" }));
  let tree = panel.render(ctx.cx);
  let txt = texts(byId(tree, "git-write-timeout-text"));
  assert.match(txt, /Lock files could not be checked/);
  assert.equal(/No lock file is left/.test(txt), false, "never claims no lock when a path could not be read");
  assert.ok(byId(tree, "git-write-recheck"), "Check again is offered");
  assert.equal(texts(byId(tree, "git-write-unlock")), "Unlock anyway", "Unlock anyway is offered for an unreadable lock check");
  assert.equal(byId(tree, "git-fetch").handlers.click, undefined, "stays locked while lock files cannot be checked");
  const beforeCheck = ctx.cx.notifies ?? 0;
  byId(tree, "git-write-recheck").handlers.click({}, ctx.cx);
  await ctx.settle();
  assert.ok(await until(() => (ctx.cx.notifies ?? 0) > beforeCheck, 10000), "Check again ended");
  tree = panel.render(ctx.cx);
  assert.ok(byId(tree, "git-write-timeout"), "Check again stays locked while the path still cannot be read");
  txt = texts(byId(tree, "git-write-timeout-text"));
  assert.match(txt, /could not be checked/);
  assert.equal(/No lock file is left/.test(txt), false);
  __herdrState.readRefuse = null;
  byId(tree, "git-write-unlock").handlers.click({}, ctx.cx);
  assert.ok(await until(() => panel.writeDone?.sentence?.includes("Unlocked anyway before the lock files could be checked") && !panel.busy));
  await ctx.settle();
  tree = panel.render(ctx.cx);
  assert.equal(byId(tree, "git-write-timeout"), null);
  assert.match(texts(byId(tree, "git-write-done-text")), /may still be running — check git status/);
  assert.equal(typeof byId(tree, "git-fetch").handlers.click, "function", "writes unlock after Unlock anyway");
});
