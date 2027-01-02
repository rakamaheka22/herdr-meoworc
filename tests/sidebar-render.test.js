// Draws the sidebar with small stand-ins for gpui-kit, gpui-base and herdr: a folded space's
// heading (minus/plus, count, needs-you mark, open-inside mark), its right-click menu, the
// folded state kept across a restart with gone ids cleaned, and the New space button.
import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { python } from "./helpers.mjs";
import { png } from "./stand-ins/pictures.mjs";

const modsDir = fileURLToPath(new URL("../mods/meoworc/", import.meta.url));
const temp = mkdtempSync(join(tmpdir(), "bento sidebar "));
mkdirSync(join(temp, "mods/meoworc"), { recursive: true });
for (const f of readdirSync(modsDir)) if (f.endsWith(".js") || f.endsWith(".py")) copyFileSync(join(modsDir, f), join(temp, "mods/meoworc", f));
// Herdr's fs/promises has `exists` (used by platform.js on this branch): give the copied mods a stand-in.
writeFileSync(join(temp, "mods/meoworc", "fs-standin.js"), `
import { access, mkdir as realMkdir, readFile as realReadFile, readdir as realReaddir, writeFile as realWriteFile, unlink as realUnlink } from "node:fs/promises";
const norm = (p) => String(p).replaceAll("\\\\", "/");
const root = () => norm(globalThis.__herdrAppHome ?? "/app");
const allowed = (p) => typeof p === "string" && (norm(p) === root() || norm(p).startsWith(root() + "/"));
const deny = (p) => { const e = new Error(p + " is outside every granted write root"); e.code = "EACCES"; throw e; };
export const readFile = (...a) => realReadFile(...a);
export const mkdir = (...a) => realMkdir(...a);
export const readdir = (...a) => realReaddir(...a);
export const exists = async (p) => { try { await access(p); return true; } catch { return false; } };
export const writeFile = async (p, ...rest) => { if (globalThis.__copyFails) { const e = new Error("disk full"); e.code = "ENOSPC"; throw e; } if (!allowed(p)) deny(p); return realWriteFile(p, ...rest); };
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
export const ScrollHandle = { new: () => ({ last: null, calls: [], scroll_to_item(i) { this.last = i; this.calls.push(i); }, release() { return true; } }) };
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
export const closeOverlay = () => { s.closes = (s.closes ?? 0) + 1; return null; };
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
export const pickFiles = (opts) => { (s.soundPicks ??= []).push(opts); return Promise.resolve((s.pickSoundAnswers ?? []).shift() ?? null); };
export const playSound = (sound) => { (s.played ??= []).push(sound); if (s.playThrows) throw new Error("no player"); return null; };
export const readTextFile = (p) => { (s.reads ??= []).push(p); return Promise.resolve(s.files && p in s.files ? s.files[p] : null); };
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
const { Appearance, APPEARANCE_HEIGHT, APPEARANCE_SAFE_HEIGHT, APPEARANCE_WIDTH, APPEARANCE_SAFE_WIDTH, rememberWindow, windowWidthNow } = await import(pathToFileURL(join(temp, "mods/meoworc/appearance.js")));
const { NOT_MP3, TOO_BIG, READ_ERROR, COPY_ERROR, SAVE_ERROR } = await import(pathToFileURL(join(temp, "mods/meoworc/sounds-model.js")));
const { C, ORIGINAL, contrast, inkOnColour, linkColours, originalLink, setLook } = await import(pathToFileURL(join(temp, "mods/meoworc/palette.js")));
const { LOOK_ERROR } = await import(pathToFileURL(join(temp, "mods/meoworc/look.js")));
const { face } = await import(pathToFileURL(join(temp, "mods/meoworc/avatar.js")));
const { TerminalHead } = await import(pathToFileURL(join(temp, "mods/meoworc/cards.js")));
const { faceFrom, faceOf, ORIGINAL_PHOTOS } = await import(pathToFileURL(join(temp, "mods/meoworc/names.js")));
const { FULL_LIST, KEEP_ONE, MAX_PHOTOS, PHOTO_NOTE, PHOTO_RULE, ownName, photoPath } = await import(pathToFileURL(join(temp, "mods/meoworc/avatar-model.js")));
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

function world({ spaces = twoSpaces(), shared: start = {}, pickAnswers = [], pickSoundAnswers = [], files = {}, layoutOptions = {}, appHome = "/app", checking = false, settings: zoomSettings = {} } = {}) {
  const state = {
    spaces, panes: threePanes(), agents: [], terminals: [], machines: [{ name: null }], appHome, pickSoundAnswers,
    page: "work", pickAnswers, runs: [], overlays: [], files: { ...files }, layoutOptions, checking, settings: zoomSettings,
    shared: { "meoworc.setup": { jira: false, slack: false, closed: true }, ...start },
    exec: async (cmd, args) => {
      (state.execs ??= []).push([cmd, args]);
      if (/python/i.test(String(cmd)) && Array.isArray(args) && /(?:sounds|avatars)\.py$/.test(String(args[0]))) {
        // The app's mods folder is the test copy: <app home>/mods/meoworc/<name>.py -> <temp>/mods/meoworc/<name>.py.
        const base = String(args[0]).split(/[\\/]/).pop();
        const runner = join(temp, "mods/meoworc", base);
        const r = python([runner, ...args.slice(1)]);
        return { code: r.status ?? 1, stdout: r.stdout, stderr: r.stderr };
      }
      return { code: 0, stdout: "", stderr: "" };
    },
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
  assert.ok(byId(tree, "look-dark") && byId(tree, "look-appearance"));
  assert.equal(byId(tree, "look-dark").labels[0], "Show dark pages");
  const iconPath = (node) => { let path = null; const walkI = (n) => { if (!n || typeof n === "string") return; if (n.attrs?.path?.includes("/icons/")) path = n.attrs.path; for (const k of n.kids ?? []) walkI(k); }; walkI(node); return path; };
  assert.match(iconPath(byId(tree, "look-dark")), /moon\.svg$/);
  assert.equal(byId(tree, "look-appearance").labels[0], "Appearance");
  assert.equal(byId(tree, "look-appearance").attrs.tooltip, "Appearance");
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

test("the palette button opens Appearance: Colours (Main, Second, Links) with the example beside them, then Sounds, a scroll body with its bar, reset, Cancel and Save", async () => {
  setLook({ dark: false, colours: null });
  const w = world({ files: { "/app/settings.json": '{"zoom": 1, "sounds": {"enabled": true}}' } });
  const tree = draw(w.sidebar, w.ctx);
  // The dialog takes the size its rows need; a smaller window makes it shrink (height and width), so the
  // body scrolls and Cancel and Save stay inside the window.
  const root = byId(tree, "sidebar-root");
  assert.equal(typeof root.attrs.on_size_change, "function", "the sidebar tracks its height (the window's, less the padding)");
  // Unknown size (never reported): a safe smaller size, so the dialog scrolls rather than being cut.
  byId(tree, "look-appearance").handlers.click({}, w.ctx.cx);
  assert.equal(w.state.overlays.at(-1).height, APPEARANCE_SAFE_HEIGHT, "no height known yet: the safe smaller height");
  assert.equal(w.state.overlays.at(-1).width, APPEARANCE_SAFE_WIDTH, "no window width known yet: the safe smaller width");
  assert.ok(APPEARANCE_SAFE_HEIGHT < APPEARANCE_HEIGHT && APPEARANCE_SAFE_WIDTH < APPEARANCE_WIDTH, "the safe sizes are smaller than the full ones");
  root.attrs.on_size_change({ width: 240, height: 799 });
  rememberWindow({ width: 1280 });
  byId(tree, "look-appearance").handlers.click({}, w.ctx.cx);
  assert.deepEqual(w.state.overlays.at(-1), { mod: "meoworc", kind: "dialog", frame: "none", width: APPEARANCE_WIDTH, height: APPEARANCE_HEIGHT, props: { part: "appearance" } });
  root.attrs.on_size_change({ width: 240, height: 500 });
  byId(tree, "look-appearance").handlers.click({}, w.ctx.cx);
  assert.equal(w.state.overlays.at(-1).height, 480, "a 520 px window (sidebar 500) leaves room for a 480 px dialog");
  root.attrs.on_size_change({ width: 240, height: 280 });
  byId(tree, "look-appearance").handlers.click({}, w.ctx.cx);
  assert.equal(w.state.overlays.at(-1).height, 260, "a very short window never gets a negative size (the body scrolls inside 260)");
  root.attrs.on_size_change({ width: 240, height: 799 });

  const dialog = new Appearance(w.ctx.cx);
  await w.ctx.settle();
  const drawD = () => dialog.render(w.ctx.cx);
  let d = drawD();
  assert.equal(byId(d, "appearance-title").text, "Appearance");
  assert.equal(byId(d, "colours-section").text, "Colours");
  assert.equal(byId(d, "sounds-section").text, "Sounds");
  assert.match(text(d), /Main \(lime\)/); assert.match(text(d), /Second \(lavender\)/); assert.match(text(d), /Links/);
  assert.equal(byId(d, "link-note")?.text, "For link buttons and badges. Links inside messages keep the original colour.");
  assert.equal(byId(d, "sounds-note").text, "Sounds are a Herdr setting for all of Herdr, not only this layout.");
  assert.equal(byId(d, "sounds-off"), null, "sounds are on in settings: no line about them");
  for (const [row, swatches] of [["main", ["#D4EE5B", "#FFB020", "#FF6B6B", "#4FD1C5", "#60A5FA", "#F472B6"]], ["second", ["#B9B3F8", "#A78BFA", "#38BDF8", "#34D399", "#FB923C", "#F472B6"]], ["link", ["#6B4FD8", "#3B82F6", "#0EA5E9", "#10B981", "#F59E0B", "#EC4899"]]]) {
    for (const hex of swatches) assert.ok(byId(d, `${row}-swatch-${hex}`), `${row} swatch ${hex}`);
  }
  // The first frame (no width reported yet) stacks the example; once the wide dialog reports its size, the
  // example stands beside the colours.
  byId(d, "appearance-dialog").attrs.on_size_change({ width: APPEARANCE_WIDTH, height: APPEARANCE_HEIGHT }, w.ctx.cx);
  d = drawD();
  // The body scrolls with its bar always shown (a cut row looks like scrolling); in a wide dialog the example
  // stands beside the colours.
  const body = byId(d, "appearance-body");
  assert.ok(body && body.attrs.min_h === 0 && "flex_1" in body.attrs && "overflow_y_scrollbar" in body.attrs && body.attrs.mode === "always", "the body scrolls and shows its bar when it does");
  assert.ok(byId(body, "avatars-section") && byId(body, "avatar-row") && byId(body, "avatars-rule") && byId(body, "avatars-note") && byId(body, "avatars-original"), "the three parts stand in the scrollable body: Colours, Sounds, Worker photos");
  assert.ok("overflow_x_scroll" in byId(body, "avatar-row").attrs, "the photo row scrolls sideways inside the body");
  const twoUp = body.kids.find((k) => k.tag === "h_flex" && (k.kids ?? []).some((c) => c.elId === "colour-example"));
  assert.ok(twoUp, "the example sits beside the colours, which saves height");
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
  // Back to the original colours: all three boxes say so; sounds are not touched by it.
  byId(drawD(), "appearance-reset").handlers.click({}, w.ctx.cx);
  assert.equal(dialog.hex.main.value(), ORIGINAL.main); assert.equal(dialog.hex.second.value(), ORIGINAL.second);
  assert.equal(dialog.hex.link.value(), originalLink());
  await press(byId(drawD(), "appearance-save"), w.ctx);
  assert.deepEqual(w.state.shared["meoworc.colours"], { main: ORIGINAL.main, second: ORIGINAL.second, link: null }, "back to original saves the link as unset");
  assert.equal(w.state.writes?.length ?? 0, 0, "no settings write when no sound changed");

  // Save stores valid hex only (null = original) for all three, keeps it in shared state and shows it at once.
  dialog.hex.main.set_value("#ff0000"); for (const cb of dialog.hex.main.listeners.change) cb({}, w.ctx.cx);
  dialog.hex.second.set_value("not a colour"); for (const cb of dialog.hex.second.listeners.change) cb({}, w.ctx.cx);
  dialog.hex.link.set_value("#abc123"); for (const cb of dialog.hex.link.listeners.change) cb({}, w.ctx.cx);
  await press(byId(drawD(), "appearance-save"), w.ctx);
  assert.deepEqual(w.state.shared["meoworc.colours"], { main: "#FF0000", second: null, link: "#ABC123" });
  assert.equal(C.main, "#FF0000"); assert.equal(C.second, ORIGINAL.second);
  assert.equal(C.linkWash, linkColours("#ABC123").back, "the badge background follows the saved link");
  assert.equal(C.linkBack, "#ECE9FD", "the prose highlight stays the light purple with an own link");
  assert.equal(C.link, linkColours("#ABC123").ink, "the link ink is the saved colour adjusted to read");

  // Old saved colours without a link stay valid: the link is the original (or its dark-page original).
  const w2 = world({ shared: { "meoworc.colours": { main: "#00AA55", second: null } } });
  const dialog2 = new Appearance(w2.ctx.cx);
  await w2.ctx.settle();
  assert.equal(dialog2.hex.link.value(), originalLink(), "no saved link shows the original");
  dialog2.hex.main.set_value("#123456"); for (const cb of dialog2.hex.main.listeners.change) cb({}, w2.ctx.cx);
  assert.equal(C.main, "#123456");
  assert.equal(C.link, "#6B4FD8", "the old saved colours keep the original link");
  byId(dialog2.render(w2.ctx.cx), "appearance-cancel").handlers.click({}, w2.ctx.cx);
  assert.equal(C.main, "#00AA55");
  assert.equal(w2.state.shared["meoworc.colours"].main, "#00AA55");
  // A link set in dark pages uses the dark original and the dark derived background; prose keeps the light highlight.
  setLook({ dark: true, colours: null });
  assert.equal(C.link, "#C9C4FF"); assert.equal(C.linkWash, "#2E2B45", "original dark link keeps 1.1.1's colours");
  assert.equal(C.linkBack, "#ECE9FD", "prose highlight is the light purple in dark pages too");
  dialog.hex.link.set_value("#FFD400"); for (const cb of dialog.hex.link.listeners.change) cb({}, w.ctx.cx);
  d = drawD();
  assert.ok(contrast(byId(d, "example-link").attrs.text_color, byId(d, "example-link").attrs.bg) >= 4.5, "the example link reads in dark pages with an own colour");
  setLook({ dark: false, colours: null });
});

/** A made-up MP3: n MPEG1 Layer III frames of 417 bytes (128 kbps, 44100 Hz). */
const mp3 = (n = 3, seed = 0) => {
  const b = new Uint8Array(n * 417);
  for (let i = 0; i < n; i++) { const o = i * 417; b[o] = 0xff; b[o + 1] = 0xfb; b[o + 2] = 0x90; b[o + 3] = 0x00; }
  b[b.length - 1] = seed;
  return b;
};
const listDir = (dir) => { try { return readdirSync(dir).sort(); } catch { return []; } };
const shortHash = (data) => { let h = 0x811c9dc5; for (const byte of data) { h ^= byte; h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8, "0"); };
const rel = (role, bytes) => `sounds/meoworc-${role === "blocked" ? "needs-you" : "done"}-${shortHash(bytes)}.mp3`;

test("Appearance sounds: the saved names or Original, Play, Choose file…, Original, a missing file, and sounds off", async () => {
  const app = mkdtempSync(join(tmpdir(), "bento app "));
  mkdirSync(join(app, "sounds"), { recursive: true });
  const ownOld = Buffer.from(mp3(2, 1));
  writeFileSync(join(app, "sounds", "meoworc-needs-you-aaaaaaaa.mp3"), ownOld);
  writeFileSync(join(app, "zap.mp3"), Buffer.from(mp3(2, 2)));
  const settings = '{\n  "zoom": 1,\n  "sounds": {\n    "enabled": true,\n    "blocked": "sounds/meoworc-needs-you-aaaaaaaa.mp3",\n    "done": "zap.mp3",\n    "extra": { "mine": true }\n  }\n}\n';
  const w = world({ appHome: app, files: { [`${app}/settings.json`]: settings } });
  const dialog = new Appearance(w.ctx.cx);
  await w.ctx.settle();
  let d = dialog.render(w.ctx.cx);
  assert.equal(byId(d, "sound-blocked-name").text, "meoworc-needs-you-aaaaaaaa.mp3");
  assert.equal(byId(d, "sound-done-name").text, "zap.mp3");
  assert.ok(byId(d, "sound-blocked-play") && byId(d, "sound-blocked-choose") && byId(d, "sound-blocked-original"), "each sound row has Play, Choose file… and Original");
  assert.ok(byId(d, "sound-done-play") && byId(d, "sound-done-choose") && byId(d, "sound-done-original"));
  assert.equal(byId(d, "sound-blocked-missing"), null);
  // Play plays the file in use (Herdr does the playing; we only pass the saved value).
  byId(d, "sound-blocked-play").handlers.click({}, w.ctx.cx);
  assert.deepEqual(w.state.played, ["sounds/meoworc-needs-you-aaaaaaaa.mp3"]);
  byId(d, "sound-done-play").handlers.click({}, w.ctx.cx);
  assert.deepEqual(w.state.played.slice(-1), ["zap.mp3"]);

  // Choose file…: a valid MP3 with an odd name (spaces, a quote, non-Latin) is taken, not saved yet; Play plays it.
  const clips = mkdtempSync(join(tmpdir(), "bento clips "));
  const oddName = "My chime '1' – 钟.mp3";
  writeFileSync(join(clips, oddName), Buffer.from(mp3(3, 9)));
  w.state.pickSoundAnswers.push([join(clips, oddName)]);
  byId(d, "sound-blocked-choose").handlers.click({}, w.ctx.cx);
  await w.ctx.settle();
  d = dialog.render(w.ctx.cx);
  assert.deepEqual(w.state.soundPicks.at(-1), { prompt: "Choose a sound", multiple: false }, "the computer's picker, one file");
  assert.equal(byId(d, "sound-blocked-name").text, oddName, "the chosen file's name shows at once");
  byId(d, "sound-blocked-play").handlers.click({}, w.ctx.cx);
  assert.deepEqual(w.state.played.slice(-1), [join(clips, oddName)], "Play plays the chosen file before it is saved");
  assert.equal(w.state.writes?.length ?? 0, 0, "nothing is saved before Save");
  assert.deepEqual(listDir(join(app, "sounds")), ["meoworc-needs-you-aaaaaaaa.mp3"], "nothing is copied before Save");

  // A file that is not an MP3, and one over 5 MB, say so in the row and leave the choice as it was.
  const junk = join(clips, "notes.txt"); writeFileSync(junk, "just words");
  w.state.pickSoundAnswers.push([junk]);
  byId(d, "sound-done-choose").handlers.click({}, w.ctx.cx);
  await w.ctx.settle();
  d = dialog.render(w.ctx.cx);
  assert.equal(byId(d, "sound-done-error").text, NOT_MP3);
  assert.equal(byId(d, "sound-done-name").text, "zap.mp3");
  const big = new Uint8Array(5 * 1024 * 1024 + 1);
  const bigPath = join(clips, "big.mp3"); writeFileSync(bigPath, big);
  w.state.pickSoundAnswers.push([bigPath]);
  byId(d, "sound-done-choose").handlers.click({}, w.ctx.cx);
  await w.ctx.settle();
  assert.equal(byId(dialog.render(w.ctx.cx), "sound-done-error").text, TOO_BIG);
  // A picked file that cannot be read says so.
  w.state.pickSoundAnswers.push([join(clips, "no-such-file.mp3")]);
  byId(d, "sound-done-choose").handlers.click({}, w.ctx.cx);
  await w.ctx.settle();
  assert.equal(byId(dialog.render(w.ctx.cx), "sound-done-error").text, READ_ERROR);

  // Cancel changes nothing: no copy, no settings write, no colours.
  byId(d, "sound-blocked-name");
  await press(byId(dialog.render(w.ctx.cx), "appearance-cancel"), w.ctx);
  assert.equal(w.state.writes?.length ?? 0, 0);
  assert.deepEqual(listDir(join(app, "sounds")), ["meoworc-needs-you-aaaaaaaa.mp3"]);
  assert.equal(w.state.files[`${app}/settings.json`], settings);

  // A saved file that is missing is said so in the row and Original is offered; Play does nothing for it.
  const goneSettings = '{"sounds": {"enabled": true, "blocked": "sounds/gone.mp3"}}';
  const w2 = world({ appHome: app, files: { [`${app}/settings.json`]: goneSettings } });
  const d2 = new Appearance(w2.ctx.cx); await w2.ctx.settle();
  const tree2 = d2.render(w2.ctx.cx);
  assert.equal(byId(tree2, "sound-blocked-name").text, "gone.mp3");
  assert.match(byId(tree2, "sound-blocked-missing").text, /missing/);
  assert.ok(byId(tree2, "sound-blocked-original"), "Original is offered");
  assert.equal(typeof byId(tree2, "sound-blocked-play").handlers.click, "undefined", "Play is off for a file that is gone");
  assert.equal(byId(tree2, "sound-done-name").text, "Original");
  assert.equal(byId(tree2, "sound-done-original"), null, "no own file on Done, so no Original button");
  byId(tree2, "sound-done-play").handlers.click({}, w2.ctx.cx);
  assert.deepEqual(w2.state.played, ["done"], "Play on Original plays Herdr's own sound");

  // Sounds off in Herdr: one line pointing to Herdr's Settings > Alerts; enabled is never touched.
  const off = '{"sounds": {"enabled": false}}';
  const w3 = world({ appHome: app, files: { [`${app}/settings.json`]: off } });
  const d3 = new Appearance(w3.ctx.cx); await w3.ctx.settle();
  const tree3 = d3.render(w3.ctx.cx);
  assert.equal(byId(tree3, "sounds-off").text, "Sounds are off in Herdr. Turn them on in Herdr's Settings > Alerts.");
  assert.equal(byId(tree3, "sound-blocked-name").text, "Original"); assert.equal(byId(tree3, "sound-done-name").text, "Original");
});

test("Appearance Save: copies the MP3 under our name, writes the relative paths, keeps enabled and unknown keys, removes only the key on Original, deletes only our old copies", async () => {
  const app = mkdtempSync(join(tmpdir(), "bento save "));
  mkdirSync(join(app, "sounds"), { recursive: true });
  const oldOwn = Buffer.from(mp3(2, 1));
  writeFileSync(join(app, "sounds", "meoworc-needs-you-aaaaaaaa.mp3"), oldOwn);
  writeFileSync(join(app, "sounds", "meoworc-done-bbbbbbbb.mp3"), Buffer.from(mp3(2, 5)));
  writeFileSync(join(app, "zap.mp3"), Buffer.from(mp3(2, 2)));
  const before = '{\n  "zoom": 1,\n  "sounds": {\n    "enabled": true,\n    "blocked": "sounds/meoworc-needs-you-aaaaaaaa.mp3",\n    "done": "sounds/meoworc-done-bbbbbbbb.mp3",\n    "extra": { "mine": true }\n  }\n}\n';
  const clips = mkdtempSync(join(tmpdir(), "bento clips2 "));
  const newBytes = Buffer.from(mp3(4, 7));
  const newFile = join(clips, "New chime.mp3"); writeFileSync(newFile, newBytes);
  const w = world({ appHome: app, files: { [`${app}/settings.json`]: before }, shared: { "meoworc.setup": { jira: false, slack: false, closed: true } } });
  const dialog = new Appearance(w.ctx.cx);
  await w.ctx.settle();
  let d = dialog.render(w.ctx.cx);
  // Choose a new Needs you sound; press Original on Done (its old file is our own copy and must go).
  w.state.pickSoundAnswers.push([newFile]);
  byId(d, "sound-blocked-choose").handlers.click({}, w.ctx.cx);
  await w.ctx.settle();
  byId(dialog.render(w.ctx.cx), "sound-done-original").handlers.click({}, w.ctx.cx);
  d = dialog.render(w.ctx.cx);
  assert.equal(byId(d, "sound-done-name").text, "Original");
  assert.equal(byId(d, "sound-done-original"), null, "Original is the sound now, so its button is gone");
  // Colours are saved with the same Save.
  dialog.hex.link.set_value("#0EA5E9"); for (const cb of dialog.hex.link.listeners.change) cb({}, w.ctx.cx);
  await press(byId(dialog.render(w.ctx.cx), "appearance-save"), w.ctx);
  const relPath = rel("blocked", newBytes);
  assert.equal(relPath, `sounds/meoworc-needs-you-${shortHash(newBytes)}.mp3`);
  assert.equal(w.state.writes.length, 1, "one settings write");
  assert.equal(w.state.writes[0][0], `${app}/settings.json`);
  assert.equal(w.state.writes[0][2], before, "written with compare-and-swap against the old text");
  const after = w.state.writes[0][1];
  assert.match(after, new RegExp(`"blocked": "${relPath.replaceAll("/", "\\/")}"`), "the copied file is named relative to the app's folder");
  assert.equal(/"done"/.test(after), false, "Original removed only the done key");
  assert.match(after, /"enabled": true/); assert.match(after, /"extra": \{ "mine": true \}/);
  assert.match(after, /"zoom": 1/);
  assert.equal(/^\{[\s\S]*"sounds": \{\n    "enabled": true,\n    "blocked"/.test(after), true, "the file keeps its own layout around the edit");
  assert.deepEqual(readFileSync(join(app, relPath)), newBytes, "the chosen MP3 was copied under our name");
  assert.deepEqual(listDir(join(app, "sounds")), [`meoworc-needs-you-${shortHash(newBytes)}.mp3`], "the old own copies no longer named are gone");
  assert.ok(existsSync(join(app, "zap.mp3")), "a file the person chose earlier by hand is never deleted");
  assert.deepEqual(w.state.shared["meoworc.colours"], { main: ORIGINAL.main, second: ORIGINAL.second, link: "#0EA5E9" }, "colours save with the same Save");

  // Original on a hand-written path removes only the key and keeps the file.
  const hand = '{"sounds": {"blocked": "zap.mp3"}}';
  const w2 = world({ appHome: app, files: { [`${app}/settings.json`]: hand } });
  const d2 = new Appearance(w2.ctx.cx); await w2.ctx.settle();
  assert.equal(byId(d2.render(w2.ctx.cx), "sound-blocked-name").text, "zap.mp3");
  byId(d2.render(w2.ctx.cx), "sound-blocked-original").handlers.click({}, w2.ctx.cx);
  await press(byId(d2.render(w2.ctx.cx), "appearance-save"), w2.ctx);
  assert.equal(w2.state.writes.length, 1);
  assert.deepEqual(JSON.parse(w2.state.writes[0][1]), { sounds: {} }, "Original removes only that key");
  assert.ok(existsSync(join(app, "zap.mp3")), "the hand-written file stays");

  // A stale settings file is tried once more.
  const w3 = world({ appHome: app, files: { [`${app}/settings.json`]: '{"sounds": {"enabled": true}}' } });
  w3.state.writeFailOnce = 1;
  const d3 = new Appearance(w3.ctx.cx); await w3.ctx.settle();
  w3.state.pickSoundAnswers.push([newFile]);
  byId(d3.render(w3.ctx.cx), "sound-done-choose").handlers.click({}, w3.ctx.cx);
  await w3.ctx.settle();
  await press(byId(d3.render(w3.ctx.cx), "appearance-save"), w3.ctx);
  assert.equal(w3.state.writes.length, 2, "written again after a stale snapshot");
  assert.equal(JSON.parse(w3.state.writes[1][1]).sounds.done, rel("done", newBytes));

  // A Save that cannot write settings.json leaves the old sound working: a fresh copy does not stay, an error shows.
  const freshBytes4 = mp3(5, 21);
  const freshFile4 = join(clips, "fresh4.mp3"); writeFileSync(freshFile4, freshBytes4);
  const w4 = world({ appHome: app, files: { [`${app}/settings.json`]: "{ nope" } });
  w4.state.pickSoundAnswers.push([freshFile4]);
  const d4 = new Appearance(w4.ctx.cx); await w4.ctx.settle();
  byId(d4.render(w4.ctx.cx), "sound-done-choose").handlers.click({}, w4.ctx.cx);
  await w4.ctx.settle();
  await press(byId(d4.render(w4.ctx.cx), "appearance-save"), w4.ctx);
  assert.equal(w4.state.writes?.length ?? 0, 0, "a file that is not JSON is never written");
  assert.equal(byId(d4.render(w4.ctx.cx), "appearance-error").text, SAVE_ERROR);
  assert.equal(w4.state.files[`${app}/settings.json`], "{ nope");
  assert.equal(listDir(join(app, "sounds")).includes(rel("done", freshBytes4).slice(7)), false, "the fresh copy is removed again when settings could not be written");
  // Retrying twice and still stale also fails cleanly.
  const w5 = world({ appHome: app, files: { [`${app}/settings.json`]: '{"sounds": {"enabled": true}}' } });
  w5.state.writeFailOnce = 2;
  w5.state.pickSoundAnswers.push([newFile]);
  const d5 = new Appearance(w5.ctx.cx); await w5.ctx.settle();
  byId(d5.render(w5.ctx.cx), "sound-done-choose").handlers.click({}, w5.ctx.cx);
  await w5.ctx.settle();
  await press(byId(d5.render(w5.ctx.cx), "appearance-save"), w5.ctx);
  assert.equal(w5.state.writes.length, 2);
  assert.equal(byId(d5.render(w5.ctx.cx), "appearance-error").text, SAVE_ERROR);
  assert.equal(w5.state.files[`${app}/settings.json`], '{"sounds": {"enabled": true}}', "settings unchanged after a failed Save");
  // A copy that fails to write says so and never touches settings.json (here the sounds name is a plain file).
  const app6 = mkdtempSync(join(tmpdir(), "bento nockopysnds "));
  writeFileSync(join(app6, "sounds"), "not a folder");
  const w6 = world({ appHome: app6, files: { [`${app6}/settings.json`]: '{"sounds": {"enabled": true}}' } });
  w6.state.pickSoundAnswers.push([newFile]);
  const d6 = new Appearance(w6.ctx.cx); await w6.ctx.settle();
  byId(d6.render(w6.ctx.cx), "sound-done-choose").handlers.click({}, w6.ctx.cx);
  await w6.ctx.settle();
  await press(byId(d6.render(w6.ctx.cx), "appearance-save"), w6.ctx);
  assert.equal(byId(d6.render(w6.ctx.cx), "appearance-error").text, COPY_ERROR);
  assert.equal(w6.state.writes?.length ?? 0, 0, "settings.json is not written when the copy failed");
  assert.equal(w6.state.files[`${app6}/settings.json`], '{"sounds": {"enabled": true}}');
});

test("Appearance: in a narrow dialog the example goes under the colours, so swatches and example never overlap", async () => {
  setLook({ dark: false, colours: null });
  const w = world({ files: { "/app/settings.json": "{}" } });
  const dialog = new Appearance(w.ctx.cx); await w.ctx.settle();
  const root = byId(dialog.render(w.ctx.cx), "appearance-dialog");
  assert.equal(typeof root.attrs.on_size_change, "function", "the dialog tracks its own width");
  const beside = (tree) => byId(tree, "appearance-body").kids.some((k) => k.tag === "h_flex" && (k.kids ?? []).some((c) => c.elId === "colour-example"));
  const stackOf = (tree) => byId(tree, "appearance-body").kids.find((k) => k.tag === "v_flex" && (k.kids ?? []).some((c) => c.elId === "colour-example"));
  // The first frame, before Herdr reports a size: stacked, as with the safe 420-px dialog.
  let d = dialog.render(w.ctx.cx);
  assert.equal(beside(d), false, "first frame: nothing is squeezed beside the colours");
  assert.ok(stackOf(d), "first frame: colours and example stack in a column");
  // A wide dialog (600 px at zoom 1): beside the colours.
  root.attrs.on_size_change({ width: 600, height: 570 }, w.ctx.cx);
  d = dialog.render(w.ctx.cx);
  assert.ok(beside(d), "wide: the example is beside the colours");
  assert.equal(byId(d, "colour-example").attrs.w, 190);
  // A narrow dialog (e.g. 340 px): the colour rows take the full width and the example sits below them.
  root.attrs.on_size_change({ width: 340, height: 480 }, w.ctx.cx);
  d = dialog.render(w.ctx.cx);
  const stack = stackOf(d);
  assert.equal(beside(d), false, "narrow: nothing stands beside the colours");
  assert.ok(stack, "narrow: colours and example stack in a column");
  assert.ok(byId(stack.kids[0], "main-hex") && byId(stack.kids[0], "main-swatch-#D4EE5B") && byId(stack.kids[0], "link-note"), "the colour rows come first, whole");
  assert.equal(stack.kids[1].elId, "colour-example");
  assert.ok("w_full" in stack.kids[1].attrs && !("w" in stack.kids[1].attrs), "the example takes the dialog's width below the rows");
  assert.ok("w_full" in stack.attrs && !("flex_1" in stack.attrs) || "w_full" in stack.attrs, "the stack fills the dialog width");
  // Back to wide: beside the colours again.
  root.attrs.on_size_change({ width: 600, height: 560 }, w.ctx.cx);
  assert.ok(beside(dialog.render(w.ctx.cx)), "wide again: beside");
});

test("Appearance: the measured width is divided by the zoom, an unknown width stacks, and a crossing redraws once, never in a loop", async () => {
  setLook({ dark: false, colours: null });
  const beside = (tree) => byId(tree, "appearance-body").kids.some((k) => k.tag === "h_flex" && (k.kids ?? []).some((c) => c.elId === "colour-example"));
  for (const zoom of [1, 1.25, 1.5, 2]) {
    const w = world();
    w.state.settings = { zoom };
    const dialog = new Appearance(w.ctx.cx); await w.ctx.settle();
    let notes = 0;
    const cx = { notify() { notes++; } };
    let tree = dialog.render(w.ctx.cx);
    const root = byId(tree, "appearance-dialog");
    assert.equal(beside(tree), false, `zoom ${zoom}: the first frame (no width reported yet) stacks`);
    // Herdr reports window px, zoom included: a 480-px dialog is narrow at every zoom.
    root.attrs.on_size_change({ width: 480 * zoom, height: 500 * zoom }, cx);
    tree = dialog.render(w.ctx.cx);
    assert.equal(beside(tree), false, `zoom ${zoom}: a 480-px wide dialog stacks, whatever the zoom`);
    assert.equal(notes, 0, `zoom ${zoom}: reporting a width that keeps it stacked redraws nothing`);
    // A 600-px dialog is wide at every zoom.
    root.attrs.on_size_change({ width: 600 * zoom, height: 570 * zoom }, cx);
    tree = dialog.render(w.ctx.cx);
    assert.ok(beside(tree), `zoom ${zoom}: a 600-px wide dialog puts the example beside the colours`);
    assert.equal(notes, 1, `zoom ${zoom}: crossing the limit redraws once`);
    // The same size again (the layout pass after that redraw) changes nothing: no endless redraw.
    root.attrs.on_size_change({ width: 600 * zoom, height: 570 * zoom }, cx);
    assert.equal(notes, 1, `zoom ${zoom}: the same width notifies nobody again`);
    // Back under the limit redraws once too, and the same again does not.
    root.attrs.on_size_change({ width: 480 * zoom, height: 500 * zoom }, cx);
    assert.equal(notes, 2, `zoom ${zoom}: crossing back redraws once`);
    root.attrs.on_size_change({ width: 480 * zoom, height: 500 * zoom }, cx);
    assert.equal(notes, 2, `zoom ${zoom}: never more`);
  }
  // Widths from the review and around the limit: the width is taken back to script px before comparing.
  for (const [zoom, width, wide] of [[1.5, 570, false], [1.25, 615, false], [1, 500, false], [2, 960, false], [1, 560, true], [1, 559, false], [1.25, 700, true], [2, 1119, false], [2, 1120, true]]) {
    const w = world(); w.state.settings = { zoom };
    const dialog = new Appearance(w.ctx.cx); await w.ctx.settle();
    byId(dialog.render(w.ctx.cx), "appearance-dialog").attrs.on_size_change({ width, height: 500 }, w.ctx.cx);
    assert.equal(beside(dialog.render(w.ctx.cx)), wide, `zoom ${zoom}, width ${width}: ${wide ? "beside" : "stacked"}`);
  }
});

test("the Appearance dialog's height and width follow the window and the zoom, and never exceed the window less the margin", async () => {
  const w = world();
  const open = () => { byId(draw(w.sidebar, w.ctx), "look-appearance").handlers.click({}, w.ctx.cx); return w.state.overlays.at(-1); };
  const root = byId(draw(w.sidebar, w.ctx), "sidebar-root");
  rememberWindow(null);
  assert.equal(windowWidthNow(), null, "nothing reported yet");
  assert.equal(open().height, APPEARANCE_SAFE_HEIGHT, "height unknown: the safe smaller height");
  assert.equal(open().width, APPEARANCE_SAFE_WIDTH, "window width unknown: the safe smaller width");
  assert.ok(APPEARANCE_SAFE_WIDTH < APPEARANCE_WIDTH && APPEARANCE_SAFE_HEIGHT < APPEARANCE_HEIGHT, "the safe sizes are smaller than the full ones");
  for (const zoom of [0.5, 1, 1.25, 2, 3]) {
    w.state.settings = { zoom };
    rememberWindow({ width: 1280 * zoom });
    root.attrs.on_size_change({ width: 240 * zoom, height: 799 * zoom });
    let o = open();
    assert.equal(o.height, APPEARANCE_HEIGHT, `zoom ${zoom}: a full window gets the height the rows need`);
    assert.equal(o.width, APPEARANCE_WIDTH, `zoom ${zoom}: a full window gets the full width`);
    // Sizes come in zoomed px, as topbar.resized reads them: divide by the zoom.
    root.attrs.on_size_change({ width: 240 * zoom, height: 500 * zoom });
    rememberWindow({ width: 500 * zoom });
    o = open();
    assert.equal(o.height, 480, `zoom ${zoom}: height is the sidebar's height / zoom less the 20 px margin`);
    assert.equal(o.width, 480, `zoom ${zoom}: width is the top bar's width / zoom less the 20 px margin`);
    assert.ok(o.width <= 500 - 20, `zoom ${zoom}: never wider than the window less the margin`);
    root.attrs.on_size_change({ width: 240 * zoom, height: 280 * zoom });
    rememberWindow({ width: 400 * zoom });
    o = open();
    assert.equal(o.height, 260, `zoom ${zoom}: a short window gets a small height, never a negative one`);
    assert.equal(o.width, 380, `zoom ${zoom}: a narrow window narrows the dialog`);
    assert.ok(o.width <= 400 - 20, `zoom ${zoom}: still never wider than the window less the margin`);
  }
  // An odd zoom setting is read as 1.
  w.state.settings = { zoom: 0 };
  root.attrs.on_size_change({ width: 240, height: 500 });
  rememberWindow({ width: 500 });
  assert.equal(open().height, 480); assert.equal(open().width, 480);
  rememberWindow(null); w.state.settings = {};
});

