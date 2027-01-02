// Draws every page, the shared cards, dialogs and chrome with small stand-ins, in light and dark pages,
// with the original Main/Second colours and with own ones (very light, very dark, mid and a dark pair),
// and walks each drawn tree: every text needs 4.5:1 against what it sits on and every icon and chart mark
// at least 3:1, in their resting, hover and dimmed states. Light pages with the original colours keep 1.1.1.
import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

const modsDir = fileURLToPath(new URL("../mods/meoworc/", import.meta.url));
const temp = mkdtempSync(join(tmpdir(), "bento contrast "));
mkdirSync(join(temp, "mods/meoworc"), { recursive: true });
for (const f of readdirSync(modsDir)) if (f.endsWith(".js") || f.endsWith(".json") || f.endsWith(".py")) copyFileSync(join(modsDir, f), join(temp, "mods/meoworc", f));
// Herdr's fs/promises has `exists` (platform.js uses it): give the copied mods a stand-in as the other render tests do.
writeFileSync(join(temp, "mods/meoworc", "fs-standin.js"), `
import { access, mkdir as realMkdir, readFile as realReadFile, readdir as realReaddir, writeFile as realWriteFile, unlink as realUnlink } from "node:fs/promises";
export const readFile = (...a) => realReadFile(...a);
export const mkdir = (...a) => realMkdir(...a);
export const readdir = (...a) => realReaddir(...a);
export const exists = async (p) => { try { await access(p); return true; } catch { return false; } };
export const writeFile = async (p, ...rest) => realWriteFile(p, ...rest);
export const unlink = async (p) => realUnlink(p);
`);
writeFileSync(join(temp, "mods/meoworc", "os-standin.js"), `
import { arch as realArch } from "node:os";
export const arch = () => globalThis.__testArch ?? realArch();
`);
for (const f of readdirSync(join(temp, "mods/meoworc"))) {
  if (!f.endsWith(".js") || f === "fs-standin.js" || f === "os-standin.js") continue;
  const file = join(temp, "mods/meoworc", f);
  let code = readFileSync(file, "utf8");
  if (code.includes('from "fs/promises"')) code = code.replaceAll('from "fs/promises"', 'from "./fs-standin.js"');
  if (code.includes('from "os"')) code = code.replaceAll('from "os"', 'from "./os-standin.js"');
  writeFileSync(file, code);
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
      if (p === "then" || p === "catch" || p === "finally") return undefined;
      if (p in t) return t[p];
      if (p === "child") return (c) => { if (c == null) return api; if (typeof c === "string") t.text += c; else if (Array.isArray(c)) c.forEach((x) => x != null && t.kids.push(x)); else t.kids.push(c); return api; };
      if (p === "children") return (list) => { for (const c of list ?? []) { if (c == null) continue; if (typeof c === "string") t.text += c; else t.kids.push(c); } return api; };
      if (p === "when") return (cond, fn) => (cond && typeof fn === "function" ? (fn(api) ?? api) : api);
      if (p === "id") return (v) => { t.elId = v; return api; };
      if (p === "on_click") return (fn) => { t.handlers.click = fn; return api; };
      if (p === "on_mouse_down") return (btn, fn) => { t.handlers.mouseDown = fn; return api; };
      if (p === "on_key_down") return (fn) => { t.handlers.keyDown = fn; return api; };
      if (p === "highlight_range") return (from, to, colour) => { (t.attrs.highlights ??= []).push([from, to, colour]); return api; };
      if (p === "accessibility_label") return (v) => { t.labels.push(v); return api; };
      if (p === "bg") return (v) => { t.attrs.bg = v; return api; };
      if (p === "text_color") return (v) => { t.attrs.text_color = v; return api; };
      if (p === "hover") return (fn) => {
        const st = {
          bg(v) { t.attrs.hover = { ...(t.attrs.hover ?? {}), bg: v }; return st; },
          text_color(v) { t.attrs.hover = { ...(t.attrs.hover ?? {}), text_color: v }; return st; },
          opacity(v) { t.attrs.hover = { ...(t.attrs.hover ?? {}), opacity: v }; return st; },
          border() { return st; }, border_color() { return st; }, shadow() { return st; },
        };
        fn(st); return api;
      };
      return (...args) => { t.attrs[p] = args[0]; return api; };
    },
  });
  return api;
}
export const div = () => __el("div");
export const svg = (path) => { const el = __el("svg"); if (path) el.attrs.path = path; return el; };
export const image = (path) => { const el = __el("img"); if (path) el.attrs.path = path; return el; };
export class Background { static pattern_slash(color, width, interval) { return { color }; } }
export class PathBuilder { static fill() { return { add_polygon() { return this; }, build() { return {}; } }; } }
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
export const TextView = { markdown: (_k, text) => { const el = __el("textview"); el.text = String(text ?? ""); return el; } };
`);
pkg("herdr", `
let s = {};
export const __set = (next) => { s = next; };
export const __get = () => s;
export const appHome = () => "/app";
export const home = () => "/home/mia";
export const checking = () => s.checking === true;
export const exec = (...a) => (s.exec ? s.exec(...a) : Promise.resolve({ code: 0, stdout: "", stderr: "" }));
export const shared = (k) => (s.shared && Object.prototype.hasOwnProperty.call(s.shared, k) ? s.shared[k] : null);
export const setShared = (k, v) => { (s.shared ??= {})[k] = v; return null; };
export const run = (cmd, args) => { (s.runs ??= []).push([cmd, args]); return null; };
export const notify = () => null;
export const props = () => ({ overlay: "o1", ...(s.props ?? {}) });
export const openOverlay = (spec) => { (s.overlays ??= []).push(spec); return null; };
export const closeOverlay = () => null;
export const settings = () => s.settings ?? {};
export const layoutOptions = () => s.layoutOptions ?? {};
export const window = () => s.window ?? { platform: "macos", visible: true };
export const layout = () => ({ id: "root", children: [{ id: "pages", active: s.page ?? "board" }, ...(s.preview ? [{ id: "preview" }] : []), ...(s.sidebarHidden ? [{ id: "sidebar", hidden: true }] : [])] });
export const panes = () => s.panes ?? [];
export const spaces = () => s.spaces ?? [];
export const agents = () => s.agents ?? [];
export const machines = () => s.machines ?? [];
export const terminals = () => s.terminals ?? [];
export const focused = () => s.focused ?? null;
export const keys = () => s.keys ?? {};
export const setAgentOrder = () => null;
export const knownAgents = () => Promise.resolve(s.knownAgents ?? []);
export const pickFolder = () => Promise.resolve(null);
export const pickFiles = () => Promise.resolve(null);
export const playSound = () => null;
export const readTextFile = (p) => Promise.resolve(s.files && p in s.files ? s.files[p] : null);
export const writeTextFile = (p, t, e) => { (s.writes ??= []).push([p, t]); return Promise.resolve(); };
export const watchFolder = () => new Promise(() => {});
`);
pkg("websocket", `
export class WebSocket { constructor() {} static waitForConnection() {} on() {} close() {} send() {} }
export default { WebSocket };
`);
globalThis.window = { paint_path: (_path, background) => ({ color: background?.color ?? null }) };

const kit = await import(pathToFileURL(join(temp, "node_modules/gpui-kit/index.js")));
globalThis.window = { paint_path: (_path, background) => { const el = kit.div(); el.attrs.bg = background?.color ?? null; return el; } };
const contrastMod = await import(pathToFileURL(join(temp, "mods/meoworc/palette.js")));
const { C, DARK_PAGE, ORIGINAL, contrast, fade, originalLook, over, seriesOn, setLook } = contrastMod;
const { setShared, shared, __set } = await import(pathToFileURL(join(temp, "node_modules/herdr/index.js")));
const { h_flex, v_flex } = await import(pathToFileURL(join(temp, "node_modules/gpui-base/index.js")));
const { sharedFeed } = await import(pathToFileURL(join(temp, "mods/meoworc/shared-feed.js")));
const { readPrices } = await import(pathToFileURL(join(temp, "mods/meoworc/stats-model.js")));
const mods = {
  cards: await import(pathToFileURL(join(temp, "mods/meoworc/cards.js"))),
  lists: await import(pathToFileURL(join(temp, "mods/meoworc/board-lists.js"))),
  todo: await import(pathToFileURL(join(temp, "mods/meoworc/board-todo.js"))),
  kanban: await import(pathToFileURL(join(temp, "mods/meoworc/kanban.js"))),
  worker: await import(pathToFileURL(join(temp, "mods/meoworc/worker-panel.js"))),
  stats: await import(pathToFileURL(join(temp, "mods/meoworc/stats.js"))),
  charts: await import(pathToFileURL(join(temp, "mods/meoworc/charts.js"))),
  inbox: await import(pathToFileURL(join(temp, "mods/meoworc/inbox.js"))),
  pr: await import(pathToFileURL(join(temp, "mods/meoworc/pr.js"))),
  issue: await import(pathToFileURL(join(temp, "mods/meoworc/issue.js"))),
  setup: await import(pathToFileURL(join(temp, "mods/meoworc/setup.js"))),
  appearance: await import(pathToFileURL(join(temp, "mods/meoworc/appearance.js"))),
  split: await import(pathToFileURL(join(temp, "mods/meoworc/split.js"))),
  ui: await import(pathToFileURL(join(temp, "mods/meoworc/ui.js"))),
  sidebar: await import(pathToFileURL(join(temp, "mods/meoworc/sidebar.js"))),
  topbar: await import(pathToFileURL(join(temp, "mods/meoworc/topbar.js"))),
  pane: await import(pathToFileURL(join(temp, "mods/meoworc/pane.js"))),
  preview: await import(pathToFileURL(join(temp, "mods/meoworc/preview.js"))),
  feedBar: await import(pathToFileURL(join(temp, "mods/meoworc/feed-bar.js"))),
  asking: await import(pathToFileURL(join(temp, "mods/meoworc/asking.js"))),
  cardsModel: await import(pathToFileURL(join(temp, "mods/meoworc/cards-model.js"))),
  look: await import(pathToFileURL(join(temp, "mods/meoworc/look.js"))),
  initials: await import(pathToFileURL(join(temp, "mods/meoworc/initials.js"))),
  names: await import(pathToFileURL(join(temp, "mods/meoworc/names.js"))),
  platform: await import(pathToFileURL(join(temp, "mods/meoworc/platform.js"))),
};

function context() {
  const timers = [], pending = [];
  const cx = {
    spawn(fn) { const p = Promise.resolve().then(() => fn(cx)); p.catch(() => {}); pending.push(p); return p; },
    notify() {}, stop_propagation() {}, write_to_clipboard() {},
    focus_handle() { const h = { focused: false, focus() { h.focused = true; }, blur() { h.focused = false; }, is_focused: () => h.focused }; return h; },
    timer: { after(ms, fn) { timers.push({ ms, fn, once: true }); return { cancel() {}, is_done: () => false }; }, every(ms, fn) { timers.push({ ms, fn, once: false }); return { cancel() {}, is_done: () => false }; } },
  };
  const tick = async (n = 4) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };
  const runTimers = (ms) => { for (const t of [...timers]) if (t.ms <= ms) { if (t.once) timers.splice(timers.indexOf(t), 1); t.fn(cx); } };
  const settle = async () => {
    await tick();
    for (let i = 0; i < 20 && pending.length; i++) {
      const now = pending.splice(0);
      await Promise.race([Promise.allSettled(now), new Promise((done) => setTimeout(done, 20))]);
      await tick(1);
    }
  };
  return { cx, timers, runTimers, settle, tick };
}

const NOW = Date.now(), HOUR = 3_600_000, FOLDER = "/vault/AI Harness";
const pane = (tabId, name, extra = {}) => ({ tab: tabId, pane: `p-${tabId}`, terminal: `term-${tabId}`, status: null, title: "", name, cwd: "/code/web", program: { name: "shell", icon: "icons/terminal.svg", tint: true, shell: true }, ...extra });
const agent = (address, extra = {}) => ({ address, tab: "t1", pane: `p-${address}`, status: "working", since: NOW - 2 * HOUR, title: "Fix login", program: { name: "claude", key: "claude", agent: true, icon: "icons/agents.svg", tint: true, name: "Claude Code" }, ...extra });

function world({ setup = { jira: false, slack: false }, cards = [], slack = [], pulls = [], agents: agentList = [], panes: paneList = [], focused: focus = null, usage = null } = {}) {
  const files = { [`${FOLDER}/.modern-bento`]: "" };
  for (const [name, content] of cards) files[`${FOLDER}/Inbox/${name}`] = content;
  const state = {
    page: "board", shared: { "meoworc.harness": { folder: FOLDER }, "meoworc.setup": setup, "meoworc.found": { jira: setup.jira === false ? null : "own", slack: setup.slack === false ? null : "own", words: false, tools: { uvx: true } } },
    files, runs: [], writes: [], agents: agentList, panes: paneList,
    spaces: [{ id: "s1", name: "web", active: true, machine: null, tabs: [{ id: "t1", name: "herdr-meoworc", named: true, active: true, status: "working" }] }],
    terminals: [], machines: [], focused: focus, layoutOptions: {},
  };
  state.exec = async (cmd, args) => {
    if (cmd === "ls" && args?.[0] === "-1") {
      const dir = args[1];
      const names = Object.keys(files).filter((p) => p.startsWith(`${dir}/`) && !p.slice(dir.length + 1).includes("/")).map((p) => p.slice(dir.length + 1));
      return { code: 0, stdout: names.join("\n"), stderr: "" };
    }
    return { code: 0, stdout: "", stderr: "" };
  };
  __set(state);
  const ctx = context();
  resetFeeds({ slack, pulls });
  return { state, ctx, feed };
}
function feed(name, { lists = null, problem = null } = {}) {
  const f = sharedFeed(name, () => ({}));
  f.state = { lists, asOf: lists ? { [Object.keys(lists)[0] ?? "x"]: NOW } : null, loading: false, problem };
  f.lookState = { tried: NOW, on: true };
  f.version++;
}
function resetFeeds({ slack = [], pulls = [] } = {}) {
  feed("tickets", { lists: { news: { items: [], total: 0 } } });
  feed("slack", { lists: { mentions: { items: slack } } });
  feed("waiting", { lists: { waiting: pulls.length } });
  feed("pulls", { lists: { review: { items: pulls, total: pulls.length, loaded: pulls.length } } });
}

const HEX = /^#[0-9A-Fa-f]{6}([0-9A-Fa-f]{2})?$/;
/** An opaque #RRGGBB for a drawn colour that may carry alpha (#RRGGBBAA) over the background behind it. */
const overOn = (colour, bg) => (colour.length === 9 ? fade(colour.slice(0, 7), bg, parseInt(colour.slice(7, 9), 16) / 255) : colour);
const alphaOf = (n) => (typeof n.attrs?.opacity === "number" ? n.attrs.opacity : 1);

/** Walks a drawn tree and checks every text (4.5:1) and icon (3:1) against what it sits on. Opacity is
 *  applied to the colours (a dimmed mark is measured as it shows), hover colours are measured too
 *  (bg, text_color and opacity), and a resting (disabled) control, opacity at most half and no click, is
 *  an inactive control that has no contrast rule. */
function audit(tree, baseBg, label, { icons = true, hover = true } = {}) {
  const bad = [];
  const note = (msg) => { if (bad.length < 40) bad.push(`${label}: ${msg}`); };
  const report = (n, st) => {
    if (st.inactive) return;
    const eff = (c) => (st.alpha < 1 ? fade(c, st.outer ?? baseBg, st.alpha) : c);
    const bg = st.bg ? eff(st.bg) : null;
    if (!bg) return;
    const words = (n.text ?? "").trim();
    if (words && st.ink) {
      const ink = eff(st.ink), c = contrast(ink, bg);
      if (c < 4.5) note(`text "${words.slice(0, 36)}" ${ink} on ${bg} = ${c.toFixed(2)}`);
    }
    if (icons && n.tag === "svg" && n.attrs?.text_color) {
      const ink = eff(n.attrs.text_color), c = contrast(ink, bg);
      if (c < 3) note(`icon ${n.attrs.path ?? ""} ${ink} on ${bg} = ${c.toFixed(2)}`);
    }
  };
  const walkNode = (n, ctx) => {
    if (!n || typeof n !== "object") return;
    const own = alphaOf(n);
    const rawBg = typeof n.attrs?.bg === "string" ? n.attrs.bg : null;
    const bgHere = rawBg ? overOn(rawBg, ctx.bg ?? baseBg) : ctx.bg;
    const inkHere = n.attrs?.text_color ?? ctx.ink;
    const inactive = ctx.inactive || (own <= 0.5 && typeof n.handlers?.click !== "function");
    const alpha = ctx.alpha * own;
    const outer = own < 1 ? ctx.bg : ctx.outer;
    const st = { ink: inkHere, bg: bgHere, outer, alpha, inactive };
    report(n, st);
    for (const k of n.kids ?? []) walkNode(k, { ...st, inHover: ctx.inHover });
    if (hover && !ctx.inHover && n.attrs?.hover) {
      const h = n.attrs.hover;
      const hBgRaw = h.bg ?? rawBg;
      const hBg = hBgRaw ? overOn(hBgRaw, ctx.bg ?? baseBg) : ctx.bg;
      const hOwn = h.opacity ?? own;
      const hState = { ink: h.text_color ?? inkHere, bg: hBg, outer: h.opacity != null && h.opacity < 1 ? ctx.bg : (h.bg != null ? ctx.bg : outer), alpha: ctx.alpha * hOwn, inactive: st.inactive, inHover: true };
      report(n, hState);
      for (const k of n.kids ?? []) walkNode(k, { ...hState, inHover: true });
    }
  };
  walkNode(tree, { ink: null, bg: baseBg, outer: baseBg, alpha: 1, inactive: false, inHover: false });
  return bad;
}

/** Chart and progress marks, at least 3:1 against what they sit on, in their shown (dimmed) colour:
 *  progress fills (a width in %), bars (a height, inside their track), bar stripes, and dots (legend and
 *  agent dots, status marks, and the Activity card's column of dots, the off dots being its track). */
function marks(tree, baseBg, label, { marks: on = true } = {}) {
  if (!on) return [];
  const bad = [];
  const note = (what, shown, bg) => {
    if (!bg) return;
    const c = contrast(shown, bg);
    if (c < 3) bad.push(`${label}: mark ${what} ${shown} on ${bg} = ${c.toFixed(2)}`);
  };
  const go = (n, parentBg, alphaIn, inMatrix, parentIsBar) => {
    if (!n || typeof n !== "object") return;
    const own = alphaOf(n);
    const alpha = alphaIn * own;
    const rawBg = typeof n.attrs?.bg === "string" ? n.attrs.bg : null;
    const shown = (c) => {
      const painted = overOn(c, parentBg ?? baseBg);
      return alpha < 1 ? fade(painted, parentBg ?? baseBg, alpha) : painted;
    };
    const isMatrix = inMatrix || n.elId === "matrix";
    const w = n.attrs?.w, h = n.attrs?.h, sz = n.attrs?.size;
    const hasText = Boolean((n.text ?? "").trim());
    const holdsFill = (n.kids ?? []).some((k) => k && typeof k === "object" && k.attrs && typeof k.attrs.w === "string" && k.attrs.w.endsWith("%") && k.attrs.bg);
    if (rawBg && n.tag === "div" && !hasText && !holdsFill) {
      if (typeof w === "string" && w.endsWith("%")) note(n.elId ?? "fill", shown(rawBg), parentBg);
      else if (typeof h === "number" && !("w_full" in n.attrs) && !(h === 3 && rawBg === C.soft)) note(n.elId ?? "bar", shown(rawBg), parentBg);
      else if (parentIsBar) note("bar part", shown(rawBg), parentBg);
      else if ("rounded_full" in n.attrs && typeof sz === "number" && (sz === 8 || sz === 9 || (isMatrix && rawBg !== C.soft))) note(n.elId ?? "dot", shown(rawBg), parentBg);
    }
    const isBar = n.tag === "div" && typeof h === "number" && !("w_full" in n.attrs) && !rawBg && h > 10;
    const paintedBg = rawBg ? overOn(rawBg, parentBg ?? baseBg) : parentBg;
    for (const k of n.kids ?? []) go(k, paintedBg, alpha, isMatrix, isBar);
  };
  go(tree, baseBg, 1, false, false);
  return bad;
}

function canvasFor(dark) { return dark ? DARK_PAGE.canvas : "#E8E9EB"; }

// Original, a dark pair, very light, very dark and mid own colours, in light and in dark pages.
const COMBOS = [
  ["light original", false, null],
  ["light own", false, { main: "#2F4B7C", second: "#FFB020", link: "#0EA5E9" }],
  ["light very light", false, { main: "#FFFFFF", second: "#F0F0F0", link: "#FFFFFF" }],
  ["light very dark", false, { main: "#000000", second: "#101010", link: "#101010" }],
  ["light mid", false, { main: "#808080", second: "#808080", link: "#808080" }],
  ["dark original", true, null],
  ["dark own", true, { main: "#2F4B7C", second: "#FFB020", link: "#0EA5E9" }],
  ["dark very light", true, { main: "#FFFFFF", second: "#F0F0F0", link: "#FFFFFF" }],
  ["dark very dark", true, { main: "#000000", second: "#101010", link: "#101010" }],
  ["dark mid", true, { main: "#808080", second: "#808080", link: "#808080" }],
];
// Light pages with the original colours are 1.1.1: its text holds 4.5:1, its icons and marks (and hover)
// are kept exactly as 1.1.1 had them, so only the text is checked there and the parity test covers the rest.
const optsFor = (name) => (name === "light original" ? { marks: false, icons: false, hover: false } : { marks: true, icons: true, hover: true });

const cardText = (kind, title, at = NOW - HOUR) => `---\nkind: ${kind}\ntitle: "${title}"\nfrom: "coordinator"\ncreated: ${new Date(at).toISOString()}\n---\nBody of ${title}\n`;
const noBad = (problems) => assert.deepEqual([...new Set(problems)], [], [...new Set(problems)].slice(0, 12).join("\n"));

test("TerminalHead text and arrow contrast on the dark terminal card", () => {
  const problems = [];
  for (const [name, dark, colours] of COMBOS) {
    setLook({ dark, colours });
    // No agent: the header says so.
    let w = world({ agents: [], panes: [], focused: null });
    const emptyHead = new mods.cards.TerminalHead().render(w.ctx.cx);
    problems.push(...audit(emptyHead, C.chrome, `termhead empty ${name}`, optsFor(name)), ...marks(emptyHead, C.chrome, `termhead empty ${name}`, optsFor(name)));
    // An agent running: its name, task, status and the open arrow.
    w = world({ setup: { jira: true, slack: true }, agents: [agent("t1")], panes: [pane("t1", "Fix login")], focused: { agent: "t1" } });
    const agentHead = new mods.cards.TerminalHead().render(w.ctx.cx);
    problems.push(...audit(agentHead, C.chrome, `termhead agent ${name}`, optsFor(name)), ...marks(agentHead, C.chrome, `termhead agent ${name}`, optsFor(name)));
  }
  setLook({ dark: false, colours: null });
  noBad(problems);
});

test("Kanban columns, badges, cards and the worker panel contrast in light and dark", async () => {
  const problems = [], series = [];
  for (const [name, dark, colours] of COMBOS) {
    setLook({ dark, colours });
    const w = world({ setup: { jira: true, slack: true }, cards: [["c1.md", cardText("plan", "Add login")]], agents: [agent("t1")], panes: [pane("t1", "Fix login")] });
    const page = new mods.kanban.KanbanPage(w.ctx.cx);
    // Fill the card list the way the folder read would, and keep the watcher from reloading it.
    page.cards.folder = FOLDER;
    page.cards.state = "ready";
    page.cards.list = [{ name: "c1.md", title: "Add login", kind: "plan", from: "coordinator", created: NOW - HOUR, text: "Body", key: "c1", broken: false, answer: null, started: null, ticket: null }];
    page.panel.row = { address: "t1", kind: "agent", name: "Fix login", status: "working", since: NOW - HOUR, task: "Add login", cwd: "/code/web" };
    page.panel.session = () => "s1";
    page.panel.said = { key: "s1", ok: true, messages: [{ who: "you", at: NOW, text: "Please add a login page" }, { who: "worker", at: NOW, text: "On it" }] };
    const tree = page.render(w.ctx.cx);
    problems.push(...audit(tree, canvasFor(dark), `kanban ${name}`, optsFor(name)), ...marks(tree, canvasFor(dark), `kanban ${name}`, optsFor(name)));
    assert.ok(findById(tree, "panel") || findById(tree, "panel-body") || walk(tree, () => {}), "kanban panel drawn");
  }
  setLook({ dark: false, colours: null });
  noBad(problems);
});

test("Statistics charts: text, icons and chart series contrast (series at least 3:1)", () => {
  const problems = [];
  const prices = JSON.parse(readFileSync(join(modsDir, "prices.json"), "utf8"));
  const { models } = readPrices(prices, null);
  for (const [name, dark, colours] of COMBOS) {
    setLook({ dark, colours });
    const usage = {
      data: {
        rows: [
          { day: new Date(NOW).toISOString().slice(0, 10), agent: "codex", session: "s1", model: "gpt-6.2-sol", long: false, fast: false, cwd: "/code/web", repo: "/code/web", replies: 2, input: 1e6, write5: 0, write1h: 0, cached: 0, output: 1e6, cost: null },
          { day: new Date(NOW).toISOString().slice(0, 10), agent: "claude-code", session: "s2", model: "claude-opus-5-6", long: false, fast: false, cwd: "/code/web", repo: "/code/web", replies: 1, input: 5e5, write5: 0, write1h: 0, cached: 0, output: 1e5, cost: null },
          { day: new Date(NOW).toISOString().slice(0, 10), agent: "opencode", session: "s3", model: "kimi-k3", long: false, fast: false, cwd: "/code/web", repo: "/code/web", replies: 1, input: 2e5, write5: 0, write1h: 0, cached: 0, output: 0, cost: 0.4 },
        ],
        sessions: {}, skills: [], limits: [{ name: "Claude", label: "Weekly", percent: 40, at: NOW, resets: null, over: false }, { name: "Claude", label: "Daily", percent: 90, at: NOW, resets: null, over: false }],
        tasks: { plans: { [new Date(NOW).toISOString().slice(0, 10)]: 2 }, done: { [new Date(NOW).toISOString().slice(0, 10)]: 1 }, cards: { [new Date(NOW).toISOString().slice(0, 10)]: 3 } },
        skipped: 0, agents: { "claude-code": "ok", codex: "ok", opencode: "ok" },
      },
      models,
    };
    const w = world({ setup: { jira: true, slack: true } });
    const page = new mods.stats.StatsPage(w.ctx.cx);
    page.size = { width: 1200, height: 900 };
    page.feed.feed.state = { lists: { usage }, asOf: { usage: NOW }, loading: false, problem: null };
    page.feed.feed.lookState = { tried: NOW, on: true };
    page.feed.version++;
    const tree = page.render(w.ctx.cx);
    problems.push(...audit(tree, canvasFor(dark), `stats ${name}`, optsFor(name)), ...marks(tree, canvasFor(dark), `stats ${name}`, optsFor(name)));
    // Activity share bars and the dot matrix on the Board.
    const act = new mods.cards.ActivityCard(w.ctx.cx);
    act.size = { width: 300, height: 200 };
    const actTree = act.render();
    problems.push(...audit(actTree, C.surface, `activity ${name}`, optsFor(name)), ...marks(actTree, C.surface, `activity ${name}`, optsFor(name)));
    assert.ok(findById(actTree, "matrix"), "the Activity card's dot matrix is drawn");
  }
  setLook({ dark: false, colours: null });
  noBad(problems);
});

const walk = (n, fn) => { if (!n || typeof n !== "object") return; fn(n); for (const k of n.kids ?? []) walk(k, fn); };
function findById(tree, id) { let found = null; walk(tree, (n) => { if (n.elId === id) found = n; }); return found; }
function ancestry(tree, target) {
  const path = [];
  const go = (n) => { if (!n || typeof n !== "object") return false; if (n === target) { path.push(n); return true; } for (const k of n.kids ?? []) { if (go(k)) { path.push(n); return true; } } return false; };
  go(tree); return path;
}
function nearestBg(tree, node) {
  const path = ancestry(tree, node);
  // path[0] is the node; find the first ancestor with a bg (the parent track/card).
  for (let i = 1; i < path.length; i++) if (path[i].attrs?.bg) return path[i].attrs.bg;
  return null;
}

test("Worker panel messages on Main/soft contrast with own colours and dark pages", () => {
  const problems = [];
  for (const [name, dark, colours] of COMBOS) {
    setLook({ dark, colours });
    const w = world({});
    const panel = new mods.worker.WorkerPanel(w.ctx.cx, () => {});
    panel.row = { address: "t1", kind: "agent", name: "Fix login", status: "working", since: NOW - HOUR, task: "Add login", cwd: "/code/web" };
    panel.session = () => "s1";
    panel.said = { key: "s1", ok: true, messages: [{ who: "you", at: NOW, text: "Please add a login page" }, { who: "worker", at: NOW, text: "On it" }] };
    const tree = panel.render({ openTerminal() {}, openNote() {}, close() {} });
    problems.push(...audit(tree, canvasFor(dark), `panel ${name}`, optsFor(name)));
    // The prose text itself is measured: the markdown view keeps its words in the stand-in.
    let prose = 0; walk(tree, (n) => { if (n.tag === "textview" && n.text.trim()) prose++; });
    assert.ok(prose >= 2, "the message text views are drawn with their words");
  }
  setLook({ dark: false, colours: null });
  noBad(problems);
});

test("Setup steps and the Appearance dialog contrast in light and dark, original and own colours", async () => {
  const problems = [];
  for (const [name, dark, colours] of COMBOS) {
    setLook({ dark, colours });
    const w = world({ setup: { jira: true, slack: true } });
    w.state.knownAgents = [{ key: "claude", name: "Claude Code", run: ["claude"], installed: true }];
    const setup = new mods.setup.Setup(w.ctx.cx);
    setup.loaded = true; setup.known = w.state.knownAgents; setup.lead = "claude"; setup.worker = "claude";
    setup.sources = { jira: null, slack: null }; setup.vaults = []; setup.step = 0;
    for (const step of [0, 1, 2, 3]) {
      setup.step = step;
      if (step === 2) { setup.switches.jira = { value: true, touched: true }; setup.ownMode.jira = true; setup.jiraUrl.set_value("team.atlassian.net"); setup.jiraUser.set_value("mia@site.example"); setup.jiraToken.set_value("not-a-real-token"); setup.tested.jira = { ok: true, sentence: "Connected as Mia." }; }
      if (step === 3) { setup.switches.slack = { value: true, touched: true }; setup.ownMode.slack = true; setup.slackToken.set_value("not-a-real-token"); }
      const tree = setup.render(w.ctx.cx);
      problems.push(...audit(tree, C.card, `setup ${name} step ${step}`, optsFor(name)));
    }
    // Closing screen.
    setup.after = "start";
    problems.push(...audit(setup.render(w.ctx.cx), C.card, `setup ${name} closing`, optsFor(name)));
    // The Appearance dialog: Colours (own colours in the live example) and Sounds (own file, a missing file, an error, sounds off).
    const own = colours ?? ORIGINAL;
    const dlg = new mods.appearance.Appearance(w.ctx.cx);
    await w.ctx.settle();
    dlg.hex.main.set_value(own.main); dlg.hex.second.set_value(own.second);
    dlg.hex.link.set_value(colours?.link ?? (dark ? "#C9C4FF" : "#6B4FD8"));
    for (const key of ["main", "second", "link"]) for (const cb of dlg.hex[key].listeners.change ?? []) cb({}, w.ctx.cx);
    dlg.saved = {
      enabled: false, loaded: true,
      blocked: { path: "sounds/meoworc-needs-you-0123abcd.mp3", missing: true },
      done: { path: "C:\\Users\\Mia\\My Sounds\\chime 2.mp3", missing: false },
    };
    dlg.sound.done.error = "That file is not an MP3. Choose an MP3 file.";
    const dlgTree = dlg.render(w.ctx.cx);
    problems.push(...audit(dlgTree, C.surface, `appearance ${name}`, optsFor(name)));
    assert.ok(findById(dlgTree, "appearance-dialog") && findById(dlgTree, "example-button") && findById(dlgTree, "example-tag") && findById(dlgTree, "example-link"));
    assert.ok(findById(dlgTree, "sound-blocked") && findById(dlgTree, "sound-done") && findById(dlgTree, "sounds-note") && findById(dlgTree, "sounds-off"));
    assert.ok(findById(dlgTree, "sound-done-error") && findById(dlgTree, "sound-blocked-missing"));
    assert.ok(findById(dlgTree, "avatars-section") && findById(dlgTree, "avatar-row") && findById(dlgTree, "avatars-add") && findById(dlgTree, "avatars-rule") && findById(dlgTree, "avatars-note") && findById(dlgTree, "avatars-original") && findById(dlgTree, "avatar-remove-0"), "the Worker photos part is drawn");
    const body = findById(dlgTree, "appearance-body");
    assert.ok(body && "overflow_y_scrollbar" in body.attrs && body.attrs.mode === "always", "the dialog body scrolls with a visible bar instead of cutting content");
    // In a narrow dialog the example moves under the colours; its colours still pass the same check.
    findById(dlgTree, "appearance-dialog").attrs.on_size_change({ width: 340, height: 480 }, w.ctx.cx);
    const narrowTree = dlg.render(w.ctx.cx);
    problems.push(...audit(narrowTree, C.surface, `appearance narrow ${name}`, optsFor(name)));
    assert.ok(findById(narrowTree, "appearance-dialog") && findById(narrowTree, "example-link"));
    // One photo left: the reason it has no remove button is drawn and reaches 4.5:1 too.
    w.state.shared["meoworc.avatars"] = { photos: ["worker-3"] };
    const one = new mods.appearance.Appearance(w.ctx.cx);
    await w.ctx.settle();
    const oneTree = one.render(w.ctx.cx);
    problems.push(...audit(oneTree, C.surface, `appearance one photo ${name}`, optsFor(name)));
    assert.ok(findById(oneTree, "avatars-keep-one") && !findById(oneTree, "avatar-remove-0"), "the last photo has no remove button, and says why");
    delete w.state.shared["meoworc.avatars"];
  }
  setLook({ dark: false, colours: null });
  noBad(problems);
});

test("Board cards, Inbox, Pull requests, Issues and Tasks pages contrast in light and dark", async () => {
  const problems = [];
  for (const [name, dark, colours] of COMBOS) {
    setLook({ dark, colours });
    const w = world({
      setup: { jira: false, slack: true }, cards: [["c1.md", cardText("plan", "Add login")]],
      slack: [{ key: "C1/1.1", at: NOW, who: "Mia", channel: "web", text: "Can you look?", url: "https://team.slack.com/x" }],
      pulls: [{ key: "r#1", repo: "me/web", number: 1, title: "Add login", author: "mia", updated: NOW, state: "open", draft: false, review: "review_requested", mine: true, url: "https://github.com/me/web/pull/1", added: 10, removed: 2 }],
      agents: [agent("t1")], panes: [pane("t1", "Fix login")],
    });
    w.state.page = "board";
    const todo = new mods.todo.TodoCard(w.ctx.cx); await w.ctx.tick();
    const todoTree = todo.render(w.ctx.cx);
    problems.push(...audit(todoTree, C.surface, `todo ${name}`, optsFor(name)), ...marks(todoTree, C.surface, `todo ${name}`, optsFor(name)));
    const agentsCard = new mods.cards.AgentsCard(w.ctx.cx);
    const agentsTree = agentsCard.render(w.ctx.cx);
    problems.push(...audit(agentsTree, C.surface, `agents ${name}`, optsFor(name)), ...marks(agentsTree, C.surface, `agents ${name}`, optsFor(name)));
    const sprint = new mods.lists.SprintCard(w.ctx.cx); await w.ctx.tick();
    const sprintTree = sprint.render(w.ctx.cx);
    problems.push(...audit(sprintTree, C.surface, `sprint ${name}`, optsFor(name)), ...marks(sprintTree, C.surface, `sprint ${name}`, optsFor(name)));
    const mine = new mods.lists.MyPullsCard(w.ctx.cx); await w.ctx.tick();
    const mineTree = mine.render(w.ctx.cx);
    problems.push(...audit(mineTree, C.surface, `pulls card ${name}`, optsFor(name)), ...marks(mineTree, C.surface, `pulls card ${name}`, optsFor(name)));
    const { parseCard } = await import(pathToFileURL(join(temp, "mods/meoworc/cards-model.js")));
    for (const [key, Ctor] of [["inbox", mods.inbox.InboxPage], ["pr", mods.pr.PullsPage], ["issue", mods.issue.IssuesPage]]) {
      w.state.page = key;
      const page = new Ctor(w.ctx.cx); await w.ctx.tick();
      if (key === "inbox") {
        // A card in the list and its open detail, as the folder read would leave it.
        page.cards.folder = FOLDER; page.cards.state = "ready";
        page.cards.list = [{ ...parseCard("c1.md", cardText("plan", "Add login"), "claude"), text: cardText("plan", "Add login") }];
        page.choice.item = page.cards.list[0];
      }
      const pageTree = page.render(w.ctx.cx);
      problems.push(...audit(pageTree, canvasFor(dark), `${key} ${name}`, optsFor(name)), ...marks(pageTree, canvasFor(dark), `${key} ${name}`, optsFor(name)));
    }
  }
  setLook({ dark: false, colours: null });
  noBad(problems);
});

/** A world with the sidebar's rows: a chosen worker (on Work) with progress, a blocked worker, and a folded
 *  space that needs you, plus a look error to show. */
function sidebarWorld(extra = {}, dark = false, colours = null) {
  const tab = (id, name, more = {}) => ({ id, name, named: true, active: false, status: null, ...more });
  const spaces = [
    { id: "s1", name: "web", active: true, machine: null, tabs: [tab("t1", "Fix login", { active: true, status: "working" }), tab("t2", "Tests", { status: "blocked" })] },
    { id: "s2", name: "api", active: false, machine: null, tabs: [tab("t3", "Docs", { status: "blocked" })] },
  ];
  const panes = [
    { tab: "t1", pane: "p-t1", terminal: "term-1", status: "working", title: "", name: "Fix login", cwd: "/code/web" },
    { tab: "t2", pane: "p-t2", terminal: "term-2", status: "blocked", title: "", name: "Tests", cwd: "/code/web" },
    { tab: "t3", pane: "p-t3", terminal: "term-3", status: "blocked", title: "", name: "Docs", cwd: "/code/web" },
  ];
  const w = world({ setup: { jira: false, slack: false }, agents: [agent("term-1", { pane: "p-t1" })], panes, ...extra });
  w.state.spaces = spaces;
  w.state.page = "work";
  w.state.shared["meoworc.folded"] = ["s2"];
  w.state.shared["meoworc.progress"] = null;
  w.state.layoutOptions = { dark_pages: dark === true }; // the sidebar reads the look through applyLook()
  if (colours) w.state.shared["meoworc.colours"] = colours;
  return w;
}

test("Sidebar: chosen row, progress, needs dot, token numbers and the look error contrast in light and dark, original and own colours", async () => {
  const prices = JSON.parse(readFileSync(join(modsDir, "prices.json"), "utf8"));
  const { models } = readPrices(prices, null);
  const usage = {
    data: {
      rows: [
        { day: today(), agent: "claude-code", session: "s1", model: "claude-opus-5-6", long: false, fast: false, cwd: "/code/web", repo: "/code/web", replies: 1, input: 1_200_000, write5: 0, write1h: 0, cached: 30_000_000, output: 0, cost: null },
        { day: today(), agent: "claude-code", session: "s2", model: "claude-opus-5-6", long: false, fast: false, cwd: "/code/web", repo: "/code/web", replies: 1, input: 820, write5: 0, write1h: 0, cached: 999, output: 0, cost: null },
      ],
      sessions: { "claude-code:s1": { title: "Fix login", parent: null }, "claude-code:s2": { title: "Tests", parent: null } },
      skills: [], limits: [], tasks: { plans: {}, done: {}, cards: {} }, skipped: 0, agents: { "claude-code": "ok", codex: "ok", opencode: "ok" },
    },
    models,
  };
  const problems = [];
  try {
    for (const [name, dark, colours] of COMBOS) {
      setLook({ dark, colours });
      // Tab t1 is the chosen (white) row; tab t2 is another worker's row, hovered (raised) by the audit below.
      const agents = [agent("term-1", { pane: "p-t1" }), agent("term-2", { pane: "p-t2", tab: "t2", title: "Tests", status: "blocked" })];
      const w = sidebarWorld({ agents }, dark, colours);
      const side = new mods.sidebar.Sidebar(w.ctx.cx);
      side.progress.known.set("term-1", { done: 1, total: 4, percent: 25 });
      side.progress.known.set("term-2", { done: 2, total: 4, percent: 50 });
      side.lookError = mods.look.LOOK_ERROR;
      feed("usage", { lists: { usage } });
      await w.ctx.tick();
      const tree = side.render(w.ctx.cx);
      problems.push(...audit(tree, C.chrome, `sidebar ${name}`, optsFor(name)), ...marks(tree, C.chrome, `sidebar ${name}`, optsFor(name)));
      // The chosen (white) row, the progress marks, the needs dot and the error are all drawn.
      assert.ok(findById(tree, "tab-t1")?.attrs?.bg === C.onChrome, `sidebar ${name}: the chosen row is drawn in white`);
      assert.ok(findById(tree, "look-error"), `sidebar ${name}: the look error is drawn`);
      assert.ok(findById(tree, "space-needs-s2"), `sidebar ${name}: the needs dot is drawn on the folded space`);
      let fills = 0; walk(tree, (n) => { if (typeof n.attrs?.w === "string" && n.attrs.w.endsWith("%") && n.attrs?.bg) fills++; });
      assert.ok(fills >= 2, `sidebar ${name}: the progress fills are drawn`);
      // The token numbers are drawn: on the chosen row (white) and on the worker's row that hovers to raised.
      const tok1 = findById(tree, "tokens-tab-t1"), tok2 = findById(tree, "tokens-tab-t2");
      assert.equal(tok1?.text, "1.2M", `sidebar ${name}: the chosen row shows its tokens`);
      assert.equal(tok2?.text, "820", `sidebar ${name}: the other worker's row shows its tokens`);
      assert.ok(tok2?.attrs?.text_color, `sidebar ${name}: the number has its quiet ink`);
      // C.A.T's row: the number on the chosen white chrome row too.
      const w2 = sidebarWorld({}, dark, colours);
      Object.assign(w2.state.shared["meoworc.harness"], { coordinator: "term-1" });
      const side2 = new mods.sidebar.Sidebar(w2.ctx.cx);
      await w2.ctx.tick();
      const tree2 = side2.render(w2.ctx.cx);
      problems.push(...audit(tree2, C.chrome, `sidebar lead ${name}`, optsFor(name)), ...marks(tree2, C.chrome, `sidebar lead ${name}`, optsFor(name)));
      assert.equal(findById(tree2, "tokens-coordinator")?.text, "1.2M", `sidebar lead ${name}: C.A.T's row shows its tokens`);
    }
  } finally {
    feed("usage", { lists: null });
    setLook({ dark: false, colours: null });
  }
  noBad(problems);
});

