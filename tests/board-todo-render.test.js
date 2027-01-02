// Draws the Board's Inbox and reviews card with small stand-ins for gpui-kit, gpui-base and herdr:
// both tabs, 0/1/5/6 items, See more, an unknown number, and the sprint card coming back with Jira on.
import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

const modsDir = fileURLToPath(new URL("../mods/meoworc/", import.meta.url));
const temp = mkdtempSync(join(tmpdir(), "bento board todo "));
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
      if (p === "on_mouse_down") return (btn, fn) => { t.handlers.mouseDown = fn; return api; };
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
export const svg = () => __el("svg");
export const image = () => __el("img");
export class Background { }
export class PathBuilder { }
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
export const appHome = () => "/app";
export const home = () => "/home/mia";
export const checking = () => s.checking === true;
export const exec = (...a) => (s.exec ? s.exec(...a) : Promise.resolve({ code: 0, stdout: "", stderr: "" }));
export const shared = (k) => (s.shared && Object.prototype.hasOwnProperty.call(s.shared, k) ? s.shared[k] : null);
export const setShared = (k, v) => { (s.shared ??= {})[k] = v; return null; };
export const run = (cmd, args) => { (s.runs ??= []).push([cmd, args]); return null; };
export const props = () => ({ overlay: "o1" });
export const openOverlay = (spec) => { (s.overlays ??= []).push(spec); return null; };
export const closeOverlay = () => null;
export const notify = () => null;
export const settings = () => s.settings ?? {};
export const window = () => s.window ?? { platform: "macos", visible: true };
export const layout = () => ({ id: "root", children: [{ id: "pages", active: s.page ?? "board" }] });
export const panes = () => [];
export const spaces = () => [];
export const agents = () => s.agents ?? [];
export const machines = () => [];
export const terminals = () => [];
export const focused = () => null;
export const knownAgents = () => Promise.resolve([]);
export const pickFolder = () => Promise.resolve(null);
export const pickFiles = () => Promise.resolve(null);
export const playSound = () => null;
export const readTextFile = (p) => Promise.resolve(s.files && p in s.files ? s.files[p] : null);
export const writeTextFile = (p, t, e) => { (s.writes ??= []).push([p, t]); return Promise.resolve(); };
export const watchFolder = () => new Promise(() => {});
export const setAgentOrder = () => null;
`);

const { TodoCard } = await import(pathToFileURL(join(temp, "mods/meoworc/board-todo.js")));
const { SprintCard } = await import(pathToFileURL(join(temp, "mods/meoworc/board-lists.js")));
const { syncSprint } = await import(pathToFileURL(join(temp, "mods/meoworc/services.js")));
const { sharedFeed } = await import(pathToFileURL(join(temp, "mods/meoworc/shared-feed.js")));
const { C } = await import(pathToFileURL(join(temp, "mods/meoworc/palette.js")));
const { PullsPage } = await import(pathToFileURL(join(temp, "mods/meoworc/pr.js")));
const herdr = await import(pathToFileURL(join(temp, "node_modules/herdr/index.js")));

/** A fake drawing context: timers can be run, and focus handles answer. */
function context() {
  const timers = [], pending = [];
  const cx = {
    spawn(fn) { const p = Promise.resolve().then(() => fn(cx)); p.catch(() => {}); pending.push(p); return p; },
    notify() {},
    focus_handle() { const h = { focused: false, focus() { h.focused = true; }, blur() { h.focused = false; }, is_focused: () => h.focused }; return h; },
    stop_propagation() {},
    timer: {
      after(ms, fn) { timers.push({ ms, fn, once: true }); },
      every(ms, fn) { timers.push({ ms, fn, once: false }); },
    },
  };
  const tick = async (n = 4) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };
  const runTimers = (ms) => { for (const t of [...timers]) if (t.ms <= ms) { if (t.once) timers.splice(timers.indexOf(t), 1); t.fn(cx); } };
  const settle = async () => { await tick(); for (let i = 0; i < 20 && pending.length; i++) { const now = pending.splice(0); await Promise.allSettled(now); await tick(1); } };
  return { cx, tick, runTimers, settle, timers };
}

const walk = (n, fn) => { if (!n || typeof n === "string") return; fn(n); for (const k of n.kids ?? []) walk(k, fn); };
function byId(tree, id) { let found = null; walk(tree, (n) => { if (n.elId === id) found = n; }); return found; }
function ids(tree) { const out = []; walk(tree, (n) => { if (n.elId) out.push(n.elId); }); return out; }
function text(tree) { let out = ""; walk(tree, (n) => { out += n.text; }); return out; }
const textOf = (node) => (node ? text(node) : "");
function inOrder(tree, prefix) { const out = []; walk(tree, (n) => { if (typeof n.elId === "string" && n.elId.startsWith(prefix)) out.push(n); }); return out; }
/** The pressable rows of a list, in the order drawn. */
const rowsOf = (tree, prefix) => inOrder(tree, prefix).filter((n) => typeof n.handlers.click === "function");
const cardText = (kind, title, at, extra = "") => `---\nkind: ${kind}\ntitle: "${title}"\nfrom: "coordinator"\n${at ? `created: ${new Date(at).toISOString()}\n` : ""}${extra}---\nBody of ${title}\n`;

const NOW = Date.now(), HOUR = 3_600_000;
const FOLDER = "/vault/AI Harness";

/** The stand-ins' Herdr with a notes folder, some cards, and the shared lists in the state the test asks for. */
function world({ cards = [], setup = { jira: false, slack: false }, folder = true, slackItems = [] } = {}) {
  const files = {};
  if (folder) {
    files[`${FOLDER}/.modern-bento`] = "";
    for (const [name, content] of cards) files[`${FOLDER}/Inbox/${name}`] = content;
  }
  const state = { page: "board", shared: { ...(folder ? { "meoworc.harness": { folder: FOLDER } } : {}), "meoworc.setup": setup }, files, runs: [], writes: [] };
  state.exec = async (cmd, args) => {
    if (cmd === "ls" && args?.[0] === "-1") {
      const dir = args[1];
      const names = Object.keys(files).filter((p) => p.startsWith(`${dir}/`) && !p.slice(dir.length + 1).includes("/")).map((p) => p.slice(dir.length + 1));
      return { code: 0, stdout: names.join("\n"), stderr: "" };
    }
    if (cmd === "python3" && String(args?.[0]).endsWith("jira.py") && args?.[1] === "sprint") return { code: 0, stdout: JSON.stringify(state.sprintAnswer ?? { ok: false, problem: "none" }) };
    if (cmd === "python3" && String(args?.[0]).endsWith("keys.py") && args?.[1] === "status") return { code: 0, stdout: JSON.stringify({ ok: true, jira: null, slack: null, words: false, tools: { uvx: true } }) };
    return { code: 0, stdout: "", stderr: "" };
  };
  herdr.__set(state);
  const ctx = context();
  const todo = new TodoCard(ctx.cx);
  resetFeeds();
  if (slackItems.length) feed("slack", { lists: { mentions: { items: slackItems } } });
  return { state, ctx, todo, feed };
}

/** Sets what one shared list last answered. */
function feed(name, { lists = null, problem = null } = {}) {
  const f = sharedFeed(name, () => ({}));
  f.state = { lists, asOf: lists ? { [Object.keys(lists)[0] ?? "x"]: NOW } : null, loading: false, problem };
  f.lookState = { tried: NOW, on: true };
  f.version++;
}
function resetFeeds() {
  feed("tickets", { lists: { news: { items: [] } } });
  feed("slack", { lists: { mentions: { items: [] } } });
  feed("waiting", { lists: { waiting: 0 } });
  feed("pulls", { lists: { review: { items: [], total: 0, loaded: 0 } } });
}

/** Draws the card once its notes folder has been read. */
async function show(todo, ctx) {
  let tree = todo.render(ctx.cx);
  await ctx.tick();
  return todo.render(ctx.cx);
}
function press(ctx, todo, tree, id) {
  const node = byId(tree, id);
  assert.ok(node, `#${id} is on screen`);
  assert.equal(typeof node.handlers.click, "function", `#${id} can be pressed`);
  node.handlers.click({}, ctx.cx);
  return todo.render(ctx.cx);
}
const chooseInbox = (ctx, todo, tree) => (byId(tree, "todo-tab-inbox").attrs.aria_selected ? tree : press(ctx, todo, tree, "todo-tab-inbox"));
const choosePulls = (ctx, todo, tree) => (byId(tree, "todo-tab-pulls").attrs.aria_selected ? tree : press(ctx, todo, tree, "todo-tab-pulls"));