test("Appearance Save: a failed Save removes only copies made in that Save; pre-existing copies and a same-hash copy stay; no sweep when settings cannot be parsed", async () => {
  const clips = mkdtempSync(join(tmpdir(), "bento fsave clips "));
  const makeClip = (name, bytes) => { const p = join(clips, name); writeFileSync(p, bytes); return p; };
  const freshBytes = mp3(3, 9);
  const freshFile = makeClip("fresh.mp3", freshBytes);
  // 1. settings.json is not JSON: no write, no sweep of old copies, the fresh copy is removed.
  {
    const app = mkdtempSync(join(tmpdir(), "bento fsave1 "));
    mkdirSync(join(app, "sounds"), { recursive: true });
    const old = "meoworc-needs-you-aaaaaaaa.mp3", oldDone = "meoworc-done-bbbbbbbb.mp3";
    writeFileSync(join(app, "sounds", old), "old"); writeFileSync(join(app, "sounds", oldDone), "old");
    const w = world({ appHome: app, files: { [`${app}/settings.json`]: "{ nope" } });
    const d = new Appearance(w.ctx.cx); await w.ctx.settle();
    w.state.pickSoundAnswers.push([freshFile]);
    byId(d.render(w.ctx.cx), "sound-done-choose").handlers.click({}, w.ctx.cx); await w.ctx.settle();
    await press(byId(d.render(w.ctx.cx), "appearance-save"), w.ctx);
    assert.equal(w.state.writes?.length ?? 0, 0);
    assert.equal(byId(d.render(w.ctx.cx), "appearance-error").text, SAVE_ERROR);
    assert.deepEqual(listDir(join(app, "sounds")), [old, oldDone].sort(), "no sweep when settings cannot be parsed; the fresh copy is gone");
  }
  // 2. The write fails after a copy: pre-existing own copies stay, the fresh one goes.
  {
    const app = mkdtempSync(join(tmpdir(), "bento fsave2 "));
    mkdirSync(join(app, "sounds"), { recursive: true });
    const old = "meoworc-needs-you-aaaaaaaa.mp3";
    writeFileSync(join(app, "sounds", old), "old");
    const w = world({ appHome: app, files: { [`${app}/settings.json`]: '{"sounds": {"enabled": true}}' } });
    w.state.writeFailOnce = 2;
    const d = new Appearance(w.ctx.cx); await w.ctx.settle();
    w.state.pickSoundAnswers.push([freshFile]);
    byId(d.render(w.ctx.cx), "sound-done-choose").handlers.click({}, w.ctx.cx); await w.ctx.settle();
    await press(byId(d.render(w.ctx.cx), "appearance-save"), w.ctx);
    assert.equal(w.state.writes.length, 2);
    assert.equal(byId(d.render(w.ctx.cx), "appearance-error").text, SAVE_ERROR);
    assert.deepEqual(listDir(join(app, "sounds")), [old], "the old copy stays; the fresh copy is removed");
  }
  // 3. The second copy fails: the first fresh copy is removed too, and nothing old is touched.
  {
    const app = mkdtempSync(join(tmpdir(), "bento fsave3 "));
    mkdirSync(join(app, "sounds"), { recursive: true });
    const old = "meoworc-done-bbbbbbbb.mp3";
    writeFileSync(join(app, "sounds", old), "old");
    const w = world({ appHome: app, files: { [`${app}/settings.json`]: '{"sounds": {"enabled": true}}' } });
    const d = new Appearance(w.ctx.cx); await w.ctx.settle();
    const broken = makeClip("broken.mp3", mp3(2, 12));
    w.state.pickSoundAnswers.push([freshFile], [broken]);
    byId(d.render(w.ctx.cx), "sound-blocked-choose").handlers.click({}, w.ctx.cx); await w.ctx.settle();
    byId(d.render(w.ctx.cx), "sound-done-choose").handlers.click({}, w.ctx.cx); await w.ctx.settle();
    writeFileSync(broken, "now it is words"); // the second file cannot be copied
    await press(byId(d.render(w.ctx.cx), "appearance-save"), w.ctx);
    assert.equal(byId(d.render(w.ctx.cx), "appearance-error").text, NOT_MP3);
    assert.equal(w.state.writes?.length ?? 0, 0);
    assert.deepEqual(listDir(join(app, "sounds")), [old], "the first fresh copy is removed when the second copy fails; the old copy stays");
  }
  // 4. A fresh copy with the same name as one that already existed (same hash) is not ours to remove.
  {
    const app = mkdtempSync(join(tmpdir(), "bento fsave4 "));
    mkdirSync(join(app, "sounds"), { recursive: true });
    const same = rel("done", freshBytes).slice(7);
    const old = "meoworc-needs-you-aaaaaaaa.mp3";
    writeFileSync(join(app, "sounds", same), freshBytes); writeFileSync(join(app, "sounds", old), "old");
    const w = world({ appHome: app, files: { [`${app}/settings.json`]: '{"sounds": {"enabled": true}}' } });
    w.state.writeFailOnce = 2;
    const d = new Appearance(w.ctx.cx); await w.ctx.settle();
    w.state.pickSoundAnswers.push([freshFile]);
    byId(d.render(w.ctx.cx), "sound-done-choose").handlers.click({}, w.ctx.cx); await w.ctx.settle();
    await press(byId(d.render(w.ctx.cx), "appearance-save"), w.ctx);
    assert.equal(byId(d.render(w.ctx.cx), "appearance-error").text, SAVE_ERROR);
    assert.deepEqual(listDir(join(app, "sounds")), [old, same].sort(), "a same-hash file that existed before the Save stays, and no sweep ran");
  }
});