test("TopBar, PaneHeader and Preview contrast in light and dark, original and own colours", async () => {
  const problems = [];
  for (const [name, dark, colours] of COMBOS) {
    setLook({ dark, colours });
    // TopBar on the Board and on Work.
    for (const page of ["board", "work"]) {
      const w = world({ setup: { jira: true, slack: true }, agents: [agent("term-t1", { pane: "p-t1", status: "working" })], panes: [pane("t1", "Fix login", { status: "working", branch: "main" })], focused: { agent: "term-t1" } });
      w.state.page = page;
      w.state.keys = [];
      w.state.panes = [{ tab: "t1", pane: "p-t1", terminal: "term-t1", status: "working", branch: "main", program: { name: "claude", key: "claude", agent: true, icon: "icons/agents.svg", tint: true, name: "Claude Code" }, cwd: "/code/web" }];
      w.state.agents = [agent("term-t1", { pane: "p-t1", status: "working", task: "Add login" })];
      w.state.spaces[0].tabs[0].active = true;
      const top = new mods.topbar.TopBar(w.ctx.cx);
      await w.ctx.settle();
      const tree = top.render(w.ctx.cx);
      problems.push(...audit(tree, canvasFor(dark), `topbar ${page} ${name}`, optsFor(name)), ...marks(tree, canvasFor(dark), `topbar ${page} ${name}`, optsFor(name)));
      assert.ok(findById(tree, "topbar") && findById(tree, "search") && findById(tree, "preview-button"), `topbar ${page} ${name}: top bar drawn`);
      if (page === "work") assert.ok(findById(tree, "panel-files") && findById(tree, "panel-changes") && findById(tree, "panel-git"), "work top bar has Files, Changes and Git");
    }
    // TopBar on Windows draws the three window buttons itself, in the look's colours.
    {
      const w = world({ setup: { jira: true, slack: true } });
      w.state.page = "board";
      w.state.keys = [];
      w.state.window = { platform: "windows", visible: true, buttons: true, maximized: false, fullscreen: false };
      const top = new mods.topbar.TopBar(w.ctx.cx);
      await w.ctx.settle();
      const tree = top.render(w.ctx.cx);
      problems.push(...audit(tree, canvasFor(dark), `topbar windows ${name}`, optsFor(name)), ...marks(tree, canvasFor(dark), `topbar windows ${name}`, optsFor(name)));
      for (const id of ["window-minimize", "window-maximize", "window-close"]) assert.ok(findById(tree, id), `topbar windows ${name}: ${id} is drawn`);
    }
    // PaneHeader over a terminal: working with a branch and a task.
    {
      const w = world({ setup: { jira: true, slack: true }, agents: [agent("term-t1", { pane: "p-t1", status: "working", task: "Add login" })], panes: [pane("t1", "Fix login", { status: "working", branch: "main" })] });
      w.state.props = { pane: "p-t1" };
      w.state.panes = [{ tab: "t1", pane: "p-t1", terminal: "term-t1", status: "working", branch: "main", cwd: "/code/web", program: { name: "shell", icon: "icons/terminal.svg", tint: true, shell: true } }];
      const head = new mods.pane.PaneHeader().render(w.ctx.cx);
      problems.push(...audit(head, C.chrome, `panehead ${name}`, optsFor(name)), ...marks(head, C.chrome, `panehead ${name}`, optsFor(name)));
      let words = ""; walk(head, (n) => { words += n.text ?? ""; });
      assert.match(words, /Fix login/, "the pane header shows the worker's name");
    }
    // Preview: the empty welcome with running servers and a problem sentence, and the phone tool on.
    {
      const w = world({});
      w.state.preview = true;
      w.state.shared["meoworc.preview"] = { url: "", phone: true };
      w.state.checking = true;
      const pv = new mods.preview.Preview(w.ctx.cx);
      w.state.checking = false;
      pv.servers = [{ port: 3000, command: "npm run dev" }];
      pv.problem = "That is not the address of a page.";
      pv.state = "empty";
      const tree = pv.render();
      problems.push(...audit(tree, C.surface, `preview ${name}`, optsFor(name)), ...marks(tree, C.surface, `preview ${name}`, optsFor(name)));
      assert.ok(findById(tree, "preview-problem") && findById(tree, "preview-server-3000") && findById(tree, "preview-phone"), "the preview draws its tools, welcome and problem");
    }
  }
  setLook({ dark: false, colours: null });
  noBad(problems);
});

