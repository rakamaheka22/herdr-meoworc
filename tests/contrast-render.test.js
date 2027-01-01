// Draws every page and the shared cards with small stand-ins, in light and dark pages, with the original
// Main/Second colours and with own ones, and walks each drawn tree: every text needs 4.5:1 against its
// nearest background, every icon and every chart mark at least 3:1.
import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

const modsDir = fileURLToPath(new URL("../mods/meoworc/", import.meta.url));
const temp = mkdtempSync(join(tmpdir(), "bento contrast "));
mkdirSync(join(temp, "mods/meoworc"), { recursive: true });
for (const f of readdirSync(modsDir)) if (f.endsWith(".js") || f.endsWith(".json")) copyFileSync(join(modsDir, f), join(temp, "mods/meoworc", f));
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
      if (p === "accessibility_label") return (v) => { t.labels.push(v); return api; };
      if (p === "bg") return (v) => { t.attrs.bg = v; return api; };
      if (p === "text_color") return (v) => { t.attrs.text_color = v; return api; };
      if (p === "hover") return () => api;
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
export const notify = () => null;
export const props = () => ({ overlay: "o1" });
export const openOverlay = (spec) => { (s.overlays ??= []).push(spec); return null; };
export const closeOverlay = () => null;
export const settings = () => s.settings ?? {};
export const layoutOptions = () => s.layoutOptions ?? {};
export const window = () => s.window ?? { platform: "macos", visible: true };
export const layout = () => ({ id: "root", children: [{ id: "pages", active: s.page ?? "board" }] });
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
export const readTextFile = (p) => Promise.resolve(s.files && p in s.files ? s.files[p] : null);
export const writeTextFile = (p, t, e) => { (s.writes ??= []).push([p, t]); return Promise.resolve(); };
export const watchFolder = () => new Promise(() => {});
`);
globalThis.window = { paint_path: (_path, background) => ({ color: background?.color ?? null }) };

const kit = await import(pathToFileURL(join(temp, "node_modules/gpui-kit/index.js")));
globalThis.window = { paint_path: (_path, background) => { const el = kit.div(); el.attrs.bg = background?.color ?? null; return el; } };
const contrastMod = await import(pathToFileURL(join(temp, "mods/meoworc/palette.js")));
const { C, DARK_PAGE, ORIGINAL, contrast, setLook } = contrastMod;
const { setShared, shared, __set } = await import(pathToFileURL(join(temp, "node_modules/herdr/index.js")));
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
  colours: await import(pathToFileURL(join(temp, "mods/meoworc/colours.js"))),
  split: await import(pathToFileURL(join(temp, "mods/meoworc/split.js"))),
  ui: await import(pathToFileURL(join(temp, "mods/meoworc/ui.js"))),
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
  const settle = async () => { await tick(); for (let i = 0; i < 20 && pending.length; i++) { const now = pending.splice(0); await Promise.allSettled(now); await tick(1); } };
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

/** Walks a drawn tree and checks every text and every icon against its nearest painted background. */
function audit(tree, baseBg, label) {
  const bad = [];
  const walkNode = (n, inheritedText, inheritedBg) => {
    if (!n || typeof n !== "object") return;
    const ink = n.attrs?.text_color ?? inheritedText;
    const bg = n.attrs?.bg ?? inheritedBg;
    const words = (n.text ?? "").trim();
    if (words && ink && bg) {
      const c = contrast(ink, bg);
      if (c < 4.5) bad.push(`${label}: text "${words.slice(0, 36)}" ${ink} on ${bg} = ${c.toFixed(2)}`);
    }
    if (n.tag === "svg" && n.attrs?.text_color && bg) {
      const c = contrast(n.attrs.text_color, bg);
      if (c < 3) bad.push(`${label}: icon ${n.attrs.path ?? ""} ${n.attrs.text_color} on ${bg} = ${c.toFixed(2)}`);
    }
    for (const k of n.kids ?? []) walkNode(k, ink, bg);
  };
  walkNode(tree, null, baseBg);
  return bad;
}

function canvasFor(dark) { return dark ? DARK_PAGE.canvas : "#E8E9EB"; }

const COMBOS = [
  ["light original", false, null],
  ["light own", false, { main: "#2F4B7C", second: "#FFB020" }],
  ["dark original", true, null],
  ["dark own", true, { main: "#2F4B7C", second: "#FFB020" }],
];
function perCombo(draw, baseBg = null) {
  const problems = [];
  for (const [name, dark, colours] of COMBOS) {
    setLook({ dark, colours });
    const tree = draw();
    problems.push(...audit(tree, baseBg ?? canvasFor(dark), name));
  }
  setLook({ dark: false, colours: null });
  return problems;
}

const cardText = (kind, title) => `---\nkind: ${kind}\ntitle: "${title}"\nfrom: "coordinator"\ncreated: ${new Date(NOW - HOUR).toISOString()}\n---\nBody of ${title}\n`;
const noBad = (problems) => assert.deepEqual([...new Set(problems)], [], [...new Set(problems)].slice(0, 12).join("\n"));

test("TerminalHead text and arrow contrast on the dark terminal card", () => {
  const problems = [];
  for (const [name, dark, colours] of COMBOS) {
    setLook({ dark, colours });
    // No agent: the header says so.
    let w = world({ agents: [], panes: [], focused: null });
    problems.push(...audit(new mods.cards.TerminalHead().render(w.ctx.cx), C.chrome, `termhead empty ${name}`));
    // An agent running: its name, task, status and the open arrow.
    w = world({ setup: { jira: true, slack: true }, agents: [agent("t1")], panes: [pane("t1", "Fix login")], focused: { agent: "t1" } });
    problems.push(...audit(new mods.cards.TerminalHead().render(w.ctx.cx), C.chrome, `termhead agent ${name}`));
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
    problems.push(...audit(tree, canvasFor(dark), `kanban ${name}`));
    // Chart marks: the activity bars and dots inside the tree.
    const marks = [];
    walk(tree, (n) => { if (n.attrs?.bg && n.tag === "div" && (n.attrs?.h === 4 || n.attrs?.rounded_full !== undefined)) marks.push(n.attrs.bg); });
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
    page.feed.state = { lists: { usage }, asOf: { usage: NOW }, loading: false, problem: null };
    page.feed.lookState = { tried: NOW, on: true };
    page.feed.version++;
    const tree = page.render(w.ctx.cx);
    problems.push(...audit(tree, canvasFor(dark), `stats ${name}`));
    // Chart series marks on the Cost card's bars (inside their raised track) and the other charts.
    for (const id of ["costs", "tasks", "items", "limits", "workers-top", "repos-top", "skills-top"]) {
      const card = findById(tree, id);
      if (!card) continue;
      walk(card, (n) => {
        const bg = n.attrs?.bg, under = nearestBg(card, n);
        if (!bg || !under || bg === under || bg === C.soft) return; // tracks and empty marks are not series
        // Series marks: coloured bars and dots inside a card or a track.
        if (n.tag === "div") {
          const c = contrast(bg, under);
          if (c < 3) problems.push(`stats ${name}: series ${bg} on ${under} = ${c.toFixed(2)} (${n.elId ?? "bar"})`);
        }
      });
    }
    // Activity share bars on the Board.
    const act = new mods.cards.ActivityCard(w.ctx.cx);
    act.size = { width: 300, height: 200 };
    problems.push(...audit(act.render(), C.surface, `activity ${name}`));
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
    problems.push(...audit(tree, canvasFor(dark), `panel ${name}`));
  }
  setLook({ dark: false, colours: null });
  noBad(problems);
});

test("Setup steps and the Colours dialog contrast in light and dark, original and own colours", () => {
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
      problems.push(...audit(tree, C.card, `setup ${name} step ${step}`));
    }
    // Closing screen.
    setup.after = "start";
    problems.push(...audit(setup.render(w.ctx.cx), C.card, `setup ${name} closing`));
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
    problems.push(...audit(todo.render(w.ctx.cx), C.surface, `todo ${name}`));
    const agentsCard = new mods.cards.AgentsCard(w.ctx.cx);
    problems.push(...audit(agentsCard.render(w.ctx.cx), C.surface, `agents ${name}`));
    const sprint = new mods.lists.SprintCard(w.ctx.cx); await w.ctx.tick();
    problems.push(...audit(sprint.render(w.ctx.cx), C.surface, `sprint ${name}`));
    const mine = new mods.lists.MyPullsCard(w.ctx.cx); await w.ctx.tick();
    problems.push(...audit(mine.render(w.ctx.cx), C.surface, `pulls card ${name}`));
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
      problems.push(...audit(page.render(w.ctx.cx), canvasFor(dark), `${key} ${name}`));
    }
  }
  setLook({ dark: false, colours: null });
  noBad(problems);
});
