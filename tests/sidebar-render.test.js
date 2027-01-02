// Draws the sidebar with small stand-ins for gpui-kit, gpui-base and herdr: a folded space's
// heading (minus/plus, count, needs-you mark, open-inside mark), its right-click menu, the
// folded state kept across a restart with gone ids cleaned, and the New space button.
import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

const modsDir = fileURLToPath(new URL("../mods/meoworc/", import.meta.url));
const temp = mkdtempSync(join(tmpdir(), "bento sidebar "));
mkdirSync(join(temp, "mods/meoworc"), { recursive: true });
for (const f of readdirSync(modsDir)) if (f.endsWith(".js")) copyFileSync(join(modsDir, f), join(temp, "mods/meoworc", f));
// Herdr's fs/promises has `exists` (used by platform.js on this branch): give the copied mods a stand-in.
writeFileSync(join(temp, "mods/meoworc", "fs-standin.js"), `
import { access, readFile as realReadFile, readdir as realReaddir, writeFile as realWriteFile, unlink as realUnlink } from "node:fs/promises";
const norm = (p) => String(p).replaceAll("\\\\", "/");
const root = () => norm(globalThis.__herdrAppHome ?? "/app");
const allowed = (p) => typeof p === "string" && (norm(p) === root() || norm(p).startsWith(root() + "/"));
const deny = (p) => { const e = new Error(p + " is outside every granted write root"); e.code = "EACCES"; throw e; };
export const readFile = (...a) => realReadFile(...a);
export const readdir = (...a) => realReaddir(...a);
export const exists = async (p) => { try { await access(p); return true; } catch { return false; } };
export const writeFile = async (p, ...rest) => { if (!allowed(p)) deny(p); return realWriteFile(p, ...rest); };
export const unlink = async (p) => { if (!allowed(p)) deny(p); return realUnlink(p); };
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
  const node = { tag, elId: null, kids: [], text: "", attrs: {}, handlers: {}, labels: [], inputState: null };
  const api = new Proxy(node, {
    get(t, p) {
      if (p === "then" || p === "catch" || p === "finally") return undefined; // not a thenable when a test awaits a tree
      if (p in t) return t[p];
      if (p === "child") return (c) => { if (c == null) return api; if (typeof c === "string") t.text += c; else if (Array.isArray(c)) c.forEach((x) => x != null && t.kids.push(x)); else t.kids.push(c); return api; };
      if (p === "children") return (list) => { for (const c of list ?? []) { if (c == null) continue; if (typeof c === "string") t.text += c; else t.kids.push(c); } return api; };
      if (p === "when") return (cond, fn) => (cond ? (fn(api) ?? api) : api);
      if (p === "id") return (v) => { t.elId = v; return api; };
      if (p === "on_click") return (fn) => { t.handlers.click = fn; return api; };
      if (p === "on_mouse_down") return (btn, fn) => { t.handlers[btn === "right" ? "right" : "mouseDown"] = fn; return api; };
      if (p === "on_key_down") return (fn) => { t.handlers.keyDown = fn; return api; };
      if (p === "accessibility_label") return (v) => { t.labels.push(v); return api; };
      if (p === "bg") return (v) => { t.attrs.bg = v; return api; };
      if (p === "role") return (v) => { t.attrs.role = v; return api; };
      if (p === "aria_selected") return (v) => { t.attrs.aria_selected = v; return api; };
      if (p === "track_focus") return (v) => { t.attrs.track_focus = v; return api; };
      if (p === "tab_index") return (v) => { t.attrs.tab_index = v; return api; };
      if (p === "hover") return () => api;
      return (...args) => { t.attrs[p] = args[0]; return api; };
    },
  });
  return api;
}
export const div = () => __el("div");
export const svg = (path) => { const el = __el("svg"); if (path) el.attrs.path = path; return el; };
export const image = (path) => { const el = __el("img"); if (path) el.attrs.path = path; return el; };
export class Background { }
export class PathBuilder { }
export class View { }
`);
pkg("gpui-base", `
import { __el } from "gpui-kit";
export const h_flex = () => __el("h_flex");
export const v_flex = () => __el("v_flex");
export class InputState {
  constructor(opts = {}) { this._value = opts.value ?? ""; this.placeholder = opts.placeholder ?? ""; this.listeners = {}; }
  static new(opts) { return new InputState(opts); }
  value() { return this._value; }
  set_value(v) { this._value = v; }
  set_masked() {}
  on(event, cb) { (this.listeners[event] ??= []).push(cb); }
  focus() {}
}
export class TextareaState extends InputState { static new(opts) { return new TextareaState(opts); } }
export const Input = { new: (state) => { const el = __el("input"); el.inputState = state; return el; } };
export const Textarea = { new: (state) => { const el = __el("textarea"); el.inputState = state; return el; } };
export const TextView = { markdown: () => __el("textview") };
`);
pkg("herdr", `
let s = {};
export const __set = (next) => { s = next; };
export const __get = () => s;
export const appHome = () => s.appHome ?? "/app";
export const home = () => "/home/mia";
export const checking = () => s.checking === true;
export const exec = (...a) => (s.exec ? s.exec(...a) : Promise.resolve({ code: 0, stdout: "", stderr: "" }));
export const shared = (k) => (s.shared && Object.prototype.hasOwnProperty.call(s.shared, k) ? s.shared[k] : null);
export const setShared = (k, v) => { (s.shared ??= {})[k] = v; (s.sharedWrites ??= []).push([k, v]); return null; };
export const run = (cmd, args) => { (s.runs ??= []).push([cmd, args]); return null; };
export const keys = (k) => { (s.keys ??= []).push(k); return null; };
export const props = () => ({ overlay: "o1" });
export const openOverlay = (spec) => { (s.overlays ??= []).push(spec); return null; };
export const closeOverlay = () => null;
export const notify = () => null;
export const settings = () => s.settings ?? {};
export const window = () => s.window ?? { platform: "macos", visible: true };
export const layout = () => ({ id: "root", children: [{ id: "pages", active: s.page ?? "board" }] });
export const layoutOptions = () => s.layoutOptions ?? {};
export const panes = () => s.panes ?? [];
export const spaces = () => s.spaces ?? [];
export const agents = () => s.agents ?? [];
export const machines = () => s.machines ?? [{ name: null }];
export const terminals = () => s.terminals ?? [];
export const focused = () => s.focused ?? null;
export const knownAgents = () => Promise.resolve([]);
export const pickFolder = (opts) => { (s.picks ??= []).push(opts); return Promise.resolve((s.pickAnswers ?? []).shift() ?? null); };
export const readTextFile = (p) => Promise.resolve(s.files && p in s.files ? s.files[p] : null);
export const writeTextFile = (p, t, e) => {
  (s.writes ??= []).push([p, t, e]);
  if (s.writeFailOnce > 0) { s.writeFailOnce--; return Promise.reject(new Error("changed meanwhile")); }
  const cur = s.files && p in s.files ? s.files[p] : null;
  if (s.checkExpected === true && e !== cur) return Promise.reject(new Error("stale snapshot"));
  (s.files ??= {})[p] = t;
  return Promise.resolve();
};
export const watchFolder = () => new Promise(() => {});
export const setAgentOrder = () => null;
export const hc = () => Promise.resolve({ code: 1, stdout: "" });
`);