test("Notices, problem banners, empty states and the Board's list rows contrast in light and dark, original and own colours", async () => {
  const problems = [];
  for (const [name, dark, colours] of COMBOS) {
    setLook({ dark, colours });
    const base = canvasFor(dark);
    // The Asking banners: a notice on a card, and the "saved, but nobody is running" banner on Main.
    {
      const asking = new mods.asking.Asking();
      asking.notice = "That did not work. Try again.";
      problems.push(...audit(asking.banner(), base, `ask notice ${name}`, optsFor(name)));
      asking.notice = null; asking.kept = true;
      const tree = asking.banner();
      problems.push(...audit(tree, base, `ask kept ${name}`, optsFor(name)));
      let words = ""; walk(tree, (n) => { words += n.text ?? ""; });
      assert.match(words, /is not running/, "the kept banner is drawn");
    }
    // A problem banner above a list (feedBar).
    {
      const feed = { state: { lists: { all: { items: [], total: 0, loaded: 0 } }, asOf: { all: NOW }, loading: false, problem: "Jira could not be reached." }, refresh() {} };
      const tree = mods.feedBar.feedBar({ feed, filters: { all: "All", done: "Done" }, chosen: "all", choose() {} });
      problems.push(...audit(tree, base, `feedbar ${name}`, optsFor(name)));
      let words = ""; walk(tree, (n) => { words += n.text ?? ""; });
      assert.match(words, /Jira could not be reached/);
    }
    // The empty state and the waiting state.
    problems.push(...audit(mods.ui.empty("Nothing here", "It loads again every 5 minutes, or with the button above."), base, `empty ${name}`, optsFor(name)));
    problems.push(...audit(mods.ui.waiting(), base, `waiting ${name}`, optsFor(name)));
    // Kanban notices.
    {
      const w = world({ setup: { jira: true, slack: true } });
      const page = new mods.kanban.KanbanPage(w.ctx.cx);
      page.cards.folder = FOLDER; page.cards.state = "ready"; page.cards.list = [];
      page.notices = ["That card could not be read."];
      const tree = page.render(w.ctx.cx);
      problems.push(...audit(tree, base, `kanban notice ${name}`, optsFor(name)));
      assert.ok(findById(tree, "kanban-notice-0"), "the kanban notice is drawn");
    }
    // The Sprint card's rows with its status pills, and its problem banner.
    {
      const w = world({ setup: { jira: true, slack: true } });
      w.state.page = "board";
      const sprint = new mods.lists.SprintCard(w.ctx.cx);
      sprint.feed.state = {
        lists: { sprint: { names: ["Sprint 1"], more: false, items: [
          { key: "WEB-1", title: "Add login", status: "In progress", phase: "doing", url: "https://site.atlassian.net/browse/WEB-1" },
          { key: "WEB-2", title: "Fix the tests", status: "Done", phase: "done", url: "https://site.atlassian.net/browse/WEB-2" },
          { key: "WEB-3", title: "Later", status: "To do", phase: "todo", url: "https://site.atlassian.net/browse/WEB-3" },
        ] } },
        asOf: { sprint: NOW }, loading: false, problem: "Jira answered with a problem.",
      };
      sprint.feed.version++;
      const tree = sprint.render(w.ctx.cx);
      problems.push(...audit(tree, C.surface, `sprint rows ${name}`, optsFor(name)));
      assert.ok(findById(tree, "sprint-problem") && findById(tree, "row-WEB-1"), "sprint rows and the problem banner are drawn");
      let words = ""; walk(tree, (n) => { words += n.text ?? ""; });
      assert.match(words, /In progress/); assert.match(words, /Done/); assert.match(words, /To do/);
    }
    // The My pull requests card's rows.
    {
      const w = world({ setup: { jira: true, slack: true } });
      w.state.page = "board";
      const mine = new mods.lists.MyPullsCard(w.ctx.cx);
      mine.feed.state = {
        lists: { mine: { total: 2, loaded: 2, items: [
          { key: "r#1", repo: "me/web", number: 1, title: "Add login", draft: false, review: "approved", updated: NOW - HOUR, labels: [{ name: "bug" }], url: "https://github.com/me/web/pull/1" },
          { key: "r#2", repo: "me/web", number: 2, title: "Fix tests", draft: true, review: "changes", updated: NOW - 2 * HOUR, labels: [], url: "https://github.com/me/web/pull/2" },
        ] } },
        asOf: { mine: NOW }, loading: false, problem: null,
      };
      mine.feed.version++;
      const tree = mine.render(w.ctx.cx);
      problems.push(...audit(tree, C.surface, `pulls rows ${name}`, optsFor(name)));
      assert.ok(findById(tree, "row-r#1") && findById(tree, "row-r#2"), "pull request rows are drawn");
    }
    // The Todo card's Inbox and Pull requests rows, and its empty state.
    {
      const cardNames = ["c1.md", "c2.md", "c3.md", "c4.md", "c5.md"];
      const prs = ["open", "approved", "changes", "waiting", "open"].map((state, n) => ({
        key: `r#${n + 1}`, repo: "me/web", number: n + 1, title: n % 2 ? "Fix the tests" : "Add login", author: n % 2 ? "sam" : "mia", updated: NOW - n * HOUR,
        state, draft: n === 2, review: "review_requested", mine: true, url: `https://github.com/me/web/pull/${n + 1}`, added: 10, removed: 2,
      }));
      const w = world({
        setup: { jira: false, slack: true }, cards: cardNames.map((f, n) => [f, cardText(n % 2 ? "question" : "plan", `Card ${n + 1}`, NOW - n * HOUR)]),
        slack: [{ key: "C1/1.1", at: NOW, who: "Mia", channel: "web", text: "Can you look?", url: "https://team.slack.com/x" }],
        pulls: prs,
        agents: [agent("term-1", { pane: "p-t1" })], panes: [pane("t1", "Fix login")],
      });
      w.state.page = "board";
      const todo = new mods.todo.TodoCard(w.ctx.cx); await w.ctx.tick();
      todo.cards.folder = FOLDER; todo.cards.state = "ready";
      todo.cards.list = cardNames.map((f, n) => ({ ...mods.cardsModel.parseCard(f, cardText(n % 2 ? "question" : "plan", `Card ${n + 1}`, NOW - n * HOUR), "claude"), key: `c${n + 1}`, title: `Card ${n + 1}`, kind: n % 2 ? "question" : "plan", created: NOW - n * HOUR, text: cardText("plan", `Card ${n + 1}`) }));
      todo.chooseTab("inbox", w.ctx.cx);
      const inboxTree = todo.render(w.ctx.cx);
      problems.push(...audit(inboxTree, C.surface, `todo rows ${name}`, optsFor(name)), ...marks(inboxTree, C.surface, `todo rows ${name}`, optsFor(name)));
      assert.ok(findById(inboxTree, "todo-inbox-list"), "the Todo card's Inbox rows are drawn");
      let inboxRows = 0; walk(inboxTree, (n) => { if (typeof n.elId === "string" && n.elId.startsWith("todo-inbox-") && typeof n.handlers.click === "function") inboxRows++; });
      assert.equal(inboxRows, 5, "five Inbox rows, as cards");
      todo.chooseTab("pulls", w.ctx.cx);
      const pullsTree = todo.render(w.ctx.cx);
      problems.push(...audit(pullsTree, C.surface, `todo pulls ${name}`, optsFor(name)), ...marks(pullsTree, C.surface, `todo pulls ${name}`, optsFor(name)));
      assert.ok(findById(pullsTree, "todo-pulls-list"), "the Todo card's Pull requests rows are drawn");
      let pullRows = 0; walk(pullsTree, (n) => { if (typeof n.elId === "string" && n.elId.startsWith("todo-pr-") && typeof n.handlers.click === "function") pullRows++; });
      assert.equal(pullRows, 5, "five Pull requests rows, as cards");
      todo.chooseTab("inbox", w.ctx.cx);
    }
    // The Todo card when nothing waits.
    {
      const w = world({ setup: { jira: false, slack: false }, cards: [] });
      w.state.page = "board";
      const todo = new mods.todo.TodoCard(w.ctx.cx); await w.ctx.tick();
      todo.cards.folder = FOLDER; todo.cards.state = "ready"; todo.cards.list = [];
      const tree = todo.render(w.ctx.cx);
      problems.push(...audit(tree, C.surface, `todo empty ${name}`, optsFor(name)));
      let words = ""; walk(tree, (n) => { words += n.text ?? ""; });
      assert.match(words, /Nothing waits for you/, "the empty state is drawn");
    }
    // The Inbox page with its list rows and the "saved, but nobody is running" banner.
    {
      const w = world({ setup: { jira: false, slack: true }, cards: [["c1.md", cardText("plan", "Add login")]], slack: [{ key: "C1/1.1", at: NOW, who: "Mia", channel: "web", text: "Can you look?", url: "https://team.slack.com/x" }] });
      w.state.page = "inbox";
      const page = new mods.inbox.InboxPage(w.ctx.cx); await w.ctx.tick();
      page.cards.folder = FOLDER; page.cards.state = "ready";
      page.cards.list = [{ ...mods.cardsModel.parseCard("c1.md", cardText("plan", "Add login"), "claude"), text: cardText("plan", "Add login"), key: "c1" }];
      page.choice.item = page.cards.list[0];
      page.asking.kept = true; page.asking.notice = null;
      page.cards.kept = 1;
      const tree = page.render(w.ctx.cx);
      problems.push(...audit(tree, base, `inbox rows ${name}`, optsFor(name)), ...marks(tree, base, `inbox rows ${name}`, optsFor(name)));
      let words = ""; walk(tree, (n) => { words += n.text ?? ""; });
      assert.match(words, /not running/, "the kept banner on the Inbox page is drawn");
      assert.match(words, /Can you look\?/, "the Inbox list rows are drawn");
    }
    // Pull requests and Issues pages (their lists, empty states and banners).
    for (const [key, Ctor, extraWorld] of [
      ["pr", mods.pr.PullsPage, { setup: { jira: true, slack: true }, pulls: [{ key: "r#1", repo: "me/web", number: 1, title: "Add login", author: "mia", updated: NOW, state: "open", draft: false, review: "review_requested", mine: true, url: "https://github.com/me/web/pull/1", added: 10, removed: 2 }] }],
      ["issue", mods.issue.IssuesPage, { setup: { jira: false, slack: false } }],
    ]) {
      const w = world(extraWorld);
      w.state.page = key;
      if (key === "pr") sharedFeed("pulls").state.problem = "GitHub could not be read.";
      const page = new Ctor(w.ctx.cx); await w.ctx.tick();
      const tree = page.render(w.ctx.cx);
      problems.push(...audit(tree, base, `${key} page ${name}`, optsFor(name)), ...marks(tree, base, `${key} page ${name}`, optsFor(name)));
      let words = ""; walk(tree, (n) => { words += n.text ?? ""; });
      if (key === "pr") assert.ok(findById(tree, "r#1") || words.includes("Add login"), `pr page ${name}: the list row is drawn`);
      else assert.match(words, /No open issue|It loads again|No list yet|Nothing here|Loading…/, `issue page ${name}: the empty or loading state is drawn`);
    }
  }
  setLook({ dark: false, colours: null });
  noBad(problems);
});