test("the Inbox tab shows what waits for the person: 0, 1, 5 and 6 items, newest first, five at most, with See more", async () => {
  // None: the empty words, a known 0, and See more still there.
  let w = world({ cards: [] }); let { ctx, todo } = w;
  let tree = await show(todo, ctx);
  tree = chooseInbox(ctx, todo, tree);
  assert.deepEqual([byId(tree, "todo-tab-inbox").labels, byId(tree, "todo-tab-pulls").labels], [["Inbox (0)"], ["Pull requests (0)"]]);
  assert.match(text(tree), /Nothing waits for you\./);
  assert.equal(byId(tree, "todo-see-inbox")?.labels[0], "See more");
  assert.equal(rowsOf(tree, "todo-inbox-").length, 0);

  // One.
  w = world({ cards: [["one.md", cardText("plan", "Add login", NOW - 2 * HOUR)]] }); ({ ctx, todo } = w);
  tree = await show(todo, ctx);
  assert.equal(byId(tree, "todo-tab-inbox").labels[0], "Inbox (1)");
  let rows = rowsOf(tree, "todo-inbox-");
  assert.equal(rows.length, 1);
  const rowText = textOf(rows[0]);
  assert.match(rowText, /Add login/); assert.match(rowText, /Plan/); assert.match(rowText, /2h/);
  // The row is the Inbox page's row drawing (kind badge and age on top, title, then its source), on a card:
  // a line tells it from the card behind it, and the list scrolls inside the card with See more below.
  assert.ok("border_1" in rows[0].attrs && rows[0].attrs.border_color === C.line, "a card item has a line against the card behind it");
  assert.equal(rows[0].attrs.bg, C.card);
  const top = rows[0].kids[0];
  assert.ok(textOf(top).includes("Plan") && textOf(top).includes("2h"), "kind badge and age on top");
  assert.match(textOf(rows[0].kids[1]), /Add login/, "the title is the heading");
  assert.match(textOf(rows[0].kids[2]), /C\.A\.T/, "then its source");
  assert.equal(byId(tree, "todo-see-inbox")?.attrs.h, 32, "See more stays below the list");
  assert.ok(byId(tree, "todo-inbox-list") && "overflow_y_scrollbar" in byId(tree, "todo-inbox-list").attrs && byId(tree, "todo-inbox-list").attrs.min_h === 0, "the list scrolls inside the card");
  assert.ok(byId(tree, "todo-see-inbox"));

  // Five: all shown.
  w = world({ cards: Array.from({ length: 5 }, (_, n) => [`c${n}.md`, cardText(n % 2 ? "question" : "plan", `Card ${n}`, NOW - (n + 1) * HOUR)]) }); ({ ctx, todo } = w);
  tree = await show(todo, ctx);
  tree = chooseInbox(ctx, todo, tree);
  assert.equal(byId(tree, "todo-tab-inbox").labels[0], "Inbox (5)");
  rows = rowsOf(tree, "todo-inbox-");
  assert.equal(rows.length, 5);
  assert.deepEqual(rows.map((r) => /Card \d/.exec(textOf(r))[0]), ["Card 0", "Card 1", "Card 2", "Card 3", "Card 4"]); // newest first
  assert.ok(byId(tree, "todo-see-inbox"));

  // Six, over cards and a Slack mention: the number is all six, the list five, mixed kinds and newest first.
  const slackAt = NOW - 30 * 60_000;
  w = world({
    cards: Array.from({ length: 5 }, (_, n) => [`c${n}.md`, cardText(n === 3 ? "comment" : n % 2 ? "question" : "plan", `Card ${n}`, NOW - (n + 2) * HOUR, n === 3 ? "ticket: ABC-1\n" : "")]),
    setup: { jira: false, slack: true },
    slackItems: [{ key: "C1/1.1", at: slackAt, who: "Mia", channel: "web", text: "Can you look?", url: "https://team.slack.com/x" }],
  }); ({ ctx, todo } = w);
  tree = await show(todo, ctx);
  tree = chooseInbox(ctx, todo, tree);
  assert.equal(byId(tree, "todo-tab-inbox").labels[0], "Inbox (6)");
  rows = rowsOf(tree, "todo-inbox-");
  assert.equal(rows.length, 5, "only five rows are drawn");
  const all = text(tree);
  assert.ok(all.includes("Mia in web") && all.includes("Slack"), "the Slack mention is among them, with its kind");
  assert.ok(all.includes("To send") && all.includes("Plan") && all.includes("Question"), "kinds are named");
  assert.ok(!all.includes("Card 4"), "the oldest card is the one left out");
  assert.ok(rows[0].elId.includes("slack:") && textOf(rows[0]).includes("Mia in web"), "the newest is first");
  assert.equal(byId(tree, "todo-see-inbox")?.labels[0], "See more");

  // See more opens the Inbox page.
  w.state.runs.length = 0;
  const after = press(ctx, todo, tree, "todo-see-inbox");
  assert.deepEqual(w.state.runs, [["layout.select", { stack: "pages", child: "inbox" }]]);
  // An Inbox row opens that item on the Inbox page.
  w.state.runs.length = 0;
  const first = rowsOf(after, "todo-inbox-")[0];
  assert.equal(typeof first.handlers.click, "function");
  first.handlers.click({}, ctx.cx);
  assert.equal(w.state.shared["meoworc.inbox-at"].key, first.elId.slice("todo-inbox-".length));
  assert.deepEqual(w.state.runs, [["layout.select", { stack: "pages", child: "inbox" }]]);
});