const { Sidebar } = await import(pathToFileURL(join(temp, "mods/meoworc/sidebar.js")));
const { Colours } = await import(pathToFileURL(join(temp, "mods/meoworc/colours.js")));
const { C, ORIGINAL, contrast, inkOnColour, linkColours, originalLink, setLook } = await import(pathToFileURL(join(temp, "mods/meoworc/palette.js")));
const { LOOK_ERROR } = await import(pathToFileURL(join(temp, "mods/meoworc/look.js")));
const { face } = await import(pathToFileURL(join(temp, "mods/meoworc/avatar.js")));
const { TerminalHead } = await import(pathToFileURL(join(temp, "mods/meoworc/cards.js")));
const { faceOf } = await import(pathToFileURL(join(temp, "mods/meoworc/names.js")));
const { setShared, shared } = await import(pathToFileURL(join(temp, "node_modules/herdr/index.js")));
const herdr = await import(pathToFileURL(join(temp, "node_modules/herdr/index.js")));

function context() {
  const timers = [], pending = [];
  const cx = {
    spawn(fn) { const p = Promise.resolve().then(() => fn(cx)); p.catch(() => {}); pending.push(p); return p; },
    notify() {},
    async sleep() { await new Promise((r) => setImmediate(r)); },
    stop_propagation() {},
    focus_handle() { const h = { focused: false, focus() { h.focused = true; }, blur() { h.focused = false; }, is_focused: () => h.focused }; return h; },
    timer: {
      after(ms, fn) { timers.push({ ms, fn, once: true }); return { cancel() {}, is_done: () => false }; },
      every(ms, fn) { timers.push({ ms, fn, once: false }); return { cancel() {}, is_done: () => false }; },
    },
  };
  const tick = async (n = 4) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };
  const settle = async () => { await tick(); for (let i = 0; i < 20 && pending.length; i++) { const now = pending.splice(0); await Promise.allSettled(now); await tick(1); } };
  return { cx, timers, tick, settle };
}

const walk = (n, fn) => { if (!n || typeof n === "string") return; fn(n); for (const k of n.kids ?? []) walk(k, fn); };
function byId(tree, id) { let found = null; walk(tree, (n) => { if (n.elId === id) found = n; }); return found; }
function ids(tree) { const out = []; walk(tree, (n) => { if (n.elId) out.push(n.elId); }); return out; }
function text(tree) { let out = ""; walk(tree, (n) => { out += n.text; }); return out; }

const tab = (id, name, extra = {}) => ({ id, name, named: true, active: false, status: null, settled: false, ...extra });
const pane = (tabId, name) => ({ tab: tabId, pane: `p-${tabId}`, terminal: `term-${tabId}`, status: null, title: "", name, program: { name: "shell", icon: "icons/terminal.svg", tint: true } });

/** Two spaces, web (two tabs, one blocked) and api (one tab). */
const twoSpaces = () => [
  { id: "s1", name: "web", active: true, machine: null, tabs: [tab("t1", "Fix login", { active: true, status: "working" }), tab("t2", "Tests", { status: "blocked" })] },
  { id: "s2", name: "api", active: false, machine: null, tabs: [tab("t3", "Docs")] },
];
const threePanes = () => [pane("t1", "Fix login"), pane("t2", "Tests"), pane("t3", "Docs")];

function world({ spaces = twoSpaces(), shared: start = {}, pickAnswers = [], files = {}, layoutOptions = {} } = {}) {
  const state = {
    spaces, panes: threePanes(), agents: [], terminals: [], machines: [{ name: null }],
    page: "work", pickAnswers, runs: [], overlays: [], files: { ...files }, layoutOptions,
    shared: { "meoworc.setup": { jira: false, slack: false, closed: true }, ...start },
    exec: async () => ({ code: 0, stdout: "", stderr: "" }),
  };
  herdr.__set(state);
  const ctx = context();
  const sidebar = new Sidebar(ctx.cx);
  return { state, ctx, sidebar };
}
const draw = (sidebar, ctx) => sidebar.render(ctx.cx);
const press = async (node, ctx) => { assert.equal(typeof node?.handlers.click, "function", "pressable"); node.handlers.click({}, ctx.cx); await ctx.settle(); };