const today = () => new Date(NOW).toISOString().slice(0, 10);
function usageForThreeAgents(models) {
  const day = today();
  return {
    data: {
      rows: [
        { day, agent: "codex", session: "s1", model: "gpt-6.2-sol", long: false, fast: false, cwd: "/code/web", repo: "/code/web", replies: 2, input: 1e6, write5: 0, write1h: 0, cached: 0, output: 1e6, cost: null },
        { day, agent: "claude-code", session: "s2", model: "claude-opus-5-6", long: false, fast: false, cwd: "/code/web", repo: "/code/web", replies: 1, input: 5e5, write5: 0, write1h: 0, cached: 0, output: 1e5, cost: null },
        { day, agent: "opencode", session: "s3", model: "kimi-k3", long: false, fast: false, cwd: "/code/web", repo: "/code/web", replies: 1, input: 2e5, write5: 0, write1h: 0, cached: 0, output: 0, cost: 0.4 },
      ],
      sessions: {}, skills: [], limits: [{ name: "Claude", label: "Weekly", percent: 40, at: NOW, resets: null, over: false }, { name: "Claude", label: "Daily", percent: 90, at: NOW, resets: null, over: false }],
      tasks: { plans: { [day]: 2 }, done: { [day]: 1 }, cards: { [day]: 3 } },
      skipped: 0, agents: { "claude-code": "ok", codex: "ok", opencode: "ok" },
    },
    models,
  };
}