test("the Pull requests tab counts the whole number and lists the page's first five, with See more", async () => {
  const prs = (count) => Array.from({ length: count }, (_, n) => ({ key: `p${n}`, title: `Review PR ${n}`, repo: "mia/shop", number: 100 + n, updated: NOW - (n + 1) * HOUR, state: ["approved", "changes", "waiting", "open"][n % 4], draft: false, author: n % 2 ? "sam" : "mia" }));
  // None: a known 0 and the empty words.
  let w = world(); let { ctx, todo } = w;
  let tree = await show(todo, ctx);
  tree = choosePulls(ctx, todo, tree);
  assert.equal(byId(tree, "todo-tab-pulls").labels[0], "Pull requests (0)");
  assert.match(text(tree), /No pull request waits for your review\./);
  assert.equal(byId(tree, "todo-see-pulls")?.labels[0], "See more");
  assert.equal(inOrder(tree, "todo-pr-p").length, 0);

  // One.
  w = world(); ({ ctx, todo } = w);
  feed("waiting", { lists: { waiting: 1 } });
  feed("pulls", { lists: { review: { items: prs(1), total: 1, loaded: 1 }, mine: { items: [], total: 0, loaded: 0 }, drafts: { items: [], total: 0, loaded: 0 } } });
  tree = await show(todo, ctx);
  tree = choosePulls(ctx, todo, tree);
  assert.equal(byId(tree, "todo-tab-pulls").labels[0], "Pull requests (1)");
  let rows = inOrder(tree, "todo-pr-p");
  assert.equal(rows.length, 1);
  assert.match(textOf(rows[0]), /Review PR 0/); assert.match(textOf(rows[0]), /mia\/shop #100/); assert.match(textOf(rows[0]), /1h/);
  // The row is the Pull requests page's row drawing: status badge and age on top, title, then repo #number · author.
  assert.ok("border_1" in rows[0].attrs && rows[0].attrs.border_color === C.line, "a card item has a line against the card behind it");
  assert.ok(textOf(rows[0].kids[0]).includes("Approved") && textOf(rows[0].kids[0]).includes("1h"), "status badge and age on top");
  assert.match(textOf(rows[0].kids[1]), /Review PR 0/, "the title is the heading");
  assert.equal(textOf(rows[0].kids[2]), "mia/shop #100 · mia", "then repo #number · author");
  // The Board card and the page share one list (same PULLS query, which carries state and author): no extra request.
  const page = new PullsPage(ctx.cx);
  assert.equal(page.feed.feed, todo.pulls.feed, "the same shared pulls list as the page");
  assert.ok(Array.isArray(page.feed.feed.state.lists.review.items) && page.feed.feed.state.lists.review.items[0].author === "mia" && page.feed.feed.state.lists.review.items[0].state === "approved");
  assert.ok(byId(tree, "todo-pulls-list") && "overflow_y_scrollbar" in byId(tree, "todo-pulls-list").attrs && byId(tree, "todo-pulls-list").attrs.min_h === 0, "the list scrolls inside the card");

  // Six items loaded, nine found: the whole number 9, the page's first five in its order.
  w = world(); ({ ctx, todo } = w);
  feed("waiting", { lists: { waiting: 9 } });
  feed("pulls", { lists: { review: { items: prs(6), total: 9, loaded: 6 }, mine: { items: [], total: 0, loaded: 0 }, drafts: { items: [], total: 0, loaded: 0 } } });
  tree = await show(todo, ctx);
  tree = choosePulls(ctx, todo, tree);
  assert.equal(byId(tree, "todo-tab-pulls").labels[0], "Pull requests (9)");
  rows = inOrder(tree, "todo-pr-p");
  assert.equal(rows.length, 5);
  assert.deepEqual(rows.map((r) => /Review PR \d/.exec(textOf(r))[0]), ["Review PR 0", "Review PR 1", "Review PR 2", "Review PR 3", "Review PR 4"]);
  assert.ok(byId(tree, "todo-see-pulls"));

  // See more opens the Pull requests page; a row opens that pull request there.
  w.state.runs.length = 0;
  const after = press(ctx, todo, tree, "todo-see-pulls");
  assert.deepEqual(w.state.runs, [["layout.select", { stack: "pages", child: "pr" }]]);
  w.state.runs.length = 0;
  inOrder(after, "todo-pr-p")[0].handlers.click({}, ctx.cx);
  assert.equal(w.state.shared["meoworc.pr-at"].key, "p0");
  assert.deepEqual(w.state.runs, [["layout.select", { stack: "pages", child: "pr" }]]);
});

test("the tab group has roles and labels, fits both tabs, and the choice stays while the app is open", async () => {
  const w = world({ cards: [["a.md", cardText("plan", "One", NOW - HOUR)]] }); const { ctx, todo } = w;
  let tree = await show(todo, ctx);
  tree = chooseInbox(ctx, todo, tree);
  const group = byId(tree, "todo-tabs");
  assert.equal(group.attrs.role, "tab_list");
  assert.ok("self_start" in group.attrs, "the group is only as wide as its tabs, not the card");
  const inbox = byId(tree, "todo-tab-inbox"), pulls = byId(tree, "todo-tab-pulls");
  assert.deepEqual([inbox.attrs.role, pulls.attrs.role], ["tab", "tab"]);
  assert.deepEqual([inbox.attrs.aria_selected, pulls.attrs.aria_selected], [true, false]);
  assert.deepEqual([inbox.attrs.bg, pulls.attrs.bg], [C.lime, C.card]); // the chosen one looks chosen
  assert.ok(inbox.attrs.track_focus && pulls.attrs.track_focus && inbox.attrs.tab_index === 0 && pulls.attrs.tab_index === 0);
  assert.deepEqual([inbox.labels, pulls.labels], [["Inbox (1)"], ["Pull requests (0)"]]);
  // Both are reachable: by pointer and by the keyboard.
  assert.equal(typeof inbox.handlers.click, "function");
  tree = press(ctx, todo, tree, "todo-tab-pulls");
  assert.deepEqual([byId(tree, "todo-tab-inbox").attrs.aria_selected, byId(tree, "todo-tab-pulls").attrs.aria_selected], [false, true]);
  assert.deepEqual([byId(tree, "todo-tab-inbox").attrs.bg, byId(tree, "todo-tab-pulls").attrs.bg], [C.card, C.lime]);
  byId(tree, "todo-tab-inbox").handlers.keyDown({ key: "enter" }, ctx.cx);
  tree = todo.render(ctx.cx);
  assert.equal(byId(tree, "todo-tab-inbox").attrs.aria_selected, true);
  // Another copy of the card (as the app opens it again) keeps the choice made in this one.
  tree = press(ctx, todo, tree, "todo-tab-pulls");
  const ctx2 = context(), other = new TodoCard(ctx2.cx);
  const second = other.render(ctx2.cx);
  assert.equal(byId(second, "todo-tab-pulls").attrs.aria_selected, true);
  press(ctx2, other, second, "todo-tab-inbox");
});

test("an unknown number shows no number, and loading, no notes folder and not signed in are said as the other cards say it", async () => {
  // Loading: no number yet, and a loading spinner's words.
  let w = world({ cards: [] });
  feed("waiting", { lists: null }); feed("pulls", { lists: null }); // the lists have not answered yet
  let tree = w.todo.render(w.ctx.cx);
  assert.equal(byId(tree, "todo-tab-inbox").labels[0], "Inbox");
  assert.equal(byId(tree, "todo-tab-pulls").labels[0], "Pull requests");
  assert.match(text(tree), /Loading…/);
  await w.ctx.tick();

  // No notes folder yet: the Inbox page's words, with its Set up button.
  w = world({ folder: false }); let { ctx, todo } = w;
  tree = await show(todo, ctx); tree = chooseInbox(ctx, todo, tree);
  assert.equal(byId(tree, "todo-tab-inbox").labels[0], "Inbox");
  assert.match(text(tree), /Choose where notes go/);
  assert.ok(byId(tree, "todo-setup"));
  // The notes folder is not where it was.
  w = { ...world({ cards: [] }) };
  w.state.files = {};
  tree = await show(w.todo, w.ctx); tree = chooseInbox(w.ctx, w.todo, tree);
  assert.match(text(tree), /The notes folder is not where it was/);

  // A list that could not be loaded: no number, and its sentence (Slack on).
  w = world({ cards: [], setup: { jira: false, slack: true } }); ({ ctx, todo } = w);
  feed("slack", { problem: "python3 is not installed. Meoworc needs it for Jira and Slack." });
  tree = await show(todo, ctx); tree = chooseInbox(ctx, todo, tree);
  assert.equal(byId(tree, "todo-tab-inbox").labels[0], "Inbox");
  assert.match(text(tree), /python3 is not installed/);
  assert.ok(byId(tree, "todo-see-inbox"), "See more is still there");

  // Pull requests not signed in to GitHub: no number, the same sentence the other cards give.
  w = world(); ({ ctx, todo } = w);
  const signedOut = "You are not signed in to GitHub. In a terminal, run: gh auth login";
  feed("waiting", { problem: signedOut });
  feed("pulls", { problem: signedOut });
  tree = await show(todo, ctx); tree = choosePulls(ctx, todo, tree);
  assert.equal(byId(tree, "todo-tab-pulls").labels[0], "Pull requests");
  assert.match(text(tree), /You are not signed in to GitHub\. In a terminal, run: gh auth login/);
  assert.ok(byId(tree, "todo-see-pulls"));
  // Loading the bigger query while only the count answered: the number shows, the list says it loads.
  w = world(); ({ ctx, todo } = w);
  feed("waiting", { lists: { waiting: 3 } });
  feed("pulls", { lists: null });
  tree = await show(todo, ctx); tree = choosePulls(ctx, todo, tree);
  assert.equal(byId(tree, "todo-tab-pulls").labels[0], "Pull requests (3)");
  assert.match(text(tree), /Loading…/);
});

test("Jira off hides the sprint card and shows this one; Jira on brings the sprint card back", async () => {
  // Not known yet: nothing changes.
  const w = world({ cards: [] });
  w.state.shared = {}; // no saved choice and nothing found yet: Jira is not known
  syncSprint();
  assert.deepEqual(w.state.runs, []);
  // Known off: the sprint card goes, this one takes its place.
  herdr.__set(w.state);
  w.state.shared = { "meoworc.setup": { jira: false } };
  syncSprint();
  assert.deepEqual(w.state.runs, [["layout.hide", { id: "card-sprint" }], ["layout.show", { id: "card-todo" }]]);
  assert.equal(w.state.shared["meoworc.sprint"], false);
  // Turned back on in Setup: the sprint card comes back and this one goes, without a restart.
  w.state.runs.length = 0;
  w.state.shared["meoworc.setup"] = { jira: true };
  syncSprint();
  assert.deepEqual(w.state.runs, [["layout.show", { id: "card-sprint" }], ["layout.hide", { id: "card-todo" }]]);
  assert.equal(w.state.shared["meoworc.sprint"], true);
  // And unchanged again: no command at all.
  w.state.runs.length = 0;
  syncSprint();
  assert.deepEqual(w.state.runs, []);

  // A 1.1.0 install whose Jira was already off: meoworc.sprint is false and the new card was never placed.
  w.state.shared = { "meoworc.setup": { jira: false }, "meoworc.sprint": false };
  w.state.runs.length = 0;
  syncSprint();
  assert.deepEqual(w.state.runs, [["layout.hide", { id: "card-sprint" }], ["layout.show", { id: "card-todo" }]], "the new card is shown once for an older install");
  assert.equal(w.state.shared["meoworc.board-cards"], true);
  w.state.runs.length = 0;
  syncSprint();
  assert.deepEqual(w.state.runs, [], "and not again");

  // With Jira on the sprint card draws its tickets as before.
  w.state.shared["meoworc.setup"] = { jira: true };
  w.state.shared["meoworc.sprint"] = true;
  w.state.runs.length = 0;
  w.state.sprintAnswer = { ok: true, site: "https://site.example", lists: [{ issues: [
    { key: "ABC-1", browse_url: "https://site.example/browse/ABC-1", summary: "Fix login", status: { name: "In progress", category: "In Progress" }, updated: "2026-12-30 10:00:00 UTC" },
    { key: "ABC-2", browse_url: "https://site.example/browse/ABC-2", summary: "Add tests", status: { name: "To Do", category: "To Do" }, updated: "2026-12-30 09:00:00 UTC" },
  ] }] };
  const ctx = context();
  const sprint = new SprintCard(ctx.cx);
  ctx.runTimers(500);
  await ctx.settle();
  const tree = sprint.render(ctx.cx);
  const all = text(tree);
  assert.ok(all.includes("Current sprint"), "the sprint card's title is back");
  assert.ok(all.includes("Fix login") && all.includes("Add tests"), "its tickets are drawn");
  assert.equal(byId(tree, "sprint-card") !== null, true);
});

test("the Board card only polls the notes folder while it is shown on the Board with Jira off", async () => {
  const w = world({ cards: [] });
  let ls = 0;
  const orig = w.state.exec;
  w.state.exec = async (...a) => { if (a[0] === "ls") ls++; return orig(...a); };
  const { ctx, todo } = w;
  const warm = async () => { for (let i = 0; i < 10; i++) await ctx.tick(1); };
  await show(todo, ctx);
  await warm();
  assert.ok(ls >= 1, "it loads while the Board shows and Jira is off");
  // Hidden page: its 10 s timer no longer lists the folder.
  w.state.page = "inbox";
  await ctx.tick();
  ls = 0;
  ctx.runTimers(10_000);
  await warm();
  assert.equal(ls, 0, "no ls while another page shows");
  // Jira turned on: the card is hidden; no polling either.
  w.state.page = "board";
  w.state.shared["meoworc.setup"] = { jira: true, slack: false };
  await ctx.tick();
  ls = 0;
  ctx.runTimers(10_000);
  await warm();
  assert.equal(ls, 0, "no ls while Jira is on");
  // Shown again with Jira off: it polls again.
  w.state.shared["meoworc.setup"] = { jira: false, slack: false };
  await ctx.tick();
  ls = 0;
  ctx.runTimers(10_000);
  await warm();
  assert.ok(ls >= 1, "it polls again once shown");
});

test("a tab takes the keyboard when clicked, so Enter and Space work after a click", async () => {
  const w = world({ cards: [] });
  const { ctx, todo } = w;
  const tree = await show(todo, ctx);
  press(ctx, todo, tree, "todo-tab-pulls");
  assert.equal(todo.focuses.pulls.focused, true, "the clicked tab is focused");
});