test("every space is open at first, and a space folds with its - button and opens with +", async () => {
  const w = world();
  let tree = draw(w.sidebar, w.ctx);
  assert.deepEqual(ids(tree).filter((id) => id.startsWith("space-")), ["space-s1", "space-fold-s1", "space-s2", "space-fold-s2"]);
  assert.deepEqual(ids(tree).filter((id) => id.startsWith("tab-")), ["tab-t1", "tab-t2", "tab-t3"], "all open the first time");
  assert.equal(byId(tree, "space-fold-s1").labels[0], "Fold space web");
  assert.equal(text(byId(tree, "space-fold-s1")), "-");
  assert.ok(byId(tree, "space-fold-s1").attrs.size >= 24, "the fold button has a press area of at least 24 px");
  assert.equal(byId(tree, "space-s1").labels[0], "Space web. Fold it.");

  // Fold web with its - button.
  await press(byId(tree, "space-fold-s1"), w.ctx);
  assert.deepEqual(shared("meoworc.folded"), ["s1"], "kept by space id");
  tree = draw(w.sidebar, w.ctx);
  assert.deepEqual(ids(tree).filter((id) => id.startsWith("tab-")), ["tab-t3"], "web's workers are hidden");
  assert.equal(byId(tree, "space-fold-s1").labels[0], "Open space web");
  assert.equal(text(byId(tree, "space-fold-s1")), "+");
  assert.equal(byId(tree, "space-count-s1")?.text ?? text(byId(tree, "space-count-s1")), "2");
  assert.ok(byId(tree, "space-needs-s1"), "a blocked worker inside is marked");
  assert.equal(byId(tree, "space-needs-s1").labels[0], "Needs you");
  assert.match(byId(tree, "space-s1").labels[0], /Space web, folded, 2 workers, needs you/);

  // Open again with +.
  await press(byId(tree, "space-fold-s1"), w.ctx);
  tree = draw(w.sidebar, w.ctx);
  assert.deepEqual(shared("meoworc.folded"), []);
  assert.deepEqual(ids(tree).filter((id) => id.startsWith("tab-")), ["tab-t1", "tab-t2", "tab-t3"]);

  // The heading itself folds too, and its right-click menu is still there.
  await press(byId(tree, "space-fold-s2"), w.ctx);
  tree = draw(w.sidebar, w.ctx);
  assert.deepEqual(shared("meoworc.folded"), ["s2"]);
  await press(byId(tree, "space-s2"), w.ctx);
  tree = draw(w.sidebar, w.ctx);
  assert.deepEqual(shared("meoworc.folded"), [], "the heading toggles its space as well");
  byId(tree, "space-s2").handlers.right({}, w.ctx.cx);
  assert.deepEqual(w.state.overlays.at(-1), { mod: "menu", kind: "popup", width: 200, height: 260, props: { tab: "space", target: { id: "s2" } } });
});

test("space headings: the name first (lined up with the workers' photos), the - / + last at the right, marks between, long names truncate", async () => {
  const w = world();
  const longName = "a very long space name that must never push the fold button out of the heading";
  w.state.spaces[0].name = longName;
  let tree = draw(w.sidebar, w.ctx);
  const head = byId(tree, "space-s1"), fold = byId(tree, "space-fold-s1");
  assert.equal(head.kids[0].text, longName, "the space name is the first thing in the heading, at the left");
  assert.equal(head.attrs.px, byId(tree, "tab-t1").attrs.px, "its left inset is the workers' photo rows' inset");
  assert.ok("flex_1" in head.kids[0].attrs && head.kids[0].attrs.min_w === 0 && "truncate" in head.kids[0].attrs && !("flex_none" in head.kids[0].attrs), "a long name shrinks and truncates");
  assert.equal(head.kids.at(-1).elId, "space-fold-s1", "the fold button is last, at the right edge");
  assert.ok("flex_none" in fold.attrs, "the button never shrinks away");
  assert.equal(fold.attrs.size, 24, "still a 24 px press area");
  assert.equal(head.attrs.gap, 6);

  // Pressing the heading itself folds it, one press toggles once; count and marks stand between name and button.
  await press(byId(tree, "space-s1"), w.ctx);
  assert.deepEqual(shared("meoworc.folded"), ["s1"], "one press toggles once");
  tree = draw(w.sidebar, w.ctx);
  const folded = byId(tree, "space-s1"), kids = folded.kids;
  assert.equal(kids[0].text, longName);
  assert.equal(kids.at(-1).elId, "space-fold-s1", "the button is still last when folded");
  const between = kids.slice(1, -1).map((k) => k.elId);
  assert.ok(between.includes("space-count-s1") && between.includes("space-needs-s1"), "count and marks stand between name and button");
  assert.equal(byId(tree, "space-s2").kids.at(-1).elId, "space-fold-s2", "every space heading ends with its button");
  assert.equal(folded.attrs.px, byId(tree, "space-s2").attrs.px, "the buttons are right-aligned at the same x for every space");
  assert.equal(byId(tree, "space-fold-s2").attrs.size, 24);
  // The - / + button itself still folds and opens, one press once.
  await press(byId(tree, "space-fold-s1"), w.ctx);
  assert.deepEqual(shared("meoworc.folded"), []);
});

