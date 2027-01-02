// The Git panel's view: the head card, tabs, graph with lanes, detail card and changed files, and one file's
// changes, drawn over real temporary git repositories with small stand-ins for gpui-kit, gpui-base and herdr.
// Also: the keyboard, the calm rules (nothing read while hidden or inactive, one scan at a time, watchFolder),
// the detail card's drag, the wide and wrap switches, and contrast in light and dark pages.
import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const modsDir = fileURLToPath(new URL("../mods/meoworc/", import.meta.url));
const temp = mkdtempSync(join(tmpdir(), "bento git view "));
mkdirSync(join(temp, "mods/meoworc"), { recursive: true });
writeFileSync(join(temp, "package.json"), JSON.stringify({ type: "module" }));
for (const f of readdirSync(modsDir)) if (f.endsWith(".js")) copyFileSync(join(modsDir, f), join(temp, "mods/meoworc", f));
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
import { readFile } from "node:fs/promises";
let s = {};
export const __set = (next) => { s = next; };
export const __get = () => s;
export const appHome = () => "/app";
export const checking = () => s.checking === true;
export const exec = (command, args, options = {}) => {
  (s.execCalls ??= []).push([command, args, options]);
  return new Promise((resolve, reject) => {
    if (s.execThrow) { reject(new Error(s.execThrow)); return; }
    execFile(command, args, { cwd: options.cwd, timeout: options.timeout ?? 15000, maxBuffer: 16 * 1024 * 1024, encoding: "utf8", env: process.env }, (err, stdout, stderr) => {
      if (err && (typeof err.code === "string" || err.code == null)) { reject(new Error(err.message)); return; }
      resolve({ code: err ? (err.code ?? 1) : 0, stdout: stdout ?? "", stderr: stderr ?? "" });
    });
  });
};
export const readTextFile = async (p) => { try { return await readFile(p, "utf8"); } catch { return null; } };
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
export const agents = () => [];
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
const palette = await import(pathToFileURL(join(temp, "mods/meoworc/palette.js")));
const model = await import(pathToFileURL(join(temp, "mods/meoworc/git-model.js")));
const panelMod = await import(pathToFileURL(join(temp, "mods/meoworc/git-panel.js")));
const { GitPanel, LINES, PAGE, LANE_COLOURS, laneColour, diffColours } = panelMod;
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
const texts = (node) => { const out = []; walk(node, (n) => { if (n.text) out.push(n.text); }); return out.join(" "); };
const hasClass = (node, attr) => node.attrs && attr in node.attrs;