test("Appearance Save: Cancel and a second Save are locked while saving; checking reads nothing", async () => {
  const app = mkdtempSync(join(tmpdir(), "bento busy "));
  const clips = mkdtempSync(join(tmpdir(), "bento busy clips "));
  const src = join(clips, "chime.mp3"); writeFileSync(src, mp3(2, 4));
  const w = world({ appHome: app, files: { [`${app}/settings.json`]: '{"sounds": {"enabled": true}}' } });
  const dialog = new Appearance(w.ctx.cx); await w.ctx.settle();
  dialog.hex.link.set_value("#0EA5E9"); for (const cb of dialog.hex.link.listeners.change) cb({}, w.ctx.cx);
  w.state.pickSoundAnswers.push([src]);
  byId(dialog.render(w.ctx.cx), "sound-done-choose").handlers.click({}, w.ctx.cx);
  await w.ctx.settle();
  const save = byId(dialog.render(w.ctx.cx), "appearance-save"), cancel = byId(dialog.render(w.ctx.cx), "appearance-cancel");
  save.handlers.click({}, w.ctx.cx);
  assert.equal(dialog.busy, true, "the dialog knows it is saving");
  cancel.handlers.click({}, w.ctx.cx); // ignored while saving
  save.handlers.click({}, w.ctx.cx); // ignored while saving
  await w.ctx.settle();
  assert.equal(dialog.busy, false);
  assert.equal(w.state.writes.length, 1, "one settings write; a second Save does nothing");
  assert.equal(w.state.closes, 1, "Cancel did nothing; the finished Save closed the dialog once");
  assert.equal(C.link, linkColours("#0EA5E9").ink, "Cancel did not undo the saved colours");
  assert.deepEqual(w.state.shared["meoworc.colours"], { main: ORIGINAL.main, second: ORIGINAL.second, link: "#0EA5E9" });

  // During herdr-app check nothing is read and no helper runs.
  const c = world({ checking: true, files: { "/app/settings.json": '{"sounds": {"blocked": "sounds/a.mp3"}}' } });
  const d2 = new Appearance(c.ctx.cx); await c.ctx.settle();
  assert.equal((c.state.reads ?? []).length, 0, "no readSounds during check");
  assert.equal((c.state.execs ?? []).length, 0, "no helper during check");
  assert.equal(byId(d2.render(c.ctx.cx), "sound-blocked-name").text, "Original");
});