test("a folded space stays folded after a restart, gone ids are cleaned, and an open worker inside does not unfold it", async () => {
  const away = () => [
    { id: "s1", name: "web", active: false, machine: null, tabs: [tab("t1", "Fix login", { status: "working" }), tab("t2", "Tests", { status: "blocked" })] },
    { id: "s2", name: "api", active: true, machine: null, tabs: [tab("t3", "Docs", { active: true })] },
  ];
  const w = world({ shared: { "meoworc.folded": ["s1", "gone"] }, spaces: [] });
  // Herdr's first render while starting may have no spaces yet: the saved ids stay.
  let tree = draw(new Sidebar(w.ctx.cx), w.ctx);
  assert.deepEqual(shared("meoworc.folded"), ["s1", "gone"], "nothing is cleaned before the spaces are known");
  assert.equal(ids(tree).filter((id) => id.startsWith("tab-")).length, 0);
  // Simulate a restart: a fresh Sidebar reading the same shared state with the spaces loaded.
  w.state.spaces = away();
  const side = new Sidebar(w.ctx.cx);
  tree = draw(side, w.ctx);
  assert.deepEqual(ids(tree).filter((id) => id.startsWith("tab-")), ["tab-t3"], "web is still folded");
  assert.deepEqual(shared("meoworc.folded"), ["s1", "gone"], "an id missing for a moment keeps its fold");
  side.missingSince = { gone: Date.now() - 5000 };
  tree = draw(side, w.ctx);
  assert.deepEqual(shared("meoworc.folded"), ["s1"], "the id that is gone is cleaned after a while");
  assert.equal(byId(tree, "space-open-s1"), null, "nothing of web's is open yet");

  // Someone opens a worker inside the folded space from elsewhere on Work: it stays folded, the heading marks it.
  w.state.spaces = [
    { id: "s1", name: "web", active: true, machine: null, tabs: [tab("t1", "Fix login", { active: true, status: "working" }), tab("t2", "Tests", { status: "blocked" })] },
    { id: "s2", name: "api", active: false, machine: null, tabs: [tab("t3", "Docs")] },
  ];
  tree = draw(new Sidebar(w.ctx.cx), w.ctx);
  assert.deepEqual(ids(tree).filter((id) => id.startsWith("tab-")), ["tab-t3"], "still folded, not unfolded");
  assert.equal(byId(tree, "space-open-s1")?.labels[0], "Open tab inside");
  assert.match(byId(tree, "space-s1").labels[0], /open inside/);

  // A space that disappears takes its folded id with it.
  w.state.spaces = [twoSpaces()[1]];
  const side2 = new Sidebar(w.ctx.cx);
  tree = draw(side2, w.ctx);
  assert.deepEqual(shared("meoworc.folded"), ["s1"], "a moment's absence keeps the fold");
  await press(byId(tree, "space-fold-s2"), w.ctx); // toggle another space while s1 is inside its grace
  assert.deepEqual(shared("meoworc.folded"), ["s1", "s2"], "toggling another space keeps an id inside the grace");
  await press(byId(draw(side2, w.ctx), "space-fold-s2"), w.ctx);
  assert.deepEqual(shared("meoworc.folded"), ["s1"]);
  tree = draw(side2, w.ctx);
  side2.missingSince = { s1: Date.now() - 5000 };
  tree = draw(side2, w.ctx);
  assert.deepEqual(ids(tree).filter((id) => id.startsWith("tab-")), ["tab-t3"]);
  assert.deepEqual(shared("meoworc.folded"), [], "gone ids are cleaned after a while");
});

test("the footer has New space beside New worker with the same plus icon, and New space runs Herdr's own space.new", async () => {
  const w = world();
  const tree = draw(w.sidebar, w.ctx);
  const all = ids(tree);
  assert.ok(all.includes("new-worker") && all.includes("new-space"));
  assert.ok(all.indexOf("new-space") > all.indexOf("new-worker"), "New space is after New worker, readable at 240 px");
  assert.equal(byId(tree, "new-space").labels[0], "New space");
  assert.equal(text(byId(tree, "new-space")), "New space");
  const hasPlus = (id) => { let found = false; const walkPlus = (n) => { if (!n || typeof n === "string") return; if (n.attrs?.path?.endsWith("/plus-tight.svg")) found = true; for (const k of n.kids ?? []) walkPlus(k); }; walkPlus(byId(tree, id)); return found; };
  assert.equal(hasPlus("new-worker"), true, "New worker has the plus icon");
  assert.equal(hasPlus("new-space"), true, "New space has the same plus icon as New worker");

  // Exactly what Herdr's own new-menu runs: run("space.new"), with no folder picker and no arguments.
  await press(byId(tree, "new-space"), w.ctx);
  assert.equal(w.state.picks?.length ?? 0, 0, "no folder picker is opened");
  assert.equal(w.state.runs.length, 1);
  assert.equal(w.state.runs[0][0], "space.new");
  assert.equal(w.state.runs[0][1], undefined, "with no arguments, so it makes a space as Herdr's own does");
});

test("the sun / moon button right of the logo says what a press does, and the palette follows dark pages", async () => {
  const w = world({ layoutOptions: { dark_pages: false } });
  let tree = draw(w.sidebar, w.ctx);
  assert.ok(byId(tree, "look-dark") && byId(tree, "look-colours"));
  assert.equal(byId(tree, "look-dark").labels[0], "Show dark pages");
  const iconPath = (node) => { let path = null; const walkI = (n) => { if (!n || typeof n === "string") return; if (n.attrs?.path?.includes("/icons/")) path = n.attrs.path; for (const k of n.kids ?? []) walkI(k); }; walkI(node); return path; };
  assert.match(iconPath(byId(tree, "look-dark")), /moon\.svg$/);
  assert.equal(byId(tree, "look-colours").labels[0], "Colours");
  assert.equal(C.surface, "#FFFFFF");
  // Dark pages on: the button offers light pages and the palette is dark.
  w.state.layoutOptions = { dark_pages: true };
  tree = draw(w.sidebar, w.ctx);
  assert.equal(byId(tree, "look-dark").labels[0], "Show light pages");
  assert.match(iconPath(byId(tree, "look-dark")), /sun\.svg$/);
  assert.equal(C.surface, "#262627");
  assert.equal(C.ink, "#F4F4F5");
});

test("pressing the moon writes only layouts.meoworc.dark_pages in settings.json, retries once on a stale file, and never writes bad JSON", async () => {
  const before = '{\n  "zoom": 1.25,\n  "layouts": {\n    "meoworc": { "compact": true, "dark_pages": false }\n  }\n}\n';
  const w = world({ files: { "/app/settings.json": before } });
  let tree = draw(w.sidebar, w.ctx);
  await press(byId(tree, "look-dark"), w.ctx);
  await w.ctx.settle();
  assert.equal(w.state.writes.length, 1);
  assert.equal(w.state.writes[0][0], "/app/settings.json");
  assert.equal(w.state.writes[0][2], before, "the old text is the expected snapshot");
  assert.equal(w.state.files["/app/settings.json"], before.replace('"dark_pages": false', '"dark_pages": true'));
  assert.ok(w.state.files["/app/settings.json"].startsWith('{\n  "zoom": 1.25,\n  "layouts": {\n    "meoworc": { "compact": true, "dark_pages": true }'), "everything else stays as written");

  // A stale write is tried once more.
  const w2 = world({ files: { "/app/settings.json": '{"layouts": {"meoworc": {"dark_pages": false}}}'} });
  w2.state.writeFailOnce = 1; w2.state.checkExpected = true;
  await press(byId(draw(w2.sidebar, w2.ctx), "look-dark"), w2.ctx);
  await w2.ctx.settle();
  assert.equal(w2.state.writes.length, 2, "written again after a stale snapshot");
  assert.equal(w2.state.files["/app/settings.json"], '{"layouts": {"meoworc": {"dark_pages": true}}}');

  // Settings that cannot be read as JSON are never written; one sentence shows.
  const w3 = world({ files: { "/app/settings.json": "{ nope" } });
  await press(byId(draw(w3.sidebar, w3.ctx), "look-dark"), w3.ctx);
  await w3.ctx.settle();
  assert.equal((w3.state.writes ?? []).length, 0, "no write on a broken file");
  assert.equal(byId(draw(w3.sidebar, w3.ctx), "look-error")?.text, LOOK_ERROR);
  assert.equal(LOOK_ERROR.includes("\n"), false, "one sentence, no path");
});