test("the three agent cards' dots keep the statistics charts' exact colours, with the bars' dark circle in dark pages", () => {
  const prices = JSON.parse(readFileSync(join(modsDir, "prices.json"), "utf8"));
  const { models } = readPrices(prices, null);
  for (const [name, dark, colours] of COMBOS) {
    setLook({ dark, colours });
    const w = world({ setup: { jira: true, slack: true } });
    const page = new mods.stats.StatsPage(w.ctx.cx);
    page.size = { width: 1200, height: 900 };
    page.feed.feed.state = { lists: { usage: usageForThreeAgents(models) }, asOf: { usage: NOW }, loading: false, problem: null };
    page.feed.feed.lookState = { tried: NOW, on: true };
    page.feed.version++;
    const tree = page.render(w.ctx.cx);
    const costs = findById(tree, "costs");
    assert.ok(costs, `stats ${name}: the Cost per day card is drawn`);
    // Each agent's dot in the Cost card's legend: a small row of one dot and its agent's name.
    const legend = {};
    const isDot = (n) => n?.tag === "div" && "rounded_full" in (n.attrs ?? {}) && n.attrs?.size === 9 && Boolean(n.attrs?.bg);
    walk(costs, (n) => {
      const kids = n.kids ?? [];
      const ds = kids.filter(isDot);
      if (ds.length !== 1) return;
      const label = kids.filter((k) => k !== ds[0] && !isDot(k)).map((k) => (k.text ?? "").trim()).find((t) => ["Codex", "OpenCode", "Claude Code"].includes(t));
      if (label) legend[label] = ds[0].attrs.bg;
    });
    assert.deepEqual(Object.keys(legend).sort(), ["Claude Code", "Codex", "OpenCode"], `stats ${name}: three legends`);
    // Every coloured mark in the Cost card (bars and stripes, excluding the card, track and empty dots) is a legend colour.
    const surfaces = new Set([C.chrome, C.charcoalRaised, C.soft]);
    const barColours = new Set();
    walk(costs, (n) => {
      const bg = n.attrs?.bg;
      if (typeof bg !== "string") return;
      if (surfaces.has(bg)) return;
      if (n.elId === "costs") return;
      if (isDot(n)) return; // the legend dots themselves
      barColours.add(bg);
    });
    const wanted = new Set(Object.values(legend));
    for (const c of barColours) assert.ok(wanted.has(c), `stats ${name}: the bar colour ${c} matches a legend dot (${[...wanted].join(", ")})`);
    for (const c of wanted) assert.ok(barColours.has(c), `stats ${name}: the legend colour ${c} is on a bar`);
    // The three agent cards: the dot equals that agent's chart colour, and the circle is the bars' dark surface in dark pages.
    for (const [key, label] of [["codex", "Codex"], ["claude-code", "Claude Code"], ["opencode", "OpenCode"]]) {
      const card = findById(tree, `agent-${key}`);
      assert.ok(card, `stats ${name}: the ${key} agent card is drawn`);
      const dots = []; walk(card, (n) => { if (isDot(n)) dots.push(n.attrs.bg); });
      assert.equal(dots.length, 1, `stats ${name}: one dot on the ${key} card`);
      assert.equal(dots[0], legend[label], `stats ${name}: the ${key} card dot keeps the chart's colour`);
      let ring = null;
      walk(card, (n) => { if (n.tag === "h_flex" && n.attrs?.size === 32 && "rounded_full" in (n.attrs ?? {})) ring = n.attrs.bg; });
      assert.equal(ring, dark ? C.soft : "#1E1E1E", `stats ${name}: the ${key} circle is the dark surface in dark pages and 1.1.1's dark circle in light pages`);
    }
  }
  setLook({ dark: false, colours: null });
});