function world({ repo, repos = null, shown = true, active = true, checking = false } = {}) {
  const dirs = repos ?? (repo ? [repo] : []);
  const panes = dirs.map((cwd, i) => ({ pane: `p${i + 1}`, tab: `t${i + 1}`, terminal: `term${i + 1}`, cwd, focused: i === 0 }));
  const state = {
    checking, panelShown: shown, window: { platform: "macos", visible: true, active },
    spaces: [{ id: "s1", name: "work", active: true, machine: null, folder: dirs[0] ?? "/nowhere", tabs: dirs.map((_, i) => ({ id: `t${i + 1}`, active: i === 0 })) }],
    panes, focused: panes[0] ? { pane: "p1", terminal: "term1" } : null,
    runs: [], execCalls: [], settings: {},
  };
  herdr.__set(state);
  return { state, ctx: context() };
}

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
  assert.equal(texts(byId(tree, "git-tab-graph")), "Graph 2");
  assert.equal(texts(byId(tree, "git-tab-branches")), "Branches 1");
  assert.equal(texts(byId(tree, "git-tab-stashes")), "Stashes 0");
  assert.equal(byId(tree, "git-tab-branches").attrs.accessibility_label, "Branches, 1, not in this step");
  // Graph rows: uncommitted first (clean here), then both commits, with labels, avatars and painted lanes.
  const un = byId(tree, "git-uncommitted");
  assert.match(texts(un), /No uncommitted changes/);
  assert.ok(byId(tree, "git-open-changes-row") === null, "no Changes button on a clean row");
  const row0 = byId(tree, "git-row-0"), row1 = byId(tree, "git-row-1");
  assert.equal(texts(byId(row0, "git-title-0")), "raise the count");
  assert.equal(texts(byId(row1, "git-title-1")), "first commit");
  assert.match(texts(byId(row0, "git-labels")), /main/, "the branch label is on HEAD");
  assert.match(texts(byId(row1, "git-labels")), /v1\.0/, "the tag label is on the tagged commit");
  assert.ok(byId(row0, "git-head-ring"), "a ring marks HEAD");
  assert.ok(byId(row1, "git-head-ring") === null);
  let paths = 0, strokes = [];
  walk(row0, (x) => { if (x.tag === "path") { paths++; strokes.push([x.attrs.path?.width, x.attrs.colour]); } });
  assert.ok(paths >= 1, "the lanes are painted with paths");
  assert.equal(strokes.some(([w]) => w === 2), true);
  assert.ok(row0.labels.some((s) => s.includes("raise the count") && s.includes("Mia Example")), "the row has a screen-reader label");
  assert.match(texts(row0), /Mia Example/);
  assert.match(texts(row0), /days ago|h ago|min ago|now/);
  // Keyboard: down picks the first row here (the clean uncommitted row is skipped), Enter opens the commit.
  const rootEl = panel.render(ctx.cx);
  rootEl.handlers.keyDown({ key: "down" }, ctx.cx);
  assert.equal(panel.cursor, 1);
  rootEl.handlers.keyDown({ key: "enter" }, ctx.cx);
  assert.ok(await until(() => panel.selected?.hash === two && !panel.filesLoading));
  const d = panel.render(ctx.cx);
  assert.equal(texts(byId(d, "git-detail-subject")), "raise the count");
  assert.equal(texts(byId(d, "git-detail-id")), two.slice(0, 7));
  assert.match(texts(byId(d, "git-detail-meta")), /Mia Example <mia@example.com>/);
  assert.match(texts(byId(d, "git-detail-parents")), /Parents · /);
  assert.match(texts(byId(d, "git-detail-parents")), new RegExp(one.slice(0, 7)));
  assert.equal(texts(byId(d, "git-files-total")), "1 file +1 −1");
  const fileRow = byId(d, "git-file-0");
  assert.match(texts(fileRow), /app\.ts/);
  assert.match(texts(fileRow), /src/);
  assert.match(texts(fileRow), /\+1/);
  assert.match(texts(fileRow), /−1/);
  assert.ok(fileRow.attrs.tooltip === undefined && fileRow.labels.some((s) => s.includes("Modified")), "the kind in words reaches the screen reader");
  assert.equal(fileRow.kids[0].attrs.tooltip, "Modified", "the letter carries its word as a tooltip");
  // Copy the id.
  byId(d, "git-copy-id").handlers.click({}, ctx.cx);
  assert.deepEqual(ctx.cx.clipboard, [two]);
  // Choose the file: its changes show with hunk header, line numbers, signs and word marks.
  fileRow.handlers.click({}, ctx.cx);
  assert.ok(await until(() => panel.file && panel.fileState && !panel.fileState.loading));
  const ch = panel.render(ctx.cx);
  assert.equal(texts(byId(ch, "git-file-title")), "app.ts");
  assert.match(texts(byId(ch, "git-diff-add")), /\+1/);
  assert.match(texts(byId(ch, "git-diff-remove")), /−1/);
  const diffList = byId(ch, "git-diff-rows");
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
  assert.match(texts(byId(ch, "git-diff-rows")), /TWO/);
  // Next file (the unstaged one) with the arrow key, then the untracked one.
  ch.handlers.keyDown({ key: "right" }, ctx.cx);
  assert.ok(await until(() => panel.fileIndex === 1 && panel.fileState && !panel.fileState.loading));
  ch = panel.render(ctx.cx);
  assert.equal(texts(byId(ch, "git-file-title")), "other.txt");
  ch.handlers.keyDown({ key: "right" }, ctx.cx);
  assert.ok(await until(() => panel.fileIndex === 2 && panel.fileState && !panel.fileState.loading));
  ch = panel.render(ctx.cx);
  assert.equal(texts(byId(ch, "git-file-title")), "new file ü.txt");
  assert.match(texts(byId(ch, "git-file-tools")), /Untracked/);
  assert.equal(texts(byId(ch, "git-diff-headline")), "A new file");
  assert.match(texts(byId(ch, "git-diff-rows")), /fresh/);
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
  let listEl = byId(tree, "git-diff-rows");
  assert.equal(listEl.tag, "list", "the diff uses a virtual list");
  assert.equal(listEl.attrs.count, LINES, "only the first part is shown at first");
  assert.ok(byId(tree, "git-diff-more"), "Show more is offered");
  assert.match(texts(byId(tree, "git-diff-more")), /41 more/);
  byId(tree, "git-diff-more").handlers.click({}, ctx.cx);
  tree = panel.render(ctx.cx);
  listEl = byId(tree, "git-diff-rows");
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
  assert.equal(panel.detailHeight, 320, "50 px more");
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
  assert.equal(texts(byId(tree, "git-wide-panel")), "Narrow");
  byId(tree, "git-wide-panel").handlers.click({}, ctx.cx);
  assert.deepEqual(state.runs.at(-1), ["layout.resize", { id: "panel", px: 368 }]);
  assert.equal(panel.wide, false);
  assert.equal(texts(byId(panel.render(ctx.cx), "git-wide-panel")), "Widen");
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
    state: { merge: true, rebase: false, cherryPick: false, revert: true }, worktree: true, shallow: true, upstream: "origin/main", upstreamGone: true, fetchAt: 1_700_000_000_000,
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
  assert.match(texts(byId(tree, "git-fetch-at")), /Fetched /);
  // A plain folder that is no repository: a sentence and Details with git's words; no git work while hidden.
  const plain = mkdtempSync(join(root, "not a repo "));
  const w2 = world({ repo: plain });
  const p2 = new GitPanel(w2.ctx.cx);
  await p2.scan(w2.ctx.cx);
  const t2 = p2.render(w2.ctx.cx);
  assert.match(texts(byId(t2, "git-problem")), /No repository here/);
  assert.ok(byId(t2, "git-error-detail") === null, "details stay folded at first");
  byId(t2, "git-error-details").handlers.click({}, w2.ctx.cx);
  const t3 = p2.render(w2.ctx.cx);
  assert.match(texts(byId(t3, "git-error-detail")), /not a git repository/i);
  assert.equal(byId(t3, "git-panel").attrs.bg, C.surface);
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
    visit(tree, C.surface, C.ink, false);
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
    ]) assert.ok(contrast(a, b) >= least, `${name}: ${what} ${contrast(a, b).toFixed(2)}`);
    // Graph with the detail card and files.
    const browse = panel.render(w.ctx.cx);
    assert.deepEqual(audit(browse, `${name} graph`), []);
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