test("the palette button opens the Colours dialog with three rows (Main, Second, Links), swatches, hex boxes, a live example with a link, reset, Cancel and Save", async () => {
  setLook({ dark: false, colours: null });
  const w = world();
  const tree = draw(w.sidebar, w.ctx);
  byId(tree, "look-colours").handlers.click({}, w.ctx.cx);
  assert.deepEqual(w.state.overlays.at(-1), { mod: "meoworc", kind: "dialog", frame: "none", width: 460, height: 430, props: { part: "colours" } });

  const dialog = new Colours(w.ctx.cx);
  const drawD = () => dialog.render(w.ctx.cx);
  let d = drawD();
  assert.equal(byId(d, "colours-title").text, "Colours");
  assert.match(text(d), /Main \(lime\)/); assert.match(text(d), /Second \(lavender\)/); assert.match(text(d), /Links/);
  assert.equal(byId(d, "link-note")?.text, "For link buttons and badges. Links inside messages keep the original colour.", "the Links row says where the own link colour is used");
  for (const [row, swatches] of [["main", ["#D4EE5B", "#FFB020", "#FF6B6B", "#4FD1C5", "#60A5FA", "#F472B6"]], ["second", ["#B9B3F8", "#A78BFA", "#38BDF8", "#34D399", "#FB923C", "#F472B6"]], ["link", ["#6B4FD8", "#3B82F6", "#0EA5E9", "#10B981", "#F59E0B", "#EC4899"]]]) {
    for (const hex of swatches) assert.ok(byId(d, `${row}-swatch-${hex}`), `${row} swatch ${hex}`);
  }
  // The rows and example scroll inside the dialog if the window is short; the buttons stay below them.
  const body = byId(d, "colours-body");
  assert.ok(body && body.attrs.min_h === 0 && "flex_1" in body.attrs && "overflow_y_scrollbar" in body.attrs, "the body scrolls instead of cutting content in a small window");
  assert.ok(byId(d, "example-button") && byId(d, "example-tag") && byId(d, "example-link"), "the example has a button, a tag and a link");
  // A valid hex changes the live example at once; ink is chosen for 4.5:1, and the link's background follows it.
  dialog.hex.main.set_value("#FF0000"); for (const cb of dialog.hex.main.listeners.change) cb({}, w.ctx.cx);
  dialog.hex.second.set_value("#00aa55"); for (const cb of dialog.hex.second.listeners.change) cb({}, w.ctx.cx);
  dialog.hex.link.set_value("#0ea5e9"); for (const cb of dialog.hex.link.listeners.change) cb({}, w.ctx.cx);
  d = drawD();
  assert.equal(byId(d, "example-button").attrs.bg, "#FF0000");
  assert.equal(byId(d, "example-button").attrs.text_color, inkOnColour("#FF0000"));
  assert.equal(byId(d, "example-tag").attrs.bg, "#00AA55");
  assert.equal(byId(d, "example-tag").attrs.text_color, inkOnColour("#00AA55"));
  const linkSky = linkColours("#0EA5E9");
  assert.equal(byId(d, "example-link").attrs.bg, linkSky.back, "the link background is derived from the link colour");
  assert.equal(byId(d, "example-link").attrs.text_color, linkSky.ink, "the link colour is adjusted only where it needs to read (4.5:1)");
  assert.notEqual(byId(d, "example-link").attrs.bg, C.soft, "the example link has its own background");
  // Anything that is not #RRGGBB falls back to the original.
  dialog.hex.main.set_value("red"); for (const cb of dialog.hex.main.listeners.change) cb({}, w.ctx.cx);
  dialog.hex.link.set_value("nope"); for (const cb of dialog.hex.link.listeners.change) cb({}, w.ctx.cx);
  d = drawD();
  assert.equal(byId(d, "example-button").attrs.bg, ORIGINAL.main);
  assert.equal(byId(d, "example-link").attrs.text_color, "#6B4FD8");
  assert.equal(byId(d, "example-link").attrs.bg, "#ECE9FD", "unset link uses the original light background");
  // A swatch fills its row (Links too).
  byId(d, "second-swatch-#38BDF8").handlers.click({}, w.ctx.cx);
  assert.equal(dialog.hex.second.value(), "#38BDF8");
  byId(drawD(), "link-swatch-#0EA5E9").handlers.click({}, w.ctx.cx);
  assert.equal(dialog.hex.link.value(), "#0EA5E9");
  // Back to the original colours: all three boxes say so.
  byId(drawD(), "colours-reset").handlers.click({}, w.ctx.cx);
  assert.equal(dialog.hex.main.value(), ORIGINAL.main); assert.equal(dialog.hex.second.value(), ORIGINAL.second);
  assert.equal(dialog.hex.link.value(), originalLink());
  byId(drawD(), "colours-save").handlers.click({}, w.ctx.cx);
  assert.deepEqual(w.state.shared["meoworc.colours"], { main: ORIGINAL.main, second: ORIGINAL.second, link: null }, "back to original saves the link as unset");

  // Save stores valid hex only (null = original) for all three, keeps it in shared state and shows it at once.
  dialog.hex.main.set_value("#ff0000"); for (const cb of dialog.hex.main.listeners.change) cb({}, w.ctx.cx);
  dialog.hex.second.set_value("not a colour"); for (const cb of dialog.hex.second.listeners.change) cb({}, w.ctx.cx);
  dialog.hex.link.set_value("#abc123"); for (const cb of dialog.hex.link.listeners.change) cb({}, w.ctx.cx);
  byId(drawD(), "colours-save").handlers.click({}, w.ctx.cx);
  assert.deepEqual(w.state.shared["meoworc.colours"], { main: "#FF0000", second: null, link: "#ABC123" });
  assert.equal(C.main, "#FF0000"); assert.equal(C.second, ORIGINAL.second);
  assert.equal(C.linkWash, linkColours("#ABC123").back, "the badge background follows the saved link");
  assert.equal(C.linkBack, "#ECE9FD", "the prose highlight stays the original with an own link");
  assert.equal(C.link, linkColours("#ABC123").ink, "the link ink is the saved colour adjusted to read");

  // Old saved colours without a link stay valid: the link is the original (or its dark-page original).
  const w2 = world({ shared: { "meoworc.colours": { main: "#00AA55", second: null } } });
  const dialog2 = new Colours(w2.ctx.cx);
  assert.equal(dialog2.hex.link.value(), originalLink(), "no saved link shows the original");
  dialog2.hex.main.set_value("#123456"); for (const cb of dialog2.hex.main.listeners.change) cb({}, w2.ctx.cx);
  assert.equal(C.main, "#123456");
  assert.equal(C.link, "#6B4FD8", "the old saved colours keep the original link");
  byId(dialog2.render(w2.ctx.cx), "colours-cancel").handlers.click({}, w2.ctx.cx);
  assert.equal(C.main, "#00AA55");
  assert.equal(w2.state.shared["meoworc.colours"].main, "#00AA55");
  // A link set in dark pages uses the dark original and the dark derived background.
  setLook({ dark: true, colours: null });
  assert.equal(C.link, "#C9C4FF"); assert.equal(C.linkWash, "#2E2B45", "original dark link keeps 1.1.1's colours");
  assert.equal(C.linkBack, "#2E2B45");
  dialog.hex.link.set_value("#FFD400"); for (const cb of dialog.hex.link.listeners.change) cb({}, w.ctx.cx);
  d = drawD();
  assert.ok(contrast(byId(d, "example-link").attrs.text_color, byId(d, "example-link").attrs.bg) >= 4.5, "the example link reads in dark pages with an own colour");
  setLook({ dark: false, colours: null });
});