test("Links: the own link colour is on badges, Setup's links and the Colours example; links in prose keep the original highlight, in every combination", () => {
  const problems = [];
  for (const [name, dark, colours] of COMBOS) {
    setLook({ dark, colours });
    const w = world({});
    const setup = new mods.setup.Setup(w.ctx.cx);
    const linkCard = v_flex().bg(C.surface).p(12).gap(8).text_color(C.ink)
      .child(mods.ui.linkBadge("https://github.com/me/web/pull/1", 12.5))
      .child(mods.split.link("own-link", "https://github.com/me/web/pull/1"))
      .child(setup.link("setup-own-link", "Where Atlassian makes API tokens", "https://id.atlassian.com/manage-profile/security/api-tokens"));
    problems.push(...audit(linkCard, C.surface, `links ${name}`, optsFor(name)));
    // Badges take the own link ink and the wash derived from it.
    let badges = 0; walk(linkCard, (n) => { if (n.attrs?.bg === C.linkWash && n.attrs?.text_color === C.link) badges++; });
    assert.ok(badges >= 2, `links ${name}: linkBadge and split link take the own link ink and its wash`);
    const setupText = findById(linkCard, "setup-own-link")?.kids?.[0];
    assert.equal(setupText?.attrs?.text_color, C.link, `links ${name}: Setup's link takes the own link ink`);
    // Links in prose stay Herdr's own TextView, selectable, with the original highlight behind the layout's accent.
    const card = v_flex().bg(C.surface).p(12).gap(8).text_color(C.ink)
      .child(mods.ui.prose("links-a", "See [the guide](https://github.com/rakamaheka22/herdr-meoworc) and <https://github.com/me/web> and https://github.com/me/web/pull/2.", 500));
    problems.push(...audit(card, C.surface, `links prose ${name}`, optsFor(name)));
    const views = []; walk(card, (n) => { if (n.tag === "textview") views.push(n); });
    assert.equal(views.length, 1, `links ${name}: prose is one TextView`);
    assert.ok((views[0].attrs.highlights ?? []).length >= 2, `links ${name}: the addresses() highlight is drawn`);
    for (const [, , colour] of views[0].attrs.highlights) {
      assert.equal(colour, C.linkBack, `links ${name}: the prose highlight stays the original`);
      assert.equal(colour, "#ECE9FD", "the light purple in light and dark pages");
    }
    let ours = 0; walk(card, (n) => { if (typeof n.elId === "string" && n.elId.includes("-a") && n.handlers?.click) ours++; });
    assert.equal(ours, 0, `links ${name}: no link is drawn by our own prose parser`);
    const dlgCx = world({}).ctx.cx;
    const dlg = new mods.appearance.Appearance(dlgCx);
    dlg.hex.link.set_value(colours?.link ?? (dark ? "#C9C4FF" : "#6B4FD8"));
    for (const cb of dlg.hex.link.listeners.change ?? []) cb({}, dlgCx);
    const ex = findById(dlg.render(dlgCx), "example-link");
    assert.equal(ex.attrs.text_color, C.link); assert.equal(ex.attrs.bg, C.linkWash);
  }
  setLook({ dark: false, colours: null });
  noBad(problems);
});