test("Appearance Save keeps a named sound whose settings path differs in case (Windows)", async () => {
  const app = mkdtempSync(join(tmpdir(), "bento case "));
  mkdirSync(join(app, "sounds"), { recursive: true });
  const doneName = "meoworc-done-bbbbbbbb.mp3";
  writeFileSync(join(app, "sounds", doneName), "old");
  writeFileSync(join(app, "sounds", "meoworc-needs-you-aaaaaaaa.mp3"), "old");
  // Settings names the done copy in upper case; the file on disk is lower case.
  const before = `{"sounds": {"enabled": true, "done": "sounds/${"MEOWORC-DONE-BBBBBBBB.MP3"}", "blocked": "sounds/meoworc-needs-you-aaaaaaaa.mp3"}}`;
  const w = world({ appHome: app, files: { [`${app}/settings.json`]: before } });
  const d = new Appearance(w.ctx.cx); await w.ctx.settle();
  byId(d.render(w.ctx.cx), "sound-blocked-original").handlers.click({}, w.ctx.cx);
  await press(byId(d.render(w.ctx.cx), "appearance-save"), w.ctx);
  assert.equal(w.state.writes.length, 1);
  assert.deepEqual(listDir(join(app, "sounds")), [doneName], "the named copy stays (kept without case); the unnamed old copy is swept after the successful write");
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

// --- Session tokens in the sidebar: the small bare number at the right of a row's line. ---
const ocRow = (more = {}) => ({ day: "2026-12-30", agent: "opencode", session: "a", model: "kimi-k3", long: false, fast: false, cwd: "/code/web", repo: "/code/web", replies: 1, input: 0, write5: 0, write1h: 0, cached: 0, output: 0, cost: 0, ...more });
const usageData = (rows, sessions) => ({
  data: { rows, sessions, skills: [], limits: [], tasks: { plans: {}, done: {}, cards: {} }, skipped: 0, agents: { "claude-code": "ok", codex: "ok", opencode: "ok" } },
  models: new Map(), // every row carries its own recorded cost, so no price list is needed
});
const useUsage = (sidebar, usage) => {
  const feed = sidebar.usage.feed;
  feed.state = { lists: usage ? { usage } : null, asOf: usage ? { usage: Date.now() } : null, loading: false, problem: null };
  feed.version++;
};
const ocAgent = (address, tab, pane, title, more = {}) => ({ address, tab, pane, status: "working", since: null, title, program: { name: "OpenCode", key: "opencode", agent: true, icon: "icons/agents.svg", tint: true }, ...more });
const tokenWorld = () => {
  const w = world();
  w.state.panes = threePanes().map((p) => ({ ...p, cwd: "/code/web" }));
  w.state.spaces = [
    { id: "s1", name: "web", active: true, machine: null, tabs: [tab("t1", "Fix login", { active: true, status: "working" }), tab("t2", "Tests", { status: "working" })] },
    { id: "s2", name: "api", active: false, machine: null, tabs: [tab("t3", "Docs", { status: "working" })] },
  ];
  w.state.agents = [ocAgent("term-t1", "t1", "p-t1", "Add login"), ocAgent("term-t2", "t2", "p-t2", "Tests"), ocAgent("term-t3", "t3", "p-t3", "Docs")];
  return w;
};
const TOKEN_USAGE = usageData([
  ocRow({ session: "a", input: 1_000_000, cached: 29_000_000 }),
  ocRow({ session: "h1", input: 200_000, cached: 1_000_000 }), // a helper of a: counts with its session
  ocRow({ session: "c", input: 820, cached: 999 }),
  ocRow({ session: "d", cached: 4_000_000 }), // cached only: nothing new
], { "opencode:a": { title: "Add login", parent: null }, "opencode:h1": { title: "A helper", parent: "a" }, "opencode:c": { title: "Tests", parent: null }, "opencode:d": { title: "Docs", parent: null } });
const layoutOf = (tree, id) => {
  const a = byId(tree, id).attrs;
  return { min_h: a.min_h, py: a.py, px: a.px, ml: a.ml, gap: a.gap, rounded: a.rounded, h: a.h };
};
const parentOf = (tree, target) => { let found = null; walk(tree, (n) => { if ((n.kids ?? []).includes(target)) found = n; }); return found; };

test("sidebar: every worker row shows its session's new tokens as a bare number; the words are in the tooltip and the screen reader's label", async () => {
  const idle = world();
  const idleWants = idle.sidebar.usage.options.wanted(); // asked while its state is the stand-in's
  const w = tokenWorld(); // its world() sets the stand-in state for the rest of the test
  assert.equal(idleWants, false, "with no agent running the sidebar asks for nothing");
  assert.equal(w.sidebar.usage.options.wanted(), true, "the sidebar asks for usage while an agent runs");
  let tree = draw(w.sidebar, w.ctx);
  assert.equal(ids(tree).filter((id) => id.startsWith("tokens-")).length, 0, "no usage yet: no numbers, no placeholders");
  assert.doesNotMatch(text(tree), /\d+(\.\d+)?[KMBT]\b/, "no number of tokens anywhere before usage is known");

  useUsage(w.sidebar, TOKEN_USAGE);
  tree = draw(w.sidebar, w.ctx);
  const tok1 = byId(tree, "tokens-tab-t1"), tok2 = byId(tree, "tokens-tab-t2");
  // 1.2M: a million new plus its helper's 200K; the words say new and cached, the number is bare.
  assert.ok(tok1, "the first worker has its number");
  assert.equal(text(tok1), "1.2M", "bare number: no word, no icon");
  assert.equal(tok1.kids.length, 0, "no icon or word beside the number");
  const words1 = "1.2M new tokens, 30M cached in this session";
  assert.equal(tok1.labels[0], words1, "the screen reader hears the number in words");
  assert.equal(tok1.attrs.tooltip, words1, "hovering says the same words");
  assert.doesNotMatch(text(byId(tree, "tab-t1")), /tokens|new|token/i, "the row itself shows only the bare number, not the words");
  const row1 = byId(tree, "tab-t1");
  assert.match(row1.labels.join(" "), /1\.2M new tokens, 30M cached in this session/, "the row's own label carries the words too");
  assert.match(row1.attrs.tooltip, /1\.2M new tokens, 30M cached in this session/, "and so does the row's tooltip");
  // 820 stays a plain number; cached-only shows nothing at all (no 0, no dash).
  assert.equal(text(tok2), "820");
  assert.equal(tok2.labels[0], "820 new tokens, 999 cached in this session");
  assert.equal(byId(tree, "tokens-tab-t3"), null, "a session with only cached tokens has no new-token number");
  const row3 = byId(tree, "tab-t3");
  assert.equal(ids(row3).filter((id) => id.startsWith("tokens-")).length, 0, "no placeholder for the worker without new tokens");
  useUsage(w.sidebar, null);
});

test("sidebar: the number sits at the right of the second line (task, else commit and progress), adds no line and no jump", async () => {
  const w = tokenWorld();
  const without = draw(w.sidebar, w.ctx);
  const side = w.sidebar;
  // A commit for the rows, so the row without a task has its commit line too.
  side.commits.found.set("\n/code/web", { id: "a1b2c3d", subject: "Add login" });
  const bare = draw(side, w.ctx);
  useUsage(side, TOKEN_USAGE);
  const tree = draw(side, w.ctx);

  // tab t1 has a task: the number is at the right of that task line (the row's second line).
  const tok1 = byId(tree, "tokens-tab-t1"), line1 = parentOf(tree, tok1);
  assert.equal(line1.kids.at(-1), tok1, "the number is the last thing on the task line, at the right");
  assert.equal(line1.kids[0].text, "Add login");
  assert.ok("flex_1" in line1.kids[0].attrs && line1.kids[0].attrs.min_w === 0 && "truncate" in line1.kids[0].attrs, "the task text shrinks and truncates instead of pushing the number out");
  assert.ok("flex_none" in tok1.attrs, "the number never shrinks");
  const inner1 = parentOf(tree, line1);
  assert.equal(inner1.kids.length, 3, "the number adds no line: name, task and commit lines stay three");
  assert.ok(inner1.kids[1] === line1, "the task line is the second line");
  assert.match(text(inner1.kids[2]), /a1b2c3d/, "the commit is still shown, on the line below");

  // tab t2 has no task: its second line is the commit line; the number is at its right, the commit kept.
  const tok2 = byId(tree, "tokens-tab-t2"), line2 = parentOf(tree, tok2);
  assert.equal(line2.kids.at(-1), tok2, "the number is rightmost on the commit line");
  assert.equal(line2.kids[0].text, "a1b2c3d", "the commit is still shown, before it");
  assert.ok("flex_1" in line2.kids[0].attrs && line2.kids[0].attrs.min_w === 0 && "truncate" in line2.kids[0].attrs, "the commit/time text shrinks, not the number");
  assert.ok(!line2.kids.some((k) => k.attrs?.flex_1 !== undefined && k !== line2.kids[0]), "only the text takes the free space");
  const inner2 = parentOf(tree, line2);
  assert.equal(inner2.kids.length, 2, "still name line and one second line");
  assert.equal(line2.kids[0].attrs.pl, 0, "the line is not indented when there is a photo");
  // With progress on that line instead of the commit: the progress mark stays, and the number follows it.
  side.progress.known.set("term-t2", { done: 2, total: 4, percent: 50 });
  const withProgress = draw(side, w.ctx);
  const tok2p = byId(withProgress, "tokens-tab-t2"), line2p = parentOf(withProgress, tok2p);
  assert.equal(line2p.kids.at(-1), tok2p, "the number is rightmost on the progress line too");
  const holdsMark = (k) => { let f = false; walk(k, (n) => { if (typeof n.attrs?.w === "string" && n.attrs.w.endsWith("%") && n.attrs.bg) f = true; }); return f; };
  const markIdx = line2p.kids.findIndex(holdsMark), tokIdx = line2p.kids.indexOf(tok2p);
  assert.ok(markIdx >= 0 && markIdx < tokIdx, "the progress mark comes before the number, not pushed out");
  assert.ok("flex_none" in tok2p.attrs, "the number never shrinks");
  assert.equal((parentOf(withProgress, line2p).kids ?? []).length, 2, "no line added with the progress either");

  // No jump: the rows' own sizes and the lines' structure do not grow when the number comes, and nothing is
  // added while it is unknown (no placeholder gap).
  for (const id of ["tab-t1", "tab-t2"]) {
    assert.deepEqual(layoutOf(tree, id), layoutOf(bare, id), `${id}: same height and padding with or without the number`);
    const noTok = byId(bare, `tokens-${id}`), had = [];
    walk(bare, (n) => { if ((n.elId ?? "").startsWith("tokens-")) had.push(n.elId); });
    assert.equal(noTok, null);
    assert.equal(had.length, 0, `${id}: no empty token box while unknown`);
  }
  const linesOf = (t, id) => { const row = byId(t, id); return row.kids[0].kids.find((k) => k.tag === "v_flex").kids; };
  assert.equal(linesOf(tree, "tab-t1").length, linesOf(bare, "tab-t1").length, "same lines on the row without and with the number");
  assert.equal(linesOf(tree, "tab-t2").length, linesOf(bare, "tab-t2").length);

  // A row with no second line at all (no task, no commit, no progress) keeps its number on the first line:
  // nothing grows there either, and the status badge is not pushed out.
  w.state.spaces[0].tabs[1].status = null;
  const w2 = world();
  w2.state.panes = threePanes().map((p) => ({ ...p, cwd: "/code/web" }));
  w2.state.spaces = [{ id: "s1", name: "web", active: true, machine: null, tabs: [tab("t1", "Tests", { active: true, status: "idle" })] }];
  w2.state.agents = [ocAgent("term-t1", "t1", "p-t1", "Tests", { status: "idle", since: null })];
  const bare2 = draw(w2.sidebar, w2.ctx);
  useUsage(w2.sidebar, usageData([ocRow({ session: "c", input: 820, cached: 999 })], { "opencode:c": { title: "Tests", parent: null } }));
  const tree2 = draw(w2.sidebar, w2.ctx);
  const shortTok = byId(tree2, "tokens-tab-t1"), nameLine = parentOf(tree2, shortTok);
  assert.equal(nameLine.kids.at(-1).attrs.h, 18, "the status badge is still last on the name line");
  assert.equal(nameLine.kids.at(-1).text, "Idle", "and shows its status");
  assert.equal(nameLine.kids.indexOf(shortTok), nameLine.kids.length - 2, "the number comes before the status badge, in the same line");
  assert.ok("flex_none" in shortTok.attrs, "it never shrinks");
  assert.ok("flex_1" in nameLine.kids[0].attrs && nameLine.kids[0].attrs.min_w === 0 && "truncate" in nameLine.kids[0].attrs, "the name shrinks and truncates before anything is pushed out");
  assert.deepEqual(layoutOf(tree2, "tab-t1"), layoutOf(bare2, "tab-t1"), "no jump on a row with no second line either");
  useUsage(w2.sidebar, null);
  useUsage(side, null);
});

test("sidebar: C.A.T's row shows its session's tokens on the same line, and nothing is shown while checking or for a worker on another machine", async () => {
  const w = tokenWorld();
  w.state.shared["meoworc.harness"] = { folder: "/notes", coordinator: "term-t1" };
  let tree = draw(w.sidebar, w.ctx);
  assert.equal(byId(tree, "tokens-coordinator"), null, "no number before usage is known; the row keeps its size");
  assert.equal(byId(tree, "coordinator").attrs.h, 60, "C.A.T's row is a fixed 60 px tall");
  useUsage(w.sidebar, TOKEN_USAGE);
  tree = draw(w.sidebar, w.ctx);
  const lead = byId(tree, "coordinator"), tok = byId(tree, "tokens-coordinator");
  assert.ok(tok, "C.A.T's row has its number");
  assert.equal(text(tok), "1.2M", "bare number, the same as the worker it leads");
  assert.equal(tok.labels[0], "1.2M new tokens, 30M cached in this session");
  assert.equal(parentOf(tree, tok), lead, "on the same line as its name, not a new line");
  assert.equal(lead.kids.at(-1).attrs.h, 18, "the status badge is still last, not pushed out");
  assert.equal(lead.kids.indexOf(tok), lead.kids.length - 2, "the number stands between the name and the status badge");
  assert.equal(lead.attrs.h, 60, "the row's height does not change when the number comes");
  assert.equal(byId(tree, "tab-t1"), null, "C.A.T's row is the one for its worker, as before");
  assert.match(lead.labels[0], /C\.A\.T/, "the name is still read first");
  assert.match(lead.labels[0], /1\.2M new tokens, 30M cached in this session/, "the words are in the row's label too");
  assert.match(lead.attrs.tooltip, /1\.2M new tokens, 30M cached in this session/, "and in its tooltip");
  let catFirst = false; walk(lead.kids[0], (n) => { if (n.tag === "img" && n.attrs?.path?.endsWith("/cat.jpg")) catFirst = true; });
  assert.ok(catFirst, "C.A.T's picture is still first on the row");

  // While Herdr checks the layout, nothing is shown: the ids are not settled yet.
  w.state.checking = true;
  const whileChecking = draw(w.sidebar, w.ctx);
  assert.equal(ids(whileChecking).filter((id) => id.startsWith("tokens-")).length, 0, "no number while checking");
  w.state.checking = false;

  // A worker in a space on another machine has no session on this computer: no number, though its title matches
  // a session here. On this computer the same worker would show one.
  const usage = usageData([ocRow({ session: "e", input: 5000, cached: 0 })], { "opencode:e": { title: "Docs", parent: null } });
  useUsage(w.sidebar, usage);
  w.state.spaces[1].machine = "box";
  tree = draw(w.sidebar, w.ctx);
  assert.ok(byId(tree, "tab-t3"), "the box space's worker is still drawn");
  assert.equal(byId(tree, "tokens-tab-t3"), null, "no number for a worker on another machine");
  w.state.spaces[1].machine = null;
  tree = draw(w.sidebar, w.ctx);
  const tok3 = byId(tree, "tokens-tab-t3");
  assert.ok(tok3, "on this computer the same worker shows its number");
  assert.equal(text(tok3), "5K");
  useUsage(w.sidebar, null);
});

// --- Worker photos in Appearance: the person's own photos, the original ten, remove/add, Save and the sweep. ---
const imgPaths = (tree) => { const out = []; walk(tree, (n) => { if (n.tag === "img") out.push(n.attrs.path); }); return out; };

test("Appearance: Worker photos — the ten in a sideways row, each with a labelled remove button that works by keyboard, the +, the rule, the note and Back to the original photos", async () => {
  setLook({ dark: false, colours: null });
  const w = world({ files: { "/app/settings.json": "{}" } });
  const dialog = new Appearance(w.ctx.cx); await w.ctx.settle();
  let d = dialog.render(w.ctx.cx);
  const order = ids(d);
  assert.ok(order.indexOf("colours-section") < order.indexOf("sounds-section") && order.indexOf("sounds-section") < order.indexOf("avatars-section"), "Worker photos is the third part, after Colours and Sounds");
  assert.equal(byId(d, "avatars-section").text, "Worker photos");
  const row = byId(d, "avatar-row"), bar = byId(d, "avatar-bar");
  assert.ok(row && "overflow_x_scroll" in row.attrs, "one horizontal row that scrolls sideways");
  assert.equal(row.kids.length, ORIGINAL_PHOTOS.length, "the ten photos are the scrolled row");
  assert.deepEqual(bar.kids.map((k) => k.elId), ["avatar-row", "avatars-add"], "the + stands at the right end, outside the scrolled part");
  assert.ok("flex_1" in row.attrs && row.attrs.min_w === 0, "the row takes the room that is left, so a photo is cut at the edge when more follow");
  assert.ok(row.attrs.track_scroll, "its scroll position can be moved to the new photos");
  assert.ok("flex_none" in byId(d, "avatars-add").attrs, "the + never shrinks or scrolls away");
  assert.equal(byId(d, "avatars-head").kids[0].elId, "avatars-section");
  assert.equal(byId(d, "avatars-head").kids[0].text, "Worker photos");
  assert.ok("truncate" in byId(d, "avatars-section").attrs && byId(d, "avatars-section").attrs.min_w === 0, "a long heading truncates in a 340-px dialog instead of wrapping beside the pill");
  const besideHead = byId(d, "avatars-head").kids[1];
  assert.ok(byId(besideHead, "avatars-original"), "Back to the original photos stands beside the Worker photos heading");
  assert.ok("flex_none" in besideHead.attrs, "the pill never shrinks");
  for (let i = 0; i < ORIGINAL_PHOTOS.length; i++) {
    const cell = byId(d, `avatar-${i}`);
    let img = null; walk(cell, (n) => { if (n.tag === "img") img = n; });
    assert.equal(img?.attrs.path, `mods/meoworc/icons/avatars/${ORIGINAL_PHOTOS[i]}.jpg`, "the original ten, in order; C.A.T's cat is not in this list");
    assert.equal(img.attrs.size, 48, "round, about 48 px");
    assert.ok("rounded_full" in img.attrs);
    const fallback = byId(d, `avatar-fallback-${i}`);
    assert.ok(fallback && fallback.attrs.bg === C.soft, "a soft circle stands behind every photo, so a file that cannot be drawn shows a neutral placeholder");
    let mark = false; walk(fallback, (n) => { if (n.tag === "svg" && n.attrs?.path?.endsWith("/photo.svg")) mark = true; });
    assert.ok(mark, "with a picture mark");
    const rm = byId(d, `avatar-remove-${i}`);
    assert.equal(rm.labels[0], `Remove photo ${i + 1}`, "each remove button is labelled with its place");
    assert.equal(rm.attrs.tooltip, `Remove photo ${i + 1}`);
    assert.equal(typeof rm.handlers.click, "function");
    assert.equal(typeof rm.handlers.keyDown, "function", "it also works with the keyboard");
    assert.equal(rm.attrs.tab_index, 0);
  }
  const plus = byId(d, "avatars-add");
  assert.equal(plus.labels[0], "Add photos");
  assert.equal(plus.attrs.size, 48); assert.ok("rounded_full" in plus.attrs);
  assert.equal(typeof plus.handlers.click, "function", "the + opens the file picker");
  assert.equal(byId(d, "avatars-rule").text, "JPG or PNG, square, 128 to 1024 px, at most 500 KB.");
  assert.equal(byId(d, "avatars-rule").text, PHOTO_RULE);
  assert.equal(byId(d, "avatars-note").text, "Workers may get a different photo after a change.");
  assert.equal(byId(d, "avatars-note").text, PHOTO_NOTE);
  assert.equal(byId(d, "avatars-original").labels[0], "Back to the original photos");
  assert.equal(text(byId(d, "avatars-original")), "Back to the original photos");
  assert.equal(byId(d, "avatars-keep-one"), null, "ten photos: no reason to show");
  // The heads stand out (ink, semibold 12.5), with a hairline and air between the parts; each Back to the original
  // lives in its own part and the footer keeps only Cancel and Save.
  for (const id of ["colours-section", "sounds-section", "avatars-section"]) {
    assert.equal(byId(d, id).attrs.text_color, C.ink, `${id}: ink like the rows' text, not the quiet label grey`);
    assert.ok("font_semibold" in byId(d, id).attrs, `${id}: semibold`);
    assert.equal(byId(d, id).attrs.text_size, 12.5, `${id}: a touch larger than the rows`);
  }
  for (const id of ["part-line-sounds", "part-line-avatars"]) assert.ok(byId(d, id) && byId(d, id).attrs.h === 1 && byId(d, id).attrs.bg === C.line, `${id}: a hairline between parts`);
  const all = ids(d);
  assert.ok(all.indexOf("colours-section") < all.indexOf("appearance-reset") && all.indexOf("appearance-reset") < all.indexOf("part-line-sounds"), "Back to the original colours sits under the Colours part, before the line to Sounds");
  assert.ok(all.indexOf("part-line-sounds") < all.indexOf("sounds-section") && all.indexOf("sounds-section") < all.indexOf("part-line-avatars") && all.indexOf("part-line-avatars") < all.indexOf("avatars-head"), "a line and air separate the three parts");
  assert.ok(all.indexOf("avatars-head") < all.indexOf("avatar-bar") && all.indexOf("avatar-bar") < all.indexOf("avatars-rule"), "the heading row, then the photos, then the rule");
  assert.deepEqual(byId(d, "appearance-buttons").kids.filter((k) => k.elId).map((k) => k.elId), ["appearance-cancel", "appearance-save"], "the footer keeps only Cancel and Save");
  assert.equal(byId(byId(d, "appearance-buttons"), "appearance-reset"), null);
  assert.equal(byId(byId(d, "appearance-buttons"), "avatars-original"), null);

  // Remove photo 3: out of the draft at once; nothing is saved yet (no shared state, no list written).
  await press(byId(d, "avatar-remove-2"), w.ctx);
  d = dialog.render(w.ctx.cx);
  assert.deepEqual(dialog.avatars, ORIGINAL_PHOTOS.filter((_p, i) => i !== 2));
  assert.equal(byId(d, "avatar-row").kids.length, ORIGINAL_PHOTOS.length - 1, "nine photos in the scrolled row, the + still outside it");
  assert.equal(byId(d, "avatar-remove-2").labels[0], "Remove photo 3", "the labels count from one again");
  assert.ok(imgPaths(byId(d, "avatar-2"))[0].endsWith("/worker-4.jpg"), "photo 3 is now the fourth worker photo");
  assert.equal(shared("meoworc.avatars"), null, "nothing is saved before Save");
  assert.equal(w.state.sharedWrites?.some(([k]) => k === "meoworc.avatars") ?? false, false);

  // The keyboard removes too: Enter and Space on the focused button.
  byId(d, "avatar-remove-0").handlers.keyDown({ key: "enter" }, w.ctx.cx);
  d = dialog.render(w.ctx.cx);
  assert.deepEqual(dialog.avatars, ORIGINAL_PHOTOS.filter((p) => p !== "worker-1" && p !== "worker-3"), "Enter on Remove photo 1 removes it");
  byId(d, "avatar-remove-0").handlers.keyDown({ key: "space" }, w.ctx.cx);
  d = dialog.render(w.ctx.cx);
  assert.deepEqual(dialog.avatars, ORIGINAL_PHOTOS.filter((p) => !["worker-1", "worker-2", "worker-3"].includes(p)), "Space too");
  byId(d, "avatar-remove-0").handlers.keyDown({ key: "a" }, w.ctx.cx);
  assert.equal(dialog.avatars.length, ORIGINAL_PHOTOS.length - 3, "other keys do nothing");

  // One photo stays: the last one has no remove button, and the reason is said.
  while (dialog.avatars.length > 1) dialog.removeAvatar(0, w.ctx.cx);
  d = dialog.render(w.ctx.cx);
  assert.deepEqual(dialog.avatars, [ORIGINAL_PHOTOS.at(-1)]);
  assert.equal(byId(d, "avatar-remove-0"), null, "the last photo has no remove button");
  assert.equal(byId(d, "avatars-keep-one").text, "At least one photo stays.");
  assert.equal(byId(d, "avatars-keep-one").text, KEEP_ONE);
  dialog.removeAvatar(0, w.ctx.cx);
  assert.equal(dialog.avatars.length, 1, "the last photo cannot be removed");

  // Back to the original photos: the ten of today, again a draft until Save.
  await press(byId(d, "avatars-original"), w.ctx);
  d = dialog.render(w.ctx.cx);
  assert.deepEqual(dialog.avatars, ORIGINAL_PHOTOS);
  assert.equal(byId(d, "avatars-keep-one"), null);
  assert.equal(dialog.avatarScroll.last, 0, "Back to the original photos brings the row back to its start");
  // While photos are being added, Remove, Cancel and Save wait.
  dialog.avatarBusy = true;
  const held = dialog.avatars.slice();
  dialog.removeAvatar(0, w.ctx.cx);
  assert.deepEqual(dialog.avatars, held, "Remove waits while photos are being added");
  dialog.cancel(w.ctx.cx);
  assert.equal(w.state.closes, undefined, "Cancel waits while photos are being added");
  dialog.save(w.ctx.cx);
  assert.equal(w.state.closes, undefined, "Save waits too");
  dialog.avatarBusy = false;
  // Cancel changes nothing: the draft goes, the saved list (none) stays.
  await press(byId(d, "avatar-remove-0"), w.ctx);
  await press(byId(d, "appearance-cancel"), w.ctx);
  assert.equal(shared("meoworc.avatars"), null);
});

test("Appearance: a photo whose file cannot be drawn shows a neutral placeholder", async () => {
  setLook({ dark: false, colours: null });
  const own = ownName("0123456789abcdef", "jpg");
  const w = world({ shared: { "meoworc.avatars": { photos: [own] } }, files: { "/app/settings.json": "{}" } });
  const dialog = new Appearance(w.ctx.cx); await w.ctx.settle();
  const d = dialog.render(w.ctx.cx);
  const fb = byId(d, "avatar-fallback-0");
  assert.ok(fb && fb.attrs.bg === C.soft, "a soft circle stands behind the photo");
  let mark = false; walk(fb, (n) => { if (n.tag === "svg" && n.attrs?.path?.endsWith("/photo.svg")) mark = true; });
  assert.ok(mark, "a neutral picture mark shows when the file is missing");
  assert.ok(imgPaths(d).includes(`data/meoworc/avatars/${own}`), "the photo is still tried on top of it");
  assert.equal(byId(d, "avatars-keep-one").text, KEEP_ONE, "one photo stays");
});

test("Appearance: choosing photos takes good files, refuses bad ones by name and reason, counts a picture once, at most 30; Save copies and sweeps, Cancel and a failed Save tidy fresh copies", async () => {
  setLook({ dark: false, colours: null });
  const app = mkdtempSync(join(tmpdir(), "bento avatar dlg ")), src = mkdtempSync(join(tmpdir(), "bento avatar src "));
  const good = join(src, "pick one.jpg"), good2 = join(src, "pick two.jpg");
  copyFileSync(join(modsDir, "icons/avatars/worker-5.jpg"), good);
  copyFileSync(join(modsDir, "icons/avatars/worker-4.jpg"), good2);
  const badPng = join(src, "photo.png"), badTxt = join(src, "notes.txt");
  writeFileSync(badPng, png({ w: 2048 })); writeFileSync(badTxt, "just words");
  const folder = join(app, "data/meoworc/avatars");
  const w = world({ appHome: app, files: { [`${app}/settings.json`]: "{}" } });
  const dialog = new Appearance(w.ctx.cx); await w.ctx.settle();
  // One choice with good files and bad ones mixed: the good ones are taken, the bad ones refused with name and reason.
  w.state.pickSoundAnswers.push([good, badPng, good, badTxt, good2]);
  await press(byId(dialog.render(w.ctx.cx), "avatars-add"), w.ctx);
  assert.equal(w.state.soundPicks.at(-1).multiple, true, "the picker takes several at once");
  let d = dialog.render(w.ctx.cx);
  assert.deepEqual(dialog.avatars.slice(0, ORIGINAL_PHOTOS.length), ORIGINAL_PHOTOS, "the originals are still at the front");
  assert.equal(dialog.avatars.length, ORIGINAL_PHOTOS.length + 2, "two good pictures added; the same picture twice is counted once");
  const own = dialog.avatars.slice(ORIGINAL_PHOTOS.length);
  assert.equal(own.length, 2); assert.notEqual(own[0], own[1]);
  for (const o of own) { assert.match(o, /^meoworc-avatar-[0-9a-f]{16}\.jpg$/); assert.ok(existsSync(join(folder, o)), "our copy is in the app's data folder"); }
  assert.equal(byId(d, "avatars-error-0").text, "photo.png is 2048 x 2048 px; the most is 1024.");
  assert.equal(byId(d, "avatars-error-1").text, "notes.txt is not a JPG or PNG.");
  assert.equal(byId(d, "avatars-error-2"), null);
  assert.equal(imgPaths(byId(d, "avatar-11"))[0], `data/meoworc/avatars/${own[1]}`, "the row shows our copy");
  assert.equal(dialog.avatarScroll.last, dialog.avatars.length - 1, "new photos are scrolled into view");
  assert.equal(shared("meoworc.avatars"), null, "nothing is saved before Save");

  // Cancel: the draft goes and copies made for it are tidied away; the saved list stays empty.
  await press(byId(d, "appearance-cancel"), w.ctx);
  assert.equal(shared("meoworc.avatars"), null);
  assert.deepEqual(readdirSync(folder), [], "fresh copies made for the draft are removed on Cancel");

  // Choose again, hide a built-in photo, Save: the list is saved, our copy stays, the shipped file is never deleted.
  const dialog2 = new Appearance(w.ctx.cx); await w.ctx.settle();
  w.state.pickSoundAnswers.push([good]);
  await press(byId(dialog2.render(w.ctx.cx), "avatars-add"), w.ctx);
  const ownFile = dialog2.avatars.at(-1);
  d = dialog2.render(w.ctx.cx);
  await press(byId(d, "avatar-remove-1"), w.ctx); // hide worker-2
  assert.deepEqual(dialog2.avatars, [...ORIGINAL_PHOTOS.filter((p) => p !== "worker-2"), ownFile]);
  await press(byId(dialog2.render(w.ctx.cx), "appearance-save"), w.ctx);
  assert.deepEqual(shared("meoworc.avatars"), { photos: [...ORIGINAL_PHOTOS.filter((p) => p !== "worker-2"), ownFile] });
  assert.ok(existsSync(join(folder, ownFile)), "the saved own copy stays");
  assert.ok(existsSync(join(modsDir, "icons/avatars/worker-2.jpg")), "removing a built-in photo only hides it; the shipped file is never deleted");

  // Follow at once: with only the own photo in the list, every worker row of the sidebar draws our copy, and its
  // photo signature changes (which starts the redraw burst).
  const dialog3 = new Appearance(w.ctx.cx); await w.ctx.settle();
  for (let i = 0; i < ORIGINAL_PHOTOS.length - 1; i++) await press(byId(dialog3.render(w.ctx.cx), "avatar-remove-0"), w.ctx);
  assert.deepEqual(dialog3.avatars, [ownFile], "the last photo stays");
  await press(byId(dialog3.render(w.ctx.cx), "appearance-save"), w.ctx);
  assert.deepEqual(shared("meoworc.avatars"), { photos: [ownFile] });
  const sideTree = draw(w.sidebar, w.ctx);
  assert.ok(imgPaths(sideTree).includes(`data/meoworc/avatars/${ownFile}`), "sidebar rows follow the saved list at once");
  assert.ok(w.sidebar.photos.seen.includes(ownFile), "the photo signature changes, so the redraw burst starts");

  // Removing an own photo deletes our copy only after a successful Save, and only when no longer used.
  const dialog4 = new Appearance(w.ctx.cx); await w.ctx.settle();
  assert.deepEqual(dialog4.avatars, [ownFile]);
  await press(byId(dialog4.render(w.ctx.cx), "avatars-original"), w.ctx);
  assert.ok(existsSync(join(folder, ownFile)), "not deleted before Save");
  assert.deepEqual(shared("meoworc.avatars"), { photos: [ownFile] }, "nor the saved list");
  await press(byId(dialog4.render(w.ctx.cx), "appearance-save"), w.ctx);
  assert.deepEqual(shared("meoworc.avatars"), { photos: ORIGINAL_PHOTOS });
  assert.equal(existsSync(join(folder, ownFile)), false, "our copy is swept after the successful Save");
  assert.ok(existsSync(join(modsDir, "icons/avatars/worker-1.jpg")));

  // A failed Save (settings.json is not JSON): the avatar list stays, only unsaved copies go.
  const app2 = mkdtempSync(join(tmpdir(), "bento avatar fail ")), mp3 = join(src, "chime.mp3");
  const f = Buffer.alloc(417); f[0] = 0xff; f[1] = 0xfb; f[2] = 0x90; writeFileSync(mp3, Buffer.concat([f, f, f]));
  const w2 = world({ appHome: app2, files: { [`${app2}/settings.json`]: "{ nope" } });
  const dlg5 = new Appearance(w2.ctx.cx); await w2.ctx.settle();
  w2.state.pickSoundAnswers.push([good]);
  await press(byId(dlg5.render(w2.ctx.cx), "avatars-add"), w2.ctx);
  const fresh = dlg5.avatars.at(-1);
  const folder2 = join(app2, "data/meoworc/avatars");
  assert.ok(existsSync(join(folder2, fresh)));
  dlg5.sound.done.choice = { kind: "own", file: { path: mp3, name: "chime.mp3" } };
  await press(byId(dlg5.render(w2.ctx.cx), "appearance-save"), w2.ctx);
  assert.equal(byId(dlg5.render(w2.ctx.cx), "appearance-error").text, "The sound could not be saved. Check settings.json and the app's folder and try again.");
  assert.equal(shared("meoworc.avatars"), null, "a failed Save leaves the list as it was");
  assert.deepEqual(readdirSync(folder2), [], "only copies that were in no saved list are tidied away");

  // At most 30: with 29 photos, a choice of two adds one and says why the other does not fit; the + then rests.
  const many = Array.from({ length: MAX_PHOTOS - 1 }, (_x, i) => ownName(i.toString(16).padStart(16, "0"), "jpg"));
  const app3 = mkdtempSync(join(tmpdir(), "bento avatar max "));
  const w3 = world({ appHome: app3, shared: { "meoworc.avatars": { photos: many } }, files: { [`${app3}/settings.json`]: "{}" } });
  const dlg6 = new Appearance(w3.ctx.cx); await w3.ctx.settle();
  w3.state.pickSoundAnswers.push([good, good2]);
  await press(byId(dlg6.render(w3.ctx.cx), "avatars-add"), w3.ctx);
  assert.equal(dlg6.avatars.length, MAX_PHOTOS);
  assert.equal(byId(dlg6.render(w3.ctx.cx), "avatars-error-0").text, FULL_LIST);
  d = dlg6.render(w3.ctx.cx);
  assert.equal(byId(d, "avatar-row").kids.length, MAX_PHOTOS, "30 photos in the scrolled row");
  assert.equal(byId(d, "avatar-bar").kids.at(-1).elId, "avatars-add", "the + stays at the right end outside it");
  const fullPlus = byId(d, "avatars-add");
  assert.equal(fullPlus.handlers.click, undefined, "the + rests at 30");
  assert.equal(fullPlus.labels[0], FULL_LIST);
  const picksBefore = w3.state.soundPicks?.length ?? 0;
  dlg6.addPhotos(w3.ctx.cx);
  await w3.ctx.settle();
  assert.equal(w3.state.soundPicks?.length ?? 0, picksBefore, "pressing + at 30 opens no picker");
});

test("worker faces follow the saved photo list at once; a missing own photo shows the initials, never an empty circle", async () => {
  const w = world({ files: { "/app/settings.json": "{}" } });
  const own = ownName("0123456789abcdef", "jpg");
  setShared("meoworc.avatars", { photos: [own] });
  const program = { name: "OpenCode", icon: "icons/opencode.svg", tint: true };
  const tree = face("term-t1", program, 48, { name: "Worker One" });
  assert.ok(imgPaths(tree).includes(`data/meoworc/avatars/${own}`), "the photo is the person's own copy");
  // The drawn initial is always underneath: a file that is missing (swept, or after an uninstall) shows the initials.
  let letters = ""; walk(tree, (n) => { if (n.text && n.text.trim()) letters += n.text; });
  assert.ok(letters.trim().length > 0, "an initial stands in when the picture cannot be drawn");
  const labels = []; walk(tree, (n) => { if (n.labels?.length) labels.push(...n.labels); });
  assert.ok(labels.includes("Worker One"), "screen readers get the name");
  // The sidebar follows: with the own list its rows draw our copy; back to the original ten, the shipped ones.
  let side = draw(w.sidebar, w.ctx);
  assert.ok(imgPaths(side).some((p) => p.startsWith("data/meoworc/avatars/")), "the sidebar rows use the own copy");
  const seenOwn = w.sidebar.photos.seen;
  setShared("meoworc.avatars", { photos: ORIGINAL_PHOTOS.slice() });
  side = draw(w.sidebar, w.ctx);
  const imgs = imgPaths(side).filter((p) => p.includes("/avatars/"));
  assert.ok(imgs.length > 0 && imgs.every((p) => p.startsWith("mods/meoworc/icons/avatars/")), "the original ten give the shipped photos");
  assert.notEqual(w.sidebar.photos.seen, seenOwn, "the photo signature changes, so the redraw burst starts");
});