test("the footer card: Setup is an icon button in the heading row beside Settings, and New worker / New space share one row", async () => {
  const w = world();
  const tree = draw(w.sidebar, w.ctx);
  // Setup: an icon button in the heading row, same size as settings, own icon, label and tooltip.
  const setup = byId(tree, "setup"), settings = byId(tree, "settings");
  assert.equal(setup.labels[0], "Setup");
  assert.equal(setup.attrs.tooltip, "Setup");
  assert.equal(setup.attrs.size, settings.attrs.size);
  assert.equal(setup.attrs.size, 28);
  assert.equal(setup.attrs.rounded_full, settings.attrs.rounded_full);
  const iconPath = (node) => { let path = null; const walkI = (n) => { if (!n || typeof n === "string") return; if (n.attrs?.path?.includes("/icons/")) path = n.attrs.path; for (const k of n.kids ?? []) walkI(k); }; walkI(node); return path; };
  const setupGlyph = iconPath(setup), settingsGlyph = iconPath(settings);
  assert.match(setupGlyph, /\/icons\/setup\.svg$/);
  assert.match(settingsGlyph, /\/icons\/gear\.svg$/);
  assert.notEqual(setupGlyph.split("/").pop(), settingsGlyph.split("/").pop(), "Setup and Settings use different glyphs");
  assert.ok(existsSync(join(modsDir, "icons", "setup.svg")), "the Setup glyph exists (never a fallback)");
  assert.ok(existsSync(join(modsDir, "icons", "gear.svg")), "the Settings glyph exists");
  assert.equal(byId(tree, "setup-wide"), null);
  // No wide Setup pill text in the footer any more (the word "Setup" appears only as the button's label/tooltip).
  assert.equal(ids(tree).filter((id) => id === "setup").length, 1);
  // New worker left, New space right, in one row, same height/colour/icon, equal flex.
  const worker = byId(tree, "new-worker"), space = byId(tree, "new-space");
  assert.equal(worker.attrs.bg, space.attrs.bg);
  assert.equal(worker.attrs.text_color, space.attrs.text_color);
  assert.equal(worker.attrs.h, space.attrs.h);
  assert.equal(worker.attrs.icon, space.attrs.icon);
  assert.ok(worker.attrs.h >= 34 && worker.attrs.text_size >= 12.5, "readable at 240 px, text not under 12.5 px");
  const parents = (node, target) => { let found = null; const walkP = (n, p) => { if (!n || typeof n === "string") return; if (n.elId === target) found = p; for (const k of n.kids ?? []) walkP(k, n); }; walkP(node, null); return found; };
  const pw = parents(tree, "new-worker"), ps = parents(tree, "new-space");
  assert.ok(pw && "flex_1" in pw.attrs && ps && "flex_1" in ps.attrs, "both take equal width");
  assert.equal((pw.kids ?? []).filter((k) => k.elId === "new-worker").length, 1);
  assert.equal(ids(tree).filter((id) => id === "new-worker" || id === "new-space").length, 2);
  // Same padding, centred icon + text group, a clear 8 px gap between them and the row aligned with the card.
  for (const [id, node] of [["new-worker", worker], ["new-space", space]]) {
    assert.equal(node.attrs.px, 6, `${id} has padding on both sides`);
    assert.ok("justify_center" in node.attrs, `${id} centres its icon and text as one group`);
    assert.ok("font_medium" in node.attrs);
    let plusPath = null; walk(node, (n) => { if (n.attrs?.path?.endsWith("/plus-tight.svg")) plusPath = n.attrs.path; });
    assert.ok(plusPath, `${id} has the tight plus icon`);
    assert.ok(existsSync(join(modsDir, "icons", "plus-tight.svg")), "the tight plus glyph exists");
    assert.equal(text(node), id === "new-worker" ? "New worker" : "New space");
    // The label can shrink (min_w(0) + truncate) instead of running out of its button on a narrow sidebar.
    let labelBox = null;
    const walkLabel = (n) => { if (!n || typeof n === "string") return; if (n.text === (id === "new-worker" ? "New worker" : "New space")) labelBox = n; for (const k of n.kids ?? []) walkLabel(k); };
    walkLabel(node);
    assert.ok(labelBox && "min_w" in labelBox.attrs && "truncate" in labelBox.attrs && !("flex_none" in labelBox.attrs), `${id}'s label stays inside its button`);
  }
  // Both buttons' wrappers share one row whose gap is 8.
  let buttonsRow = null;
  const walkRow = (n) => { if (!n || typeof n === "string") return; if ((n.kids ?? []).includes(pw) && (n.kids ?? []).includes(ps)) buttonsRow = n; for (const k of n.kids ?? []) walkRow(k); };
  walkRow(tree);
  assert.ok(buttonsRow, "both buttons share one row");
  assert.equal(buttonsRow.attrs.gap, 8);
  // The card's own padding is the inset for the row, the heading's text and the right icon's edge (no extra pl).
  const card = (() => { let found = null; const walkC = (n) => { if (!n || typeof n === "string") return; if (n.attrs?.rounded === 22 && n.attrs?.bg === "#D4EE5B") found = n; for (const k of n.kids ?? []) walkC(k); }; walkC(tree); return found; })();
  assert.equal(card.attrs.p, 8);
  const headRow = card.kids[0];
  assert.equal(headRow.attrs.pl, undefined, "the heading row starts at the card padding, lined up with the buttons");
  assert.equal(headRow.attrs.pt, 6);
  // Setup button does what the old one did.
  await press(byId(tree, "setup"), w.ctx);
  assert.equal(w.state.overlays.at(-1)?.props?.part, "setup");
});