test("Prose is Herdr's TextView for every text, with and without an own link colour: the probes reach it unchanged", () => {
  // `shown` is what 1.2.0's own Markdown preparation hands TextView: bare URLs become autolinks, nothing else changes.
  const probes = [
    { text: "Set XDG_CONFIG_HOME and HERDR_APP_HOME before starting" },
    { text: "Rename file_name_here and snake_case_name; keep a__b__c as it is" },
    { text: "See www.example.com and mail mia@example.com or <mailto:mia@example.com>" },
    { text: "A reference [the guide][ref] and [ref]: https://example.com", shown: "A reference [the guide][ref] and [ref]: <https://example.com>" },
    { text: "Plain https://github.com/me/web/pull/1 and <https://github.com/me/web> and [a link](https://github.com/x) stay Markdown", shown: "Plain <https://github.com/me/web/pull/1> and <https://github.com/me/web> and a link (<https://github.com/x>) stay Markdown" },
    { text: "Maths 2*3*4 and globs *.js and `code_name __x__` stay as written" },
  ];
  for (const colours of [null, { main: "#D4EE5B", second: "#B9B3F8", link: "#0EA5E9" }]) {
    for (const dark of [false, true]) {
      setLook({ dark, colours });
      for (const { text, shown = text } of probes) {
        const card = v_flex().bg(C.surface).text_color(C.ink).child(mods.ui.prose("probe", text, 500));
        const views = []; walk(card, (n) => { if (n.tag === "textview") views.push(n); });
        assert.equal(views.length, 1, `one TextView for: ${text}`);
        const tv = views[0];
        assert.equal(tv.text, shown, `the text reaches TextView unchanged: ${text}`);
        const expected = mods.cardsModel.addresses(tv.text).map(([from, to]) => [from, to, "#ECE9FD"]);
        assert.deepEqual(tv.attrs.highlights ?? [], expected, `addresses() picks the highlights and the original light/dark highlight colour: ${text}`);
        assert.equal(tv.attrs.selectable, true, "the text stays selectable");
        let ours = 0; walk(card, (n) => { if (typeof n.elId === "string" && n.elId.includes("-a")) ours++; });
        assert.equal(ours, 0, "nothing of ours is drawn for a link in prose");
      }
    }
  }
  setLook({ dark: false, colours: null });
});