test("the footer heading does not run under its two icons, also with a long heading", async () => {
  const w = world();
  w.state.agents = Array.from({ length: 12 }, (_, i) => ({ address: `a${i}`, tab: "t1", pane: "p-t1", status: "blocked", since: Date.now(), program: { name: "claude", icon: "icons/agents.svg", tint: true } }));
  const tree = draw(w.sidebar, w.ctx);
  const all = text(tree);
  assert.match(all, /12 agents need you/);
  // The heading text is in a min_w(0) flex_1 box, truncated, and the two icon buttons come after it in the row.
  const order = ids(tree).filter((id) => id === "settings" || id === "setup");
  assert.deepEqual(order, ["settings", "setup"]);
  let textBox = null;
  const walkT = (n) => { if (!n || typeof n === "string") return; if (n.text === "12 agents need you") textBox = n; for (const k of n.kids ?? []) walkT(k); };
  walkT(tree);
  assert.ok(textBox && "truncate" in textBox.attrs, "the heading text truncates instead of running under the icons");
  assert.ok("min_w" in textBox.attrs && !("flex_none" in textBox.attrs), "it shrinks instead of running under the icons");
  const parent = (node, target) => { let found = null; const walkP = (n, p) => { if (!n || typeof n === "string") return; if (n.elId === target) found = p; for (const k of n.kids ?? []) walkP(k, n); }; walkP(node, null); return found; };
  assert.ok(textBox, "heading is drawn");
});

test("worker faces are their 1.1.0 photo over a drawn initial, C.A.T keeps its picture, and screen readers get the full name", async () => {
  const w = world();
  w.state.spaces = [
    { id: "s1", name: "web", active: true, machine: null, tabs: [tab("t1", "herdr-meoworc", { active: true, status: "working" }), tab("t2", "fix login")] },
  ];
  w.state.panes = [pane("t1", "herdr-meoworc"), pane("t2", "fix login")];
  const tree = draw(w.sidebar, w.ctx);
  const row = byId(tree, "tab-t1");
  assert.ok(row, "worker row drawn");
  const all = text(row);
  assert.match(all, /H M|HM|H/, "the initial is drawn");
  const imgs = []; const walkImg = (n) => { if (!n || typeof n === "string") return; if (n.tag === "img") imgs.push(n.attrs?.path ?? ""); for (const k of n.kids ?? []) walkImg(k); };
  walkImg(row);
  const photo = faceOf("term-t1", undefined);
  assert.equal(imgs.length, 1, "the worker shows its photo");
  assert.ok(imgs[0].endsWith(`/avatars/${photo}.jpg`), "chosen as in 1.1.0 for its address");
  // The initial stays under the photo: the circle comes before the photo in the row.
  const order = []; walk(row, (n) => { if (n.tag === "img" && n.attrs?.path?.includes("/avatars/")) order.push("photo"); else if (n.text?.includes("HM")) order.push("initial"); });
  assert.deepEqual(order.slice(0, 2), ["initial", "photo"], "the initial is under the photo");
  const row2 = byId(tree, "tab-t2"), imgs2 = []; walkImg; const findImg = (n, out) => { if (!n || typeof n === "string") return out; if (n.tag === "img" && n.attrs?.path?.includes("/avatars/")) out.push(n.attrs.path); for (const k of n.kids ?? []) findImg(k, out); return out; };
  assert.ok(findImg(row2, [])[0].endsWith(`/avatars/${faceOf("term-t2", undefined)}.jpg`), "another worker has its own photo");
  // The same address keeps the same photo after a restart (a fresh Sidebar reading the same state).
  const fresh = draw(new Sidebar(w.ctx.cx), w.ctx);
  assert.ok(findImg(byId(fresh, "tab-t1"), [])[0].endsWith(`/avatars/${photo}.jpg`), "the same worker keeps the same photo");
  const letters = []; const walkLet = (n) => { if (!n || typeof n === "string") return; if (n.labels?.some((l) => l === "herdr-meoworc")) letters.push(n); for (const k of n.kids ?? []) walkLet(k); };
  walkLet(row);
  assert.ok(letters.length, "screen readers get the full name");
  // C.A.T keeps the cat picture over a drawn "C" that stands in until Herdr has painted the picture.
  const coord = byId(tree, "coordinator");
  const paths = findImg(tree, []);
  assert.ok(paths.some((p) => p.endsWith("/cat.jpg")), "C.A.T still has its picture");
  assert.ok(text(coord).startsWith("C"), "C.A.T's initial stands in behind its picture");
  let fallbackLabel = false; walk(coord, (n) => { if (n.labels?.includes("C.A.T")) fallbackLabel = true; });
  assert.ok(fallbackLabel, "the stand-in is named for screen readers");
  // A picture change (start, a new worker) starts a short redraw burst; the same pictures do not.
  assert.ok(w.sidebar.photos.seen?.includes("logo"), "the pictures shown are tracked");
  const before = w.sidebar.photos.seen;
  draw(w.sidebar, w.ctx);
  assert.equal(w.sidebar.photos.seen, before);
  // A status or name change keeps the same photos: no new burst.
  w.state.spaces[0].tabs[0].status = "blocked";
  w.state.spaces[0].tabs[0].name = "renamed worker";
  w.state.panes[0].name = "renamed worker";
  draw(w.sidebar, w.ctx);
  assert.equal(w.sidebar.photos.seen, before, "status and name changes start no burst");
  const shown = new Set(["term-t1", "term-t2"].map((a) => faceOf(a, undefined)));
  let addr = null; for (let n = 4; n < 60; n++) if (!shown.has(faceOf(`t${n}`, undefined))) { addr = `t${n}`; break; }
  w.state.spaces = [...w.state.spaces, { id: "s2", name: "api", active: false, machine: null, tabs: [tab("t3", "Docs")] }];
  w.state.panes = [...w.state.panes, { ...pane("t3", "Docs"), terminal: addr }];
  draw(w.sidebar, w.ctx);
  assert.notEqual(w.sidebar.photos.seen, before, "a new photo changes the pictures and starts redraws");
});