test("A long address stays inside its badge: the badge's text truncates and the row shrinks around it", () => {
  setLook({ dark: false, colours: { main: "#D4EE5B", second: "#B9B3F8", link: "#0EA5E9" } });
  const longUrl = `https://github.com/rakamaheka22/herdr-meoworc/pull/123/files?diff=split&${"param=long".repeat(30)}`;
  const row = h_flex().w(300).child(mods.split.link("long-link", longUrl));
  const wrapper = findById(row, "long-link");
  assert.ok(wrapper, "the link button is drawn");
  assert.equal(wrapper.attrs.min_w, 0, "the button can shrink inside its row");
  const badge = wrapper.kids.find((k) => k.attrs?.bg === C.linkWash);
  assert.ok(badge, "the badge sits inside the button");
  assert.equal(badge.attrs.min_w, 0);
  assert.ok("max_w_full" in badge.attrs, "the badge never asks for more than the room it has");
  const inner = badge.kids[0];
  assert.equal(inner.attrs.min_w, 0);
  assert.ok("truncate" in inner.attrs, "the address is cut with an ellipsis, not wrapped over the card");
  assert.equal(inner.text, longUrl.replace(/^https:\/\//, ""));
  setLook({ dark: false, colours: null });
});

test("Links in prose on dark pages: the layout accent reads on the highlight (4.5:1), and every kind of link gets it", () => {
  const accent = JSON.parse(readFileSync(fileURLToPath(new URL("../layouts/meoworc.json", import.meta.url)), "utf8")).colors.accent;
  const ownColours = { main: "#D4EE5B", second: "#B9B3F8", link: "#0EA5E9" };
  for (const dark of [false, true]) {
    for (const colours of [null, ownColours]) {
      setLook({ dark, colours });
      assert.equal(C.linkBack, "#ECE9FD", "the prose highlight is the light purple, in light and dark pages");
      const ratio = contrast(accent, C.linkBack);
      assert.ok(ratio >= 4.5, `the layout accent ${accent} on the prose highlight ${C.linkBack} is ${ratio.toFixed(2)}:1 (${dark ? "dark" : "light"} pages)`);
    }
  }
  // Every kind of link prose() draws gets a highlight in dark pages, in that light purple.
  const kinds = [
    ["cleaned [text](url)", "See [the guide](https://github.com/rakamaheka22/herdr-meoworc) now"],
    ["<url>", "See <https://github.com/me/web> now"],
    ["bare http", "See https://github.com/me/web/pull/1 now"],
    ["www", "See www.example.com now"],
    ["email", "Write mia@example.com now"],
    ["reference link", "See [the guide][ref] now\n\n[ref]: https://github.com/rakamaheka22/herdr-meoworc"],
    ["mailto", "Write <mailto:mia@example.com> now"],
    ["picture turned into a link", "Look ![Chart](https://github.com/me/web/chart.png) now"],
    ["Jira link (jira: true)", "See [the guide|https://github.com/me/web] now", true],
  ];
  for (const colours of [null, ownColours]) {
    setLook({ dark: true, colours });
    for (const [label, text, jira = false] of kinds) {
      const card = v_flex().bg(C.surface).text_color(C.ink).child(mods.ui.prose("kind-" + label, text, 500, { jira }));
      const views = []; walk(card, (n) => { if (n.tag === "textview") views.push(n); });
      assert.ok(views.length >= 1, `${label}: prose is drawn`);
      const hits = views.flatMap((v) => v.attrs.highlights ?? []);
      assert.ok(hits.length >= 1, `${label}: gets a highlight in dark pages (texts: ${JSON.stringify(views.map((v) => v.text))})`);
      for (const [, , colour] of hits) assert.equal(colour, "#ECE9FD", `${label}: the highlight is the light purple`);
      assert.ok(views.every((v) => v.attrs.text_color === C.ink), `${label}: the words keep the page ink`);
    }
  }
  setLook({ dark: false, colours: null });
});

// The 15 colours of 1.1.1 (palette.js at v1.1.1) and the two alpha forms it drew.
const V111 = [
  "#1E1E1E", "#333336", "#E8E9EB", "#D9DBDF", "#FFFFFF", "#F1F2F4", "#DADCE0", "#6B4FD8", "#ECE9FD",
  "#D4EE5B", "#B9B3F8", "#8A8D93", "#63666B", "#444448", "#C9CBD0", "#8A8D9355", "#1E1E1E1F",
];

test("light pages with the original colours: the palette and every drawn colour are those of 1.1.1", async () => {
  setLook({ dark: false, colours: null });
  assert.equal(originalLook(), true, "light pages with the original colours are on the 1.1.1 look");
  // The colour roles equal 1.1.1's palette constants.
  assert.deepEqual(
    [C.ink, C.surface, C.soft, C.line, C.label, C.canvas, C.column, C.link, C.linkBack, C.main, C.second, C.primary, C.primaryFg, C.primaryHover],
    ["#1E1E1E", "#FFFFFF", "#F1F2F4", "#DADCE0", "#63666B", "#E8E9EB", "#D9DBDF", "#6B4FD8", "#ECE9FD", "#D4EE5B", "#B9B3F8", "#1E1E1E", "#FFFFFF", "#333336"],
  );
  assert.deepEqual([C.charcoal, C.card, C.lime, C.lavender, C.charcoalRaised, C.muted], ["#1E1E1E", "#FFFFFF", "#D4EE5B", "#B9B3F8", "#333336", "#8A8D93"]);
  assert.deepEqual([C.chrome, C.chromeRaised, C.onChrome, C.chromeMuted, C.chromeIdle, C.chromeLabel, C.chromeSoft, C.chromeHover], ["#1E1E1E", "#333336", "#FFFFFF", "#8A8D93", "#C9CBD0", "#63666B", "#F1F2F4", "#444448"]);
  // No series mark is toned on a light original page: the 1.1.1 colours come back as they were.
  for (const colour of ["#D4EE5B", "#B9B3F8", "#FFFFFF", "#1E1E1E", "#8A8D93"]) for (const bg of ["#FFFFFF", "#F1F2F4", "#E8E9EB", "#333336", "#1E1E1E"]) assert.equal(seriesOn(colour, bg), colour, `${colour} on ${bg}`);
  // Draw the components and collect every colour attribute (normal and hover).
  const colours = new Set();
  const collect = (tree) => walk(tree, (n) => {
    for (const v of [n.attrs?.bg, n.attrs?.text_color, n.attrs?.hover?.bg, n.attrs?.hover?.text_color]) {
      if (typeof v === "string" && /^#[0-9A-Fa-f]{6}([0-9A-Fa-f]{2})?$/.test(v)) colours.add(v.toUpperCase());
    }
  });
  const prices = JSON.parse(readFileSync(join(modsDir, "prices.json"), "utf8"));
  const { models } = readPrices(prices, null);
  // Waiting and spinner.
  collect(mods.ui.waiting());
  assert.equal(findById(mods.ui.waiting(), "…") ?? true, true);
  let spinnerInk = null; walk(mods.ui.waiting(), (n) => { if (n.tag === "svg" && n.attrs?.path?.endsWith("spinner.svg")) spinnerInk = n.attrs.text_color; });
  assert.equal(spinnerInk, "#B9B3F8", "the spinner keeps 1.1.1's lavender");
  // TerminalHead and the Activity card.
  { const w = world({ setup: { jira: true, slack: true }, agents: [agent("t1")], panes: [pane("t1", "Fix login")], focused: { agent: "t1" } });
    collect(new mods.cards.TerminalHead().render(w.ctx.cx));
    const act = new mods.cards.ActivityCard(w.ctx.cx); act.size = { width: 300, height: 200 }; collect(act.render()); }
  // Kanban page with a card and a panel message.
  { const w = world({ setup: { jira: true, slack: true }, cards: [["c1.md", cardText("plan", "Add login")]], agents: [agent("t1")], panes: [pane("t1", "Fix login")] });
    const page = new mods.kanban.KanbanPage(w.ctx.cx);
    page.cards.folder = FOLDER; page.cards.state = "ready";
    page.cards.list = [{ name: "c1.md", title: "Add login", kind: "plan", from: "coordinator", created: NOW - HOUR, text: "Body", key: "c1", broken: false, answer: null, started: null, ticket: null }];
    page.panel.row = { address: "t1", kind: "agent", name: "Fix login", status: "working", since: NOW - HOUR, task: "Add login", cwd: "/code/web" };
    page.panel.session = () => "s1";
    page.panel.said = { key: "s1", ok: true, messages: [{ who: "you", at: NOW, text: "Please add a login page" }, { who: "worker", at: NOW, text: "On it" }] };
    collect(page.render(w.ctx.cx)); }
  // Statistics and the three agent cards.
  { const w = world({ setup: { jira: true, slack: true } });
    const page = new mods.stats.StatsPage(w.ctx.cx); page.size = { width: 1200, height: 900 };
    page.feed.feed.state = { lists: { usage: usageForThreeAgents(models) }, asOf: { usage: NOW }, loading: false, problem: null };
    page.feed.feed.lookState = { tried: NOW, on: true }; page.feed.version++;
    collect(page.render(w.ctx.cx)); }
  // Worker panel with a message from you.
  { const w = world({});
    const panel = new mods.worker.WorkerPanel(w.ctx.cx, () => {});
    panel.row = { address: "t1", kind: "agent", name: "Fix login", status: "working", since: NOW - HOUR, task: "Add login", cwd: "/code/web" };
    panel.session = () => "s1";
    panel.said = { key: "s1", ok: true, messages: [{ who: "you", at: NOW, text: "Please add a login page" }, { who: "worker", at: NOW, text: "On it" }] };
    collect(panel.render({ openTerminal() {}, openNote() {}, close() {} })); }
  // Setup steps and the closing screen.
  { const w = world({ setup: { jira: true, slack: true } });
    w.state.knownAgents = [{ key: "claude", name: "Claude Code", run: ["claude"], installed: true }];
    const setup = new mods.setup.Setup(w.ctx.cx);
    setup.loaded = true; setup.known = w.state.knownAgents; setup.lead = "claude"; setup.worker = "claude";
    setup.sources = { jira: null, slack: null }; setup.vaults = []; setup.step = 0;
    for (const step of [0, 1, 2, 3]) {
      setup.step = step;
      if (step === 2) { setup.switches.jira = { value: true, touched: true }; setup.ownMode.jira = true; setup.jiraUrl.set_value("team.atlassian.net"); setup.jiraUser.set_value("mia@site.example"); setup.jiraToken.set_value("not-a-real-token"); setup.tested.jira = { ok: true, sentence: "Connected as Mia." }; }
      if (step === 3) { setup.switches.slack = { value: true, touched: true }; setup.ownMode.slack = true; setup.slackToken.set_value("not-a-real-token"); }
      collect(setup.render(w.ctx.cx));
    }
    setup.after = "start"; collect(setup.render(w.ctx.cx)); }
  // Links: a badge and links in Markdown, in the original light colours.
  collect(v_flex().bg(C.surface).p(12).gap(8).text_color(C.ink)
    .child(mods.ui.linkBadge("https://github.com/me/web/pull/1", 12.5))
    .child(mods.ui.prose("parity-links", "See [the guide](https://github.com/rakamaheka22/herdr-meoworc) here.", 400)));
  // Sidebar (chosen row, progress, needs dot, error) and the Board cards' status pills.
  { const w = sidebarWorld({}, false, null); const side = new mods.sidebar.Sidebar(w.ctx.cx);
    side.progress.known.set("term-1", { done: 1, total: 4, percent: 25 });
    side.progress.known.set("term-2", { done: 2, total: 4, percent: 50 });
    side.lookError = mods.look.LOOK_ERROR;
    await w.ctx.tick(); collect(side.render(w.ctx.cx)); }
  { const w = world({ setup: { jira: true, slack: true } }); w.state.page = "board";
    const sprint = new mods.lists.SprintCard(w.ctx.cx);
    sprint.feed.state = { lists: { sprint: { names: ["Sprint 1"], more: false, items: [{ key: "WEB-1", title: "Add login", status: "In progress", phase: "doing", url: "https://site.atlassian.net/browse/WEB-1" }, { key: "WEB-2", title: "Fix tests", status: "Done", phase: "done", url: "https://site.atlassian.net/browse/WEB-2" }] } }, asOf: { sprint: NOW }, loading: false, problem: null };
    sprint.feed.version++; collect(sprint.render(w.ctx.cx)); }
  // Only 1.1.1's colours are drawn (the worker initials' calm backgrounds are the faces' own, not the look),
  // and the ones the look could have toned are there.
  const extra = [...colours].filter((c) => !V111.includes(c) && !mods.initials.FACE_BACKGROUNDS.includes(c));
  assert.deepEqual(extra, [], `colours not in v1.1.1: ${extra.join(", ")}`);
  for (const c of ["#B9B3F8", "#D4EE5B", "#1E1E1E", "#333336", "#FFFFFF", "#F1F2F4", "#8A8D93"]) assert.ok(colours.has(c), `v1.1.1 colour ${c} is drawn`);
  for (const c of ["#8B86BA", "#8A9B3B", "#7F8F37"]) assert.ok(!colours.has(c), `the toned colour ${c} is not drawn on a light original page`);
  setLook({ dark: false, colours: null });
});

test("TopBar shares the window width with the Appearance dialog (the same size it uses for the Activity card)", async () => {
  setLook({ dark: false, colours: null });
  const { rememberWindow, windowWidthNow } = mods.appearance;
  rememberWindow(null);
  const w = world({ setup: { jira: true, slack: true } });
  w.state.page = "board"; w.state.keys = [];
  const top = new mods.topbar.TopBar(w.ctx.cx);
  await w.ctx.settle();
  const tree = top.render(w.ctx.cx);
  let size = null;
  walk(tree, (n) => { if (n.elId === "topbar" && typeof n.attrs?.on_size_change === "function") size = n.attrs.on_size_change; });
  assert.equal(typeof size, "function", "the top bar reports its size");
  size({ width: 1000, height: 64 });
  assert.equal(windowWidthNow(), 1000, "the Appearance dialog can bound its width by the window's width");
  rememberWindow(null);
});

test("the Kanban page only tracks the photos it draws", () => {
  setLook({ dark: false, colours: null });
  const w = world({ setup: { jira: true, slack: true }, cards: [], agents: [agent("t1", { pane: "p-t1" })], panes: [pane("t1", "Fix login")] });
  w.state.page = "kanban";
  const page = new mods.kanban.KanbanPage(w.ctx.cx);
  page.cards.folder = FOLDER; page.cards.state = "ready"; page.cards.list = [];
  page.render(w.ctx.cx);
  const before = page.photos.seen;
  // A plain terminal tab row (no agent, no face drawn on this page): no new redraw burst.
  w.state.spaces[0].tabs.push({ id: "t2", name: "Docs", named: true, active: false, status: null });
  w.state.panes.push(pane("t2", "Docs"));
  page.render(w.ctx.cx);
  assert.equal(page.photos.seen, before, "a plain terminal row that Kanban draws no picture for starts nothing");
  // A new agent entry (whose face is drawn) does change the pictures.
  w.state.agents.push(agent("t2", { pane: "p-t2" })); // worker-3, a different photo from t1's worker-4
  page.render(w.ctx.cx);
  assert.notEqual(page.photos.seen, before, "a new agent face changes the pictures");
});

test("Windows parts follow the look: platform.js's sentences and links contrast in light, dark and own colours", async () => {
  const problems = [];
  const prevArch = globalThis.__testArch;
  try {
    for (const [name, dark, colours] of COMBOS) {
      setLook({ dark, colours });
      globalThis.__testArch = "arm64"; // the Windows on ARM sentence is shown too
      const w = world({ setup: { jira: false, slack: true } });
      w.state.window = { platform: "windows", visible: true, buttons: true };
      w.state.settings = { wsl: true };
      const saved = w.state.exec;
      w.state.exec = async (cmd, args) => {
        const a = Array.isArray(args) ? args : [];
        if (String(a[0] ?? "").endsWith(".py")) return saved(cmd, args); // the world's keys.py answers
        if (cmd === "python3" && a[0] === "--version") return { code: 1, stdout: "", stderr: "" };
        if (cmd === "git" || cmd === "py" || cmd === "python" || cmd === "python3" || /sh\.exe$/i.test(String(cmd))) return { code: 1, stdout: "", stderr: "" };
        return saved(cmd, args);
      };
      await mods.platform.preparePlatform(true);
      assert.ok(mods.platform.gitProblem(), "missing Git is known");
      // Setup: the Git, ARM and WSL sentences at the top, and Python 3's missing note and link name.
      const setup = new mods.setup.Setup(w.ctx.cx);
      setup.loaded = true; setup.known = [{ key: "claude", name: "Claude Code", run: ["claude"], installed: true }];
      setup.lead = "claude"; setup.worker = "claude"; setup.sources = { jira: null, slack: null }; setup.vaults = []; setup.step = 2;
      setup.git = mods.platform.gitProblem(); setup.arm = mods.platform.armProblem(); setup.wsl = mods.platform.wslProblem(); setup.py = false;
      const sTree = setup.render(w.ctx.cx);
      problems.push(...audit(sTree, C.card, `setup windows ${name}`, optsFor(name)));
      for (const id of ["setup-git", "setup-wsl", "setup-arm"]) assert.ok(findById(sTree, id), `setup windows ${name}: ${id} is drawn`);
      let sWords = ""; walk(sTree, (n) => { sWords += n.text ?? ""; });
      assert.match(sWords, /Python 3 is not installed/, "the pythonMissingNote sentence is drawn");
      assert.match(sWords, /Where to get Python 3/, "the pythonLinkLabel link is drawn");
      // Inbox: the missing Git and Windows on ARM banners.
      w.state.page = "inbox";
      const inbox = new mods.inbox.InboxPage(w.ctx.cx); await w.ctx.tick();
      const iTree = inbox.render(w.ctx.cx);
      problems.push(...audit(iTree, canvasFor(dark), `inbox windows ${name}`, optsFor(name)), ...marks(iTree, canvasFor(dark), `inbox windows ${name}`, optsFor(name)));
      for (const id of ["no-git", "no-arm"]) assert.ok(findById(iTree, id), `inbox windows ${name}: ${id} is drawn`);
    }
  } finally {
    globalThis.__testArch = prevArch;
  }
  setLook({ dark: false, colours: null });
  noBad(problems);
});


test("the Git button shows whenever a worker's terminal is open, agent or plain shell, and not for a mod pane", async () => {
  const w = world({ setup: { jira: true, slack: true } });
  w.state.page = "work";
  w.state.keys = [];
  w.state.spaces[0].tabs[0].active = true;
  // A plain shell: a terminal, not an agent.
  w.state.panes = [{ tab: "t1", pane: "p1", terminal: "term-plain", title: "zsh", cwd: "/code/web", focused: true, program: { name: "zsh", key: "shell", shell: true, icon: "icons/terminal.svg", tint: true } }];
  const top = new mods.topbar.TopBar(w.ctx.cx);
  await w.ctx.settle();
  assert.ok(findById(top.render(w.ctx.cx), "panel-git"), "a plain shell has the Git button");
  // An agent (Claude Code).
  w.state.panes = [{ tab: "t1", pane: "p1", terminal: "term-agent", title: "claude", cwd: "/code/web", focused: true, program: { name: "claude", key: "claude", agent: true, icon: "icons/agents.svg", tint: true, name: "Claude Code" } }];
  w.state.agents = [agent("term-agent", { pane: "p1", status: "working" })];
  assert.ok(findById(top.render(w.ctx.cx), "panel-git"), "an agent has the Git button");
  // A mod pane: no terminal to belong to a worker.
  w.state.agents = [];
  w.state.panes = [{ tab: "t1", pane: "p1", terminal: null, mod: "meoworc", title: "Meoworc", cwd: null, focused: true }];
  assert.equal(findById(top.render(w.ctx.cx), "panel-git"), null, "no worker terminal, no Git button");
});