test("C.A.T's face is labelled C.A.T and keeps its 1.1.0 program badge when there is a program", () => {
  const w = world({ shared: { "meoworc.harness": { folder: "/notes", coordinator: "t1" } } });
  w.state.agents = [{ address: "t1", program: { name: "claude", icon: "icons/agents.svg", tint: true } }];
  const program = { name: "claude", icon: "icons/agents.svg", tint: true };
  const tree = face("t1", program, 40);
  let label = false, arrow = false, badge = false;
  walk(tree, (n) => {
    if (n.labels?.includes("C.A.T")) label = true;
    if (n.tag === "img" && n.attrs?.path?.endsWith("/cat.jpg")) arrow = true;
    if (n.tag === "svg" && n.attrs?.path?.endsWith("/agents.svg")) badge = true;
  });
  assert.ok(label, "screen readers get C.A.T");
  assert.ok(arrow, "C.A.T's picture is there");
  assert.ok(badge, "the program badge comes back");
  const small = face("t1", program, 26);
  let smallBadge = false; walk(small, (n) => { if (n.tag === "svg" && n.attrs?.path?.endsWith("/agents.svg")) smallBadge = true; });
  assert.equal(smallBadge, false, "no badge where there is no room");
});

test("TerminalHead's face is named for screen readers after the worker's row name, not its program", () => {
  const w = world();
  w.state.spaces = [{ id: "s1", name: "web", active: true, machine: null, tabs: [tab("t1", "Fix login", { active: true, status: "working" })] }];
  w.state.panes = [pane("t1", "Fix login")];
  w.state.agents = [{ address: "term-t1", tab: "t1", pane: "p-t1", status: "working", program: { name: "Claude Code", key: "claude", icon: "icons/agents.svg", tint: true } }];
  w.state.focused = { agent: "term-t1" };
  const tree = new TerminalHead().render(w.ctx.cx);
  const labels = []; walk(tree, (n) => { if (n.labels?.length) labels.push(...n.labels); });
  assert.ok(labels.includes("Fix login"), `the face is named after the worker's row (got ${JSON.stringify(labels)})`);
  assert.ok(!labels.includes("Claude Code"), "not the program's name");
});

test("on Windows, with an app home with spaces, the moon edits settings.json keeping its BOM and CRLF, and works again while the file was open", async () => {
  const before = '\uFEFF{\r\n  "zoom": 1.25,\r\n  "layouts": {\r\n    "meoworc": { "compact": true, "dark_pages": false }\r\n  }\r\n}\r\n';
  const app = "C:/Users/Mia van der Berg/App Data/herdr app";
  const w = world({ files: { [`${app}/settings.json`]: before } });
  w.state.appHome = app;
  w.state.window = { platform: "windows", visible: true, buttons: true };
  let tree = draw(w.sidebar, w.ctx);
  await press(byId(tree, "look-dark"), w.ctx);
  await w.ctx.settle();
  assert.equal(w.state.writes.length, 1);
  assert.equal(w.state.writes[0][0], `${app}/settings.json`, "the path is under the app home, with its spaces");
  assert.equal(w.state.writes[0][2], before, "the old text (BOM and CRLF) is the expected snapshot");
  assert.ok(w.state.writes[0][1].startsWith("\uFEFF"), "the BOM is written back");
  assert.equal(/[^\r]\n/.test(w.state.writes[0][1]), false, "CRLF line ends kept");
  assert.equal(w.state.files[`${app}/settings.json`], before.replace('"dark_pages": false', '"dark_pages": true'));
  // Pressed again (the file is open elsewhere): the second replace reads the new text and keeps the format.
  w.state.layoutOptions = { dark_pages: true }; // Herdr reads the written setting back
  tree = draw(w.sidebar, w.ctx);
  await press(byId(tree, "look-dark"), w.ctx);
  await w.ctx.settle();
  assert.equal(w.state.writes.length, 2);
  assert.equal(w.state.writes[1][2], before.replace('"dark_pages": false', '"dark_pages": true'), "the second edit starts from the first");
  assert.equal(w.state.files[`${app}/settings.json`], before);
});
