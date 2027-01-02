// Draws the setup's steps with small stand-ins for gpui-kit, gpui-base and herdr, and looks at what
// is on screen and what each control does: the switches of Jira and Slack, the parts they open,
// every button, field, link, note and error, and the closing screen.
import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

const modsDir = fileURLToPath(new URL("../mods/meoworc/", import.meta.url));
const temp = mkdtempSync(join(tmpdir(), "bento setup draw "));
mkdirSync(join(temp, "mods/meoworc"), { recursive: true });
for (const f of readdirSync(modsDir)) if (f.endsWith(".js") || f.endsWith(".py")) copyFileSync(join(modsDir, f), join(temp, "mods/meoworc", f));
// Herdr lets a mod write only under the app home, and its fs/promises has `exists`: give the copied mods a
// stand-in that refuses any other write or delete, as the real app does.
writeFileSync(join(temp, "mods/meoworc", "fs-standin.js"), `
import { mkdir as realMkdir, readFile as realReadFile, readdir as realReaddir, writeFile as realWriteFile, unlink as realUnlink } from "node:fs/promises";
const norm = (p) => String(p).replaceAll("\\\\", "/");
const root = () => norm(globalThis.__herdrAppHome ?? "/app");
const allowed = (p) => typeof p === "string" && (norm(p) === root() || norm(p).startsWith(root() + "/"));
const deny = (p) => { const e = new Error(Date.now ? p + " is outside every granted write root" : ""); e.code = "EACCES"; throw e; };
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
  const HANDLERS = { on_click: "click", on_mouse_down: "mouseDown", on_mouse_up: "mouseUp", on_mouse_down_out: "mouseDownOut", on_hover: "hover", on_key_down: "keyDown", on_key_up: "keyUp", on_modifiers_changed: "modifiersChanged", on_action: "action", on_pinch: "pinch", on_scroll_wheel: "scrollWheel", on_size_change: "sizeChange", on_window_mouse_move: "windowMouseMove" };
  const COLOURS = new Set(["bg", "text_color", "border_color"]);
  const LENGTHS = new Set(["size", "w", "h", "min_w", "min_h", "max_w", "max_h", "gap", "rounded", "p", "px", "py", "pt", "pb", "pl", "pr", "text_size"]);
  const isEl = (v) => v && typeof v === "object" && typeof v.tag === "string";
  const badChild = (v) => v === null || v === undefined || (typeof v !== "string" && typeof v !== "number" && typeof v !== "boolean" && !isEl(v));
  const HEX = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
  const isLength = (v) => (typeof v === "number" && Number.isFinite(v)) || (typeof v === "string" && (/^-?(\\d+(\\.\\d+)?|\\.\\d+)(px|rem|%)?$/.test(v) || v === "auto"));
  const addChild = (c) => {
    if (badChild(c)) throw new TypeError("child(value) expects an element, a string, or an entity from cx.new(Class, props)");
    if (typeof c === "string") node.text += c; else if (typeof c === "number") node.text += String(c);
    else if (typeof c === "object") node.kids.push(c);
  };
  const api = new Proxy(node, {
    get(t, p) {
      if (p in t) return t[p];
      if (p === "then" || p === "catch" || p === "finally") return undefined; // not a thenable when a test awaits a tree
      if (p === "child") return (c) => { addChild(c); return api; };
      if (p === "children") return (list) => { for (const c of list ?? []) addChild(c); return api; };
      if (p === "when") return (cond, fn) => {
        if (!cond) return api;
        if (typeof fn !== "function") throw new TypeError("not a function");
        return fn(api) ?? api;
      };
      if (p === "id") return (v) => { t.elId = v; return api; };
      if (p in HANDLERS) return (...args) => {
        const fn = p === "on_mouse_down" ? args[1] : args[0];
        if (typeof fn !== "function") throw new TypeError(p === "on_mouse_down" ? "on_mouse_down(button, handler) expects a function second" : p + "(handler) expects a function");
        t.handlers[HANDLERS[p]] = fn; return api;
      };
      if (p === "hover") return (fn) => { if (typeof fn !== "function") throw new TypeError("not a function"); t.attrs.hover = fn; return api; };
      if (p === "accessibility_label") return (v) => { t.labels.push(v); return api; };
      if (COLOURS.has(p)) return (v) => {
        if (typeof v !== "string") throw new TypeError("expected a string, got " + (v === null ? "nil" : typeof v));
        if (!HEX.test(v)) throw new TypeError("\`" + v + "\` is not a color value; pass a color from \`cx.theme().colors\` or a #rgb, #rrggbb, or #rrggbbaa literal");
        t.attrs[p] = v; return api;
      };
      if (LENGTHS.has(p)) return (v) => {
        if (!isLength(v)) throw new TypeError("\`" + p + "\` expects a length: a number of pixels, or a string like 50%, 12px, 1rem or auto; got " + JSON.stringify(v));
        t.attrs[p] = v; return api;
      };
      return (...args) => { t.attrs[p] = args[0]; return api; };
    },
  });
  return api;
}
export const div = () => __el("div");
export const svg = () => __el("svg");
export const image = () => __el("img");
`);
pkg("gpui-base", `
import { __el } from "gpui-kit";
export const h_flex = () => __el("h_flex");
export const v_flex = () => __el("v_flex");
export class InputState {
  constructor(opts = {}) { this._value = opts.value ?? ""; this.placeholder = opts.placeholder ?? ""; this.listeners = {}; this.masked = false; }
  static new(opts) { return new InputState(opts); }
  value() { return this._value; }
  set_value(v) { this._value = v; }
  set_masked(v) { this.masked = v; }
  on(event, cb) { (this.listeners[event] ??= []).push(cb); }
  focus() {}
}
export const Input = { new: (state) => { const el = __el("input"); el.inputState = state; return el; } };
export class TextareaState {
  constructor(opts = {}) { this._value = opts.value ?? ""; this.placeholder = opts.placeholder ?? ""; this.rows = opts.rows ?? 1; this.listeners = {}; }
  static new(opts) { return new TextareaState(opts); }
  value() { return this._value; }
  set_value(v) { this._value = v; }
  set_rows(r) { this.rows = r; }
  on(event, cb) { (this.listeners[event] ??= []).push(cb); }
  focus() {}
}
export const Textarea = { new: (state) => { const el = __el("textarea"); el.inputState = state; return el; } };
export const TextView = { markdown: () => __el("textview") };
`);
pkg("herdr", `
let s = {};
export const __set = (next) => { s = next; };
export const __get = () => s;
export const appHome = () => s.appHome ?? "/app";
export const home = () => s.home ?? "/home/mia";
export const checking = () => s.checking === true;
export const exec = (...args) => (s.exec ? s.exec(...args) : Promise.resolve({ code: 0, stdout: "", stderr: "" }));
export const shared = (k) => (s.shared && Object.prototype.hasOwnProperty.call(s.shared, k) ? s.shared[k] : null);
export const setShared = (k, v) => { (s.shared ??= {})[k] = v; return null; };
export const props = () => ({ overlay: "setup-overlay" });
export const openOverlay = (spec) => { (s.log ??= []).push(["openOverlay", spec]); return null; };
export const closeOverlay = (id) => { (s.log ??= []).push(["closeOverlay", id]); return null; };
export const knownAgents = () => (s.knownAgents instanceof Error ? Promise.reject(s.knownAgents) : Promise.resolve(s.knownAgents ?? []));
export const readTextFile = (p) => (s.readTextFile ? s.readTextFile(p) : Promise.resolve(null));
export const writeTextFile = (p, t, e) => (s.writeTextFile ? s.writeTextFile(p, t, e) : Promise.resolve());
export const run = (...a) => { (s.log ??= []).push(["run", ...a]); return null; };
export const notify = () => {};
export const settings = () => s.settings ?? {};
export const window = () => (s.window !== undefined ? s.window : { platform: "macos", visible: true });
export const layout = () => s.layout ?? null;
export const panes = () => [];
export const spaces = () => [];
export const pickFolder = () => Promise.resolve(null);
export const pickFiles = () => Promise.resolve(null);
export const playSound = () => null;
export const watchFolder = () => Promise.resolve();
export const agents = () => [];
`);

const setupMod = await import(pathToFileURL(join(temp, "mods/meoworc/setup.js")));
const { Setup } = setupMod;
const { C } = await import(pathToFileURL(join(temp, "mods/meoworc/palette.js")));
const { VERSION } = await import(pathToFileURL(join(temp, "mods/meoworc/version.js")));
const herdr = await import(pathToFileURL(join(temp, "node_modules/herdr/index.js")));

const TOKEN_URL = "https://id.atlassian.com/manage-profile/security/api-tokens";
const UV_URL = "https://docs.astral.sh/uv/getting-started/installation/";
const PY_URL = "https://www.python.org/downloads/";
const AGENTS = [
  { key: "claude", name: "Claude Code", run: ["claude"], installed: true },
  { key: "opencode", name: "OpenCode", run: ["opencode"], installed: true },
];

/** A fake drawing context: spawn runs its work at once, and open_url is recorded. */
function context() {
  const pending = [], urls = [];
  const cx = {
    spawn(fn) { const p = Promise.resolve().then(() => fn(cx)); pending.push(p); return p; },
    notify() {}, open_url(url) { urls.push(url); }, stop_propagation() {}, timer: { after() {}, every() {} },
  };
  async function settle() {
    for (let i = 0; i < 40; i++) {
      if (!pending.length) { await new Promise((done) => setImmediate(done)); if (!pending.length) return; }
      const now = pending.splice(0);
      await Promise.all(now);
    }
  }
  return { cx, urls, settle };
}

/** The stand-ins' Herdr, with the answers a setup asks for. */
function world({ shared = {}, agents = AGENTS, found = { jira: null, slack: null }, lookupOk = true, py = true, exec, readTextFile, writeTextFile } = {}) {
  const state = { appHome: "/app", home: "/home/mia", shared: { ...shared }, knownAgents: agents, log: [], writes: [], calls: [], readTextFile, writeTextFile };
  state.writeTextFile = async (p, t, e) => { state.writes.push([p, t]); return writeTextFile ? writeTextFile(p, t, e) : undefined; };
  state.exec = async (cmd, args, options) => {
    state.calls.push([cmd, args ?? []]);
    if (exec) { const r = await exec(cmd, args, options); if (r !== undefined) return r; }
    if (cmd === "python3" && args?.[0] === "--version") return { code: py ? 0 : 1, stdout: py ? "Python 3.12.2" : "", stderr: "" };
    if (cmd === "python3" && String(args?.[0]).endsWith("keys.py")) {
      if (args[1] === "status") {
        return lookupOk
          ? { code: 0, stdout: JSON.stringify({ ok: true, jira: found.jira ?? null, slack: found.slack ?? null, ...(found.rights ? { rights: found.rights } : {}), words: false, tools: { uvx: found.uvx !== false } }) }
          : { code: 1, stdout: "", stderr: "not found" };
      }
      if (args[1] === "draft") return { code: 0, stdout: JSON.stringify({ ok: true, path: "/app/data/meoworc/picked/draft.json" }) };
      return { code: 0, stdout: JSON.stringify({ ok: true }) };
    }
    if (cmd === "sh") return { code: 0, stdout: `${args?.[2] ?? "/home/mia"}/${args?.[3] ?? "Meoworc"}`, stderr: "" };
    return { code: 0, stdout: "", stderr: "" };
  };
  herdr.__set(state);
  globalThis.__herdrAppHome = state.appHome; // the fs stand-in allows writes only under it
  const ctx = context();
  const setup = new Setup(ctx.cx);
  return { state, ctx, setup, async ready() { await ctx.settle(); return setup; } };
}

const walk = (n, fn) => { if (!n || typeof n === "string") return; fn(n); for (const k of n.kids ?? []) walk(k, fn); };
function byId(tree, id) { let found = null; walk(tree, (n) => { if (n.elId === id) found = n; }); return found; }
function ids(tree) { const out = []; walk(tree, (n) => { if (n.elId) out.push(n.elId); }); return out; }
function text(tree) { let out = ""; walk(tree, (n) => { out += n.text; }); return out; }
function input(tree, placeholder) { let found = null; walk(tree, (n) => { if (n.inputState?.placeholder === placeholder) found = n; }); return found; }
async function press(ctx, tree, id) {
  const node = byId(tree, id);
  assert.ok(node, `#${id} is on screen`);
  assert.equal(typeof node.handlers.click, "function", `#${id} can be pressed`);
  node.handlers.click({}, ctx.cx);
  await ctx.settle();
}
const draw = (setup, ctx) => setup.render(ctx.cx);
/** Typing into a feedback box: sets its text and tells the state, as the text box does on a change. */
function type(w, ctx, service, text) {
  w.setup.feedback[service].set_value(text);
  for (const cb of w.setup.feedback[service].listeners.change ?? []) cb({}, ctx.cx);
}

test("the Jira and Slack steps draw their switches, and Yes shows the part for it while No brings back the off text", async () => {
  const w = world(); const ctx = w.ctx; await w.ready();
  w.setup.step = 2;
  let tree = draw(w.setup, ctx);
  assert.ok(byId(tree, "jira-no") && byId(tree, "jira-yes"), "the No and Yes of Jira are there");
  assert.ok("self_start" in byId(tree, "jira-switch").attrs, "the switch group is only as wide as its two choices");
  assert.deepEqual([byId(tree, "jira-no").labels, byId(tree, "jira-yes").labels], [["No"], ["Yes"]]);
  assert.match(text(tree), /Jira is off\./);
  assert.ok(!text(tree).includes("Site address") && !byId(tree, "jira-test"));
  assert.deepEqual([byId(tree, "jira-no").attrs.bg, byId(tree, "jira-yes").attrs.bg], [C.lime, C.card]);

  await press(ctx, tree, "jira-yes");
  tree = draw(w.setup, ctx);
  for (const part of ["Site address", "Email", "API token", "Where Atlassian makes API tokens", "Test"]) assert.ok(text(tree).includes(part), part);
  assert.ok(byId(tree, "jira-test") && byId(tree, "jira-token-link") && input(tree, "team.atlassian.net") && input(tree, "you@example.com") && input(tree, "API token"));
  assert.doesNotMatch(text(tree), /Jira is off\./);
  assert.deepEqual([byId(tree, "jira-no").attrs.bg, byId(tree, "jira-yes").attrs.bg], [C.card, C.lime]);

  await press(ctx, tree, "jira-no");
  tree = draw(w.setup, ctx);
  assert.match(text(tree), /Jira is off\./);
  assert.ok(!text(tree).includes("Site address") && !byId(tree, "jira-test"));
  assert.deepEqual([byId(tree, "jira-no").attrs.bg, byId(tree, "jira-yes").attrs.bg], [C.lime, C.card]);

  w.setup.step = 3;
  tree = draw(w.setup, ctx);
  assert.ok(byId(tree, "slack-no") && byId(tree, "slack-yes"), "the No and Yes of Slack are there");
  assert.ok("self_start" in byId(tree, "slack-switch").attrs, "Slack's switch group is only as wide as its two choices");
  assert.match(text(tree), /Slack is off\./);
  assert.ok(!text(tree).includes("User token") && !byId(tree, "slack-test"));
  await press(ctx, tree, "slack-yes");
  tree = draw(w.setup, ctx);
  assert.ok(text(tree).includes("User token") && text(tree).includes("Words to watch for (optional)"));
  assert.ok(byId(tree, "slack-test") && input(tree, "xoxp-…") && input(tree, "Words to watch for, separated by commas"));
  assert.doesNotMatch(text(tree), /Slack is off\./);
  await press(ctx, tree, "slack-no");
  tree = draw(w.setup, ctx);
  assert.match(text(tree), /Slack is off\./);
  assert.ok(!text(tree).includes("User token") && !byId(tree, "slack-test"));
});

test("the switches are there in every mode, and neither is chosen when the lookup failed", async () => {
  // External: a source found (OpenCode's Jira, slack-watch).
  let w = world({ found: { jira: "opencode", slack: "watch" } }); let ctx = w.ctx; await w.ready();
  w.setup.step = 2;
  let tree = draw(w.setup, ctx);
  assert.ok(byId(tree, "jira-no") && byId(tree, "jira-yes") && byId(tree, "jira-own"));
  assert.match(text(tree), /Connected through your OpenCode settings\./);
  assert.deepEqual([byId(tree, "jira-yes").attrs.bg, byId(tree, "jira-no").attrs.bg], [C.lime, C.card]);
  await press(ctx, tree, "jira-own"); // a key of its own instead
  tree = draw(w.setup, ctx);
  assert.ok(text(tree).includes("Site address") && byId(tree, "jira-no") && byId(tree, "jira-yes"));
  await press(ctx, tree, "jira-no");
  tree = draw(w.setup, ctx);
  assert.match(text(tree), /Jira is off\./);
  await press(ctx, tree, "jira-yes");
  tree = draw(w.setup, ctx);
  assert.match(text(tree), /Connected through your OpenCode settings\./);

  // Saved: the person's own key.
  w = world({ found: { jira: "own", slack: null } }); ctx = w.ctx; await w.ready();
  w.setup.step = 2;
  tree = draw(w.setup, ctx);
  for (const part of ["Saved.", "Replace", "Remove"]) assert.ok(text(tree).includes(part), part);
  assert.ok(byId(tree, "jira-no") && byId(tree, "jira-yes") && byId(tree, "jira-replace") && byId(tree, "jira-remove"));
  await press(ctx, tree, "jira-replace");
  tree = draw(w.setup, ctx);
  assert.ok(text(tree).includes("Site address") && byId(tree, "jira-no") && byId(tree, "jira-yes"));
  await press(ctx, tree, "jira-no");
  tree = draw(w.setup, ctx);
  assert.match(text(tree), /Jira is off\. Its saved key is kept, so Yes works again later\./);
  assert.ok(byId(tree, "jira-no") && byId(tree, "jira-yes"));
  await press(ctx, tree, "jira-yes");
  tree = draw(w.setup, ctx);
  assert.ok(text(tree).includes("Saved.") && byId(tree, "jira-no") && byId(tree, "jira-yes"));

  // The lookup failed: the switch is drawn, and neither No nor Yes is chosen until the person presses one.
  w = world({ lookupOk: false }); ctx = w.ctx; await w.ready();
  w.setup.step = 2;
  tree = draw(w.setup, ctx);
  assert.ok(byId(tree, "jira-no") && byId(tree, "jira-yes"), "the switch is drawn when the lookup failed");
  assert.match(text(tree), /Meoworc could not look for a Jira connection\. Choose No or Yes\./);
  assert.doesNotMatch(text(tree), /Jira is off\./);
  assert.ok(!text(tree).includes("Site address") && !byId(tree, "jira-test"));
  assert.deepEqual([byId(tree, "jira-no").attrs.bg, byId(tree, "jira-yes").attrs.bg], [C.card, C.card]);
  w.setup.step = 3;
  tree = draw(w.setup, ctx);
  assert.match(text(tree), /Meoworc could not look for a Slack connection\. Choose No or Yes\./);
  assert.doesNotMatch(text(tree), /Slack is off\./);
  assert.ok(!text(tree).includes("User token") && !byId(tree, "slack-test"));
  w.setup.step = 2;
  tree = draw(w.setup, ctx);
  await press(ctx, tree, "jira-yes");
  tree = draw(w.setup, ctx);
  assert.ok(text(tree).includes("Site address") && byId(tree, "jira-no") && byId(tree, "jira-yes"));
  assert.deepEqual([byId(tree, "jira-no").attrs.bg, byId(tree, "jira-yes").attrs.bg], [C.card, C.lime]);
});

test("every step and the closing screen: buttons, fields, links, notes and errors are drawn and can be used", async () => {
  const urls = [];
  const w = world({
    exec: async (cmd, args) => {
      if (cmd !== "python3") return undefined;
      if (args?.[0] === "--version") return undefined; // the default answers
      if (String(args?.[0]).endsWith("keys.py")) return undefined; // the world's default answers
      if (String(args?.[0]).endsWith("jira.py")) return w.state.jiraTest ?? { code: 0, stdout: JSON.stringify({ ok: true, who: "Mia" }) };
      if (String(args?.[0]).endsWith("slack.py")) return { code: 0, stdout: JSON.stringify({ ok: false, problem: "refused" }) };
      return undefined;
    },
    writeTextFile: async (path) => { if (w.rejectWrites) throw new Error("disk full"); return undefined; },
    readTextFile: async (path) => (path.endsWith("/.modern-bento") ? "x" : null),
  });
  const ctx = w.ctx; const setup = w.setup; await w.ready();
  urls.push(...ctx.urls);

  // Folder: the choices, the folder name field and the buttons.
  let tree = draw(setup, ctx);
  for (const part of ["Set up Meoworc", "1 of 4 · Folder", "Where should the notes go?", "Choose another folder…", "Folder name", "New folder: ~/Meoworc"]) assert.ok(text(tree).includes(part), part);
  assert.ok(byId(tree, "folder-home") && byId(tree, "folder-other") && byId(tree, "setup-cancel") && byId(tree, "setup-next") && input(tree, "Folder name"));
  assert.equal(byId(tree, "setup-back"), null, "no Back on the first step");
  await press(ctx, tree, "setup-next");

  // Agents: both roles, every installed agent, and Next/Back.
  tree = draw(setup, ctx);
  for (const part of ["2 of 4 · Agents", "C.A.T, your coordinator", "Workers"]) assert.ok(text(tree).includes(part), part);
  for (const id of ["lead-claude", "lead-opencode", "worker-claude", "worker-opencode", "setup-back", "setup-next"]) assert.ok(byId(tree, id), id);
  assert.ok(byId(tree, "lead-claude").labels.includes("Claude Code, chosen"));
  await press(ctx, tree, "lead-opencode");
  tree = draw(setup, ctx);
  assert.match(text(tree), /These limits are only instructions in OpenCode\./);
  await press(ctx, tree, "lead-claude");
  await press(ctx, tree, "setup-next");

  // Jira: the switch, fields, the token link, Test and its answers.
  tree = draw(setup, ctx);
  assert.ok(byId(tree, "jira-no") && byId(tree, "jira-yes"));
  await press(ctx, tree, "jira-yes");
  tree = draw(setup, ctx);
  ctx.urls.length = 0;
  await press(ctx, tree, "jira-token-link");
  assert.deepEqual(ctx.urls, [TOKEN_URL]); // the link opens the page
  tree = draw(setup, ctx);
  await press(ctx, tree, "jira-test");
  tree = draw(setup, ctx);
  assert.equal(byId(tree, "jira-tested")?.text, "Jira needs the site address, the email and the API token.");
  setup.jiraUrl.set_value("team.atlassian.net"); setup.jiraUser.set_value("mia@site.example"); setup.jiraToken.set_value("not-a-real-token");
  tree = draw(setup, ctx);
  await press(ctx, tree, "jira-test");
  tree = draw(setup, ctx);
  assert.equal(byId(tree, "jira-tested")?.text, "Connected as Mia.");
  // Switching No clears the fields and the old answer; Yes starts afresh.
  await press(ctx, tree, "jira-no");
  tree = draw(setup, ctx);
  assert.ok(!/Connected as Mia\./.test(text(tree)) && setup.jiraUrl.value() === "");
  await press(ctx, tree, "jira-yes");
  tree = draw(setup, ctx);
  assert.equal(byId(tree, "jira-tested"), null);
  // A Test that gets no answer never shows a raw error.
  w.state.jiraTest = { code: 1, stdout: "not json" };
  setup.jiraUrl.set_value("team.atlassian.net"); setup.jiraUser.set_value("mia@site.example"); setup.jiraToken.set_value("not-a-real-token");
  tree = draw(setup, ctx);
  await press(ctx, tree, "jira-test");
  tree = draw(setup, ctx);
  assert.equal(byId(tree, "jira-tested")?.text, "Jira could not be checked. Try again.");
  w.state.jiraTest = { code: 0, stdout: JSON.stringify({ ok: true, who: "Mia" }) };
  await press(ctx, tree, "jira-no"); // Jira off again for the Finish below
  tree = draw(setup, ctx);
  await press(ctx, tree, "setup-next");

  // Slack: the switch, fields, notes, Test and its answer.
  tree = draw(setup, ctx);
  assert.ok(byId(tree, "slack-no") && byId(tree, "slack-yes"));
  await press(ctx, tree, "slack-yes");
  tree = draw(setup, ctx);
  for (const part of ["User token", "Words to watch for (optional)", "It needs search:read, the history and read permissions", "If this is a work Slack, check that its rules allow this."]) assert.ok(text(tree).includes(part), part);
  await press(ctx, tree, "slack-test");
  tree = draw(setup, ctx);
  assert.equal(byId(tree, "slack-tested")?.text, "Slack needs its user token.");
  setup.slackToken.set_value("not-a-real-token");
  tree = draw(setup, ctx);
  await press(ctx, tree, "slack-test");
  tree = draw(setup, ctx);
  assert.ok(byId(tree, "slack-tested") && /Slack/.test(byId(tree, "slack-tested").text) && !/not-a-real-token/.test(text(tree)));

  // Finish with Jira on and its fields empty says what is missing, on the Jira step.
  setup.step = 2;
  tree = draw(setup, ctx);
  await press(ctx, tree, "jira-yes");
  setup.step = 3;
  tree = draw(setup, ctx);
  assert.match(text(byId(tree, "setup-next")), /Finish/);
  await press(ctx, tree, "setup-next");
  tree = draw(setup, ctx);
  assert.match(text(tree), /3 of 4 · Jira/);
  assert.equal(byId(tree, "setup-error")?.text, "Jira needs the site address, the email and the API token.");
  await press(ctx, tree, "jira-no");
  tree = draw(setup, ctx);
  assert.equal(byId(tree, "setup-error"), null, "pressing the switch clears the error");
  await press(ctx, tree, "setup-next"); // to Slack
  tree = draw(setup, ctx);
  await press(ctx, tree, "slack-no");
  tree = draw(setup, ctx);
  await press(ctx, tree, "setup-next"); // Finish

  // The closing screen after the first setup: the box, the examples, Later and Send.
  tree = draw(setup, ctx);
  for (const part of ["You are set up. Meet C.A.T, your coordinator.", "Tell C.A.T a goal", "Press Start", "Answer in the Inbox", "What should C.A.T do first?"]) assert.ok(text(tree).includes(part), part);
  for (const id of ["start-steps", "start-example-0", "start-example-1", "start-example-2", "start-later", "start-send"]) assert.ok(byId(tree, id), id);
  assert.equal(byId(tree, "start-open"), null);
  assert.equal(byId(tree, "start-install"), null);
  assert.ok(input(tree, "What should C.A.T do first?"));
  await press(ctx, tree, "start-example-0");
  assert.equal(setup.firstBox.value, "Get to know my project in ~/code/shop: how to run and test it");
  // A message that cannot be saved stays in the box, with one sentence.
  w.rejectWrites = true;
  tree = draw(setup, ctx);
  await press(ctx, tree, "start-send");
  tree = draw(setup, ctx);
  assert.ok(byId(tree, "start-error"), "the failure is said");
  assert.equal(setup.firstBox.value, "Get to know my project in ~/code/shop: how to run and test it");
  w.rejectWrites = false;
  tree = draw(setup, ctx);
  await press(ctx, tree, "start-send");
  assert.ok(w.state.log.some(([kind]) => kind === "closeOverlay"), "Send and open C.A.T closes the dialog");
});

test("a saved key whose rights are not confirmed is not shown as Saved.", async () => {
  let w = world({ found: { jira: "own", slack: null, rights: { jira: false, slack: null } } });
  let ctx = w.ctx; await w.ready();
  w.setup.step = 2;
  let tree = draw(w.setup, ctx);
  assert.doesNotMatch(text(tree), /Saved\./, "unconfirmed rights are not called Saved.");
  assert.match(text(tree), /the key file is there, but Meoworc could not confirm that only you can read it/i);
  assert.ok(byId(tree, "jira-replace") && byId(tree, "jira-remove"), "Replace and Remove stay");
  // Confirmed rights (and a status that does not say) still show Saved.
  w = world({ found: { jira: "own", slack: null, rights: { jira: true, slack: null } } });
  ctx = w.ctx; await w.ready();
  w.setup.step = 2;
  tree = draw(w.setup, ctx);
  assert.ok(text(tree).includes("Saved.") && !/could not confirm/.test(text(tree)));
  w = world({ found: { jira: "own", slack: null } });
  ctx = w.ctx; await w.ready();
  w.setup.step = 2;
  assert.ok(text(draw(w.setup, ctx)).includes("Saved."), "an older status answer without rights is not treated as a failure");
});

test("a lookup that failed says so, and no agent, or a missing tool, is told where it shows", async () => {
  // No python3: the note and its link are on both steps, whether the service is off or on.
  let w = world({ py: false, lookupOk: false }); let ctx = w.ctx; await w.ready();
  w.setup.step = 2;
  let tree = draw(w.setup, ctx);
  assert.match(text(tree), /python3 is not installed\. Meoworc needs it for Jira and Slack\./);
  assert.ok(byId(tree, "jira-py-link"));
  ctx.urls.length = 0; await press(ctx, tree, "jira-py-link");
  assert.deepEqual(ctx.urls, [PY_URL]);
  w.setup.step = 3;
  tree = draw(w.setup, ctx);
  assert.match(text(tree), /python3 is not installed\./);
  assert.ok(byId(tree, "slack-py-link") && byId(tree, "slack-no") && byId(tree, "slack-yes"));

  // uvx missing: the note and its link are on the Jira step, even while it is off.
  w = world({ found: { jira: null, slack: null, uvx: false } }); ctx = w.ctx; await w.ready();
  w.setup.step = 2;
  tree = draw(w.setup, ctx);
  assert.match(text(tree), /uvx is not installed\. Jira needs it to start its helper\./);
  assert.ok(byId(tree, "jira-uvx-link") && byId(tree, "jira-no") && byId(tree, "jira-yes"));
  ctx.urls.length = 0; await press(ctx, tree, "jira-uvx-link");
  assert.deepEqual(ctx.urls, [UV_URL]);

  // The agents could not be read, or none is installed: what the step says.
  w = world({ agents: new Error("nope") }); ctx = w.ctx; await w.ready();
  w.setup.step = 1;
  tree = draw(w.setup, ctx);
  assert.match(text(tree), /The agents on this computer could not be read\. You can go on and finish the other steps\./);
  w = world({ agents: [{ key: "claude", name: "Claude Code", run: ["claude"], installed: false }] }); ctx = w.ctx; await w.ready();
  w.setup.step = 1;
  tree = draw(w.setup, ctx);
  assert.match(text(tree), /No agent is installed\. Install one first, such as Claude Code or OpenCode\./);
  // With no agent, Finish leads to the install note, and no Send that could not work.
  w.setup.step = 3;
  tree = draw(w.setup, ctx);
  await press(ctx, tree, "setup-next");
  tree = draw(w.setup, ctx);
  assert.ok(byId(tree, "start-install"));
  assert.match(text(tree), /Install an agent first, such as Claude Code, then open C\.A\.T from the top bar\./);
  assert.ok(byId(tree, "start-later") && !byId(tree, "start-send") && !byId(tree, "start-example-0"));
  await press(ctx, tree, "start-later");
  assert.ok(w.state.log.some(([kind]) => kind === "closeOverlay"));

  // A folder that is already set up is shown, not chosen again.
  w = world({ shared: { "meoworc.harness": { folder: "/vault/AI Harness" } }, readTextFile: async (p) => (p === "/vault/AI Harness/.modern-bento" ? "x" : null) });
  ctx = w.ctx; await w.ready();
  tree = draw(w.setup, ctx);
  assert.match(text(tree), /These notes are kept in/);
  assert.ok(byId(tree, "setup-next") && !byId(tree, "folder-home"));
});

test("the feedback form is under the off text only while No is chosen, and opens a new GitHub issue", async () => {
  const w = world(); const ctx = w.ctx; await w.ready();
  w.setup.step = 2;
  let tree = draw(w.setup, ctx);
  assert.ok(byId(tree, "jira-feedback") && byId(tree, "jira-feedback-open"));
  for (const part of [
    "Jira is off.",
    "Do you use something else for your tickets?",
    "This opens a public issue on GitHub in your browser. Nothing is sent until you submit it there. Do not write keys or private details.",
    `It adds Meoworc ${VERSION} on macos.`,
    "Open on GitHub",
  ]) assert.ok(text(tree).includes(part), part);
  assert.ok(input(tree, "Such as Linear, Trello or GitHub Issues"));

  // The same for Slack, with its own question and placeholder.
  w.setup.step = 3;
  tree = draw(w.setup, ctx);
  assert.ok(byId(tree, "slack-feedback") && byId(tree, "slack-feedback-open"));
  for (const part of ["Slack is off.", "Do you use something else to talk with your team?", "Open on GitHub"]) assert.ok(text(tree).includes(part), part);
  assert.ok(input(tree, "Such as Teams, Discord or Google Chat"));

  // With Yes chosen the form is not there, and No brings it back.
  w.setup.step = 2;
  tree = draw(w.setup, ctx);
  await press(ctx, tree, "jira-yes");
  tree = draw(w.setup, ctx);
  assert.equal(byId(tree, "jira-feedback"), null);
  assert.equal(byId(tree, "jira-feedback-open"), null);
  assert.ok(!text(tree).includes("Do you use something else for your tickets?"));
  await press(ctx, tree, "jira-no");
  tree = draw(w.setup, ctx);
  assert.ok(byId(tree, "jira-feedback") && byId(tree, "jira-feedback-open"));

  // Nothing written: an empty box opens nothing and says so.
  ctx.urls.length = 0;
  await press(ctx, tree, "jira-feedback-open");
  tree = draw(w.setup, ctx);
  assert.equal(byId(tree, "jira-feedback-problem")?.text, "Write what you use first.");
  assert.deepEqual(ctx.urls, []);
  assert.equal(w.setup.feedback.jira.value(), "");

  // What is written goes in full, then the version and the system: nothing else, and nothing saved.
  const words = 'Linear & Trello #1 100% "quoted" &body=evil é 語\nsecond line';
  type(w, ctx, "jira", words);
  tree = draw(w.setup, ctx);
  assert.equal(byId(tree, "jira-feedback-problem"), null, "typing again clears the sentence");
  await press(ctx, tree, "jira-feedback-open");
  tree = draw(w.setup, ctx);
  assert.equal(ctx.urls.length, 1);
  const url = new URL(ctx.urls[0]);
  assert.equal(`${url.origin}${url.pathname}`, "https://github.com/rakamaheka22/herdr-meoworc/issues/new");
  assert.deepEqual([...url.searchParams.keys()], ["title", "body"]);
  assert.equal(url.searchParams.get("title"), "Feedback: another service than Jira");
  assert.equal(url.searchParams.get("body"), `${words}\n\nMeoworc ${VERSION} on macos`);
  assert.ok(ctx.urls[0].includes("%26") && ctx.urls[0].includes("%23") && ctx.urls[0].includes("%E8%AA%9E"));
  assert.equal(ctx.urls[0].split("&").length, 2, "the text cannot add or change a parameter");
  for (const extra of ["/home/mia", "Claude", "OpenCode", "mia@example.com"]) assert.ok(!ctx.urls[0].includes(extra), extra);
  assert.equal(w.setup.feedback.jira.value(), words, "the text stays after opening");
  assert.ok(!JSON.stringify(w.state.shared).includes("Linear"));
  assert.ok(!JSON.stringify(w.state.writes).includes("Linear"));
  assert.ok(!JSON.stringify(w.state.log).includes("Linear"));

  // The box takes at most 1000 characters while typing.
  type(w, ctx, "jira", "x".repeat(1200));
  assert.equal(w.setup.feedback.jira.value().length, 1000);
  // A text whose address would be longer than 6000 is refused, not cut.
  const wide = "語".repeat(700);
  type(w, ctx, "jira", wide);
  tree = draw(w.setup, ctx);
  ctx.urls.length = 0;
  await press(ctx, tree, "jira-feedback-open");
  tree = draw(w.setup, ctx);
  assert.match(byId(tree, "jira-feedback-problem")?.text ?? "", /too long/);
  assert.deepEqual(ctx.urls, []);
  assert.equal(w.setup.feedback.jira.value(), wide, "the text is not cut");
  // A browser that cannot be opened is one sentence; the text stays.
  type(w, ctx, "jira", "Linear");
  tree = draw(w.setup, ctx);
  const open = ctx.cx.open_url;
  ctx.cx.open_url = () => { throw new Error("no browser"); };
  await press(ctx, tree, "jira-feedback-open");
  tree = draw(w.setup, ctx);
  assert.match(byId(tree, "jira-feedback-problem")?.text ?? "", /could not be opened/);
  assert.equal(w.setup.feedback.jira.value(), "Linear");
  ctx.cx.open_url = open;

  // It stays while Back and Next are pressed, and is gone when the dialog closes.
  await press(ctx, tree, "jira-feedback-open");
  tree = draw(w.setup, ctx);
  await press(ctx, tree, "setup-back");
  tree = draw(w.setup, ctx);
  await press(ctx, tree, "setup-next");
  tree = draw(w.setup, ctx);
  assert.equal(w.setup.feedback.jira.value(), "Linear");
  assert.ok(input(tree, "Such as Linear, Trello or GitHub Issues"));
  await press(ctx, tree, "setup-cancel");
  assert.equal(w.setup.feedback.jira.value(), "");
  assert.equal(w.setup.feedbackProblem.jira, "");
});

test("Slack's feedback opens a new issue with Slack in the title", async () => {
  const w = world(); const ctx = w.ctx; await w.ready();
  w.setup.step = 3;
  let tree = draw(w.setup, ctx);
  type(w, ctx, "slack", "Teams & Discord");
  await press(ctx, tree, "slack-feedback-open");
  assert.equal(ctx.urls.length, 1);
  const url = new URL(ctx.urls[0]);
  assert.equal(url.searchParams.get("title"), "Feedback: another service than Slack");
  assert.equal(url.searchParams.get("body"), `Teams & Discord\n\nMeoworc ${VERSION} on macos`);
});

test("when the lookup failed, Finish stays allowed and saves nothing for Jira or Slack", async () => {
  const w = world({ lookupOk: false, readTextFile: async (path) => (path.endsWith("/.modern-bento") ? "x" : null) });
  const ctx = w.ctx; await w.ready();
  w.setup.step = 2;
  let tree = draw(w.setup, ctx);
  assert.match(text(tree), /Meoworc could not look for a Jira connection\. Choose No or Yes\./);
  assert.doesNotMatch(text(tree), /Jira is off\./);
  assert.equal(byId(tree, "jira-feedback"), null, "the feedback form shows only with a real No, not when not known");
  w.setup.step = 3;
  tree = draw(w.setup, ctx);
  assert.match(text(tree), /Meoworc could not look for a Slack connection\. Choose No or Yes\./);
  assert.doesNotMatch(text(tree), /Slack is off\./);
  assert.ok(!text(tree).includes("User token"));
  assert.equal(byId(tree, "slack-feedback"), null, "no feedback form for Slack when it is not known");
  await press(ctx, tree, "setup-next"); // Finish
  assert.ok(w.state.shared["meoworc.setup"], "Finish saved the rest of the choices");
  assert.deepEqual(Object.keys(w.state.shared["meoworc.setup"]).filter((k) => k === "jira" || k === "slack"), []);
  const keysCalls = w.state.calls.filter(([cmd, args]) => cmd === "python3" && String(args[0]).endsWith("keys.py") && args[1] !== "status");
  assert.deepEqual(keysCalls, [], "nothing was written, kept or dropped for either service");
});

test("a Test still running when No is pressed does not write its answer, also not after No and then Yes", async () => {
  let release;
  const waiting = new Promise((done) => { release = done; });
  const tested = [];
  const w = world({ exec: async (cmd, args) => {
    if (cmd === "python3" && String(args?.[0]).endsWith("jira.py")) { tested.push(args[1]); return waiting; }
    return undefined;
  } });
  const ctx = w.ctx; await w.ready();
  w.setup.step = 2;
  let tree = draw(w.setup, ctx);
  await press(ctx, tree, "jira-yes");
  w.setup.jiraUrl.set_value("team.atlassian.net"); w.setup.jiraUser.set_value("mia@site.example"); w.setup.jiraToken.set_value("not-a-real-token");
  tree = draw(w.setup, ctx);
  byId(tree, "jira-test").handlers.click({}, ctx.cx); // Test starts; its answer waits
  for (let i = 0; i < 20 && !tested.length; i++) await new Promise((done) => setImmediate(done));
  assert.deepEqual(tested, ["test"], "the Test is running");
  byId(tree, "jira-no").handlers.click({}, ctx.cx); // the person presses No while it runs
  release({ code: 0, stdout: JSON.stringify({ ok: true, who: "Mia" }) });
  await ctx.settle();
  tree = draw(w.setup, ctx);
  assert.equal(byId(tree, "jira-tested"), null, "the late answer is not shown");
  assert.ok(!text(tree).includes("Connected as Mia"));
  assert.equal(w.setup.tested.jira, null);
  await press(ctx, tree, "jira-yes");
  tree = draw(w.setup, ctx);
  assert.equal(byId(tree, "jira-tested"), null, "and Yes after No does not bring it back");
});

test("No removes a Test's draft file; none is left after No, after No and Yes, and after Finish; a saved key is not touched", async () => {
  assert.ok(existsSync);
  const dir = mkdtempSync(join(tmpdir(), "bento setup drafts "));
  const draftReal = join(dir, "jira.draft.json"), saved = join(dir, "jira.json"), slackDraft = join(dir, "slack.draft.json");
  writeFileSync(saved, '{"token":"saved-key-stays"}');
  writeFileSync(draftReal, "");
  const drops = [];
  let removeCalls = 0;
  const keys = (args) => {
    const service = args[2], draft = service === "slack" ? slackDraft : draftReal, target = service === "slack" ? join(dir, "slack.json") : saved;
    if (args[1] === "draft") { writeFileSync(draft, ""); return { code: 0, stdout: JSON.stringify({ ok: true, path: draft }) }; }
    if (args[1] === "drop") {
      drops.push(args.slice(1));
      if (!service || service === "jira") rmSync(draftReal, { force: true });
      if (!service || service === "slack") rmSync(slackDraft, { force: true });
      return { code: 0, stdout: JSON.stringify({ ok: true }) };
    }
    if (args[1] === "keep") { writeFileSync(target, readFileSync(draft, "utf8")); rmSync(draft, { force: true }); return { code: 0, stdout: JSON.stringify({ ok: true, path: target }) }; }
    if (args[1] === "remove") { removeCalls++; rmSync(target, { force: true }); return { code: 0, stdout: JSON.stringify({ ok: true }) }; }
    return undefined;
  };
  const w = world({
    found: { jira: "own", slack: null },
    exec: async (cmd, args) => {
      if (cmd === "python3" && String(args?.[0]).endsWith("keys.py")) return keys(args);
      if (cmd === "python3" && String(args?.[0]).endsWith("jira.py")) return { code: 0, stdout: JSON.stringify({ ok: true, who: "Mia" }) };
      return undefined;
    },
  });
  const ctx = w.ctx; await w.ready();
  w.setup.step = 2;
  // Saved key exists: Replace shows the fields; a Test makes a draft.
  let tree = draw(w.setup, ctx);
  await press(ctx, tree, "jira-replace");
  w.setup.jiraUrl.set_value("team.atlassian.net"); w.setup.jiraUser.set_value("mia@site.example"); w.setup.jiraToken.set_value("not-a-real-token");
  tree = draw(w.setup, ctx);
  await press(ctx, tree, "jira-test");
  assert.equal(byId(draw(w.setup, ctx), "jira-tested")?.text, "Connected as Mia.");
  assert.ok(existsSync(draftReal), "the Test wrote its draft");
  // No: the Test's draft goes through keys.py (one service only); the saved key stays; Remove is never called.
  writeFileSync(slackDraft, ""); // the other service's draft, as if its Test were running
  await press(ctx, draw(w.setup, ctx), "jira-no");
  assert.ok(!existsSync(draftReal), "No removed the draft");
  assert.deepEqual(drops.filter((d) => d[1] === "jira").at(-1), ["drop", "jira"], "one service's draft is dropped through keys.py");
  assert.ok(existsSync(slackDraft), "the other service's draft is untouched");
  assert.equal(readFileSync(saved, "utf8"), '{"token":"saved-key-stays"}');
  await press(ctx, draw(w.setup, ctx), "jira-yes");
  assert.ok(!existsSync(draftReal), "Yes after No does not bring a draft back");
  assert.equal(removeCalls, 0);
  // A Test that ends only after No leaves no draft and no answer either.
  tree = draw(w.setup, ctx); // now the saved part again
  await press(ctx, tree, "jira-replace");
  w.setup.jiraUrl.set_value("team.atlassian.net"); w.setup.jiraUser.set_value("mia@site.example"); w.setup.jiraToken.set_value("not-a-real-token");
  let releaseTest; const holdTest = new Promise((done) => { releaseTest = done; });
  w.state.exec = async (cmd, args) => {
    const first = await (async () => keys(args))();
    if (cmd === "python3" && String(args?.[0]).endsWith("keys.py")) return first;
    if (cmd === "python3" && String(args?.[0]).endsWith("jira.py")) return holdTest;
    return { code: 0, stdout: "", stderr: "" };
  };
  tree = draw(w.setup, ctx);
  byId(tree, "jira-test").handlers.click({}, ctx.cx);
  for (let i = 0; i < 20 && !existsSync(draftReal); i++) await new Promise((done) => setImmediate(done));
  assert.ok(existsSync(draftReal));
  byId(tree, "jira-no").handlers.click({}, ctx.cx); // No while the Test still runs
  releaseTest({ code: 0, stdout: JSON.stringify({ ok: true, who: "Mia" }) });
  await ctx.settle();
  assert.ok(!existsSync(draftReal), "no draft after a Test that ends after No");
  assert.equal(byId(draw(w.setup, ctx), "jira-tested"), null);
  assert.equal(readFileSync(saved, "utf8"), '{"token":"saved-key-stays"}');
  // Finish with Yes chosen but no fields typed leaves no draft either, and never touches the saved key.
  w.state.exec = async (cmd, args) => {
    if (cmd === "python3" && String(args?.[0]).endsWith("keys.py")) return keys(args) ?? { code: 0, stdout: JSON.stringify({ ok: true }) };
    if (cmd === "python3" && String(args?.[0]).endsWith("jira.py")) return { code: 0, stdout: JSON.stringify({ ok: true, who: "Mia" }) };
    if (cmd === "python3" && args?.[0] === "--version") return { code: 0, stdout: "Python 3.12" };
    return { code: 0, stdout: "", stderr: "" };
  };
  // Wait for the new exec to answer nothing stale, then run a Test, clear the fields, and Finish with Slack on and typed.
  w.setup.step = 2;
  tree = draw(w.setup, ctx);
  if (!byId(tree, "jira-test")) {
    if (!byId(tree, "jira-replace")) { await press(ctx, tree, "jira-yes"); tree = draw(w.setup, ctx); } // No left the switch off
    await press(ctx, tree, "jira-replace");
    tree = draw(w.setup, ctx);
  }
  w.setup.jiraUrl.set_value("team.atlassian.net"); w.setup.jiraUser.set_value("mia@site.example"); w.setup.jiraToken.set_value("not-a-real-token");
  tree = draw(w.setup, ctx);
  await press(ctx, tree, "jira-test");
  assert.ok(existsSync(draftReal), "the Test wrote its draft again");
  w.setup.jiraUrl.set_value(""); w.setup.jiraUser.set_value(""); w.setup.jiraToken.set_value("");
  w.setup.step = 3;
  tree = draw(w.setup, ctx);
  await press(ctx, tree, "slack-yes");
  w.setup.slackToken.set_value("not-a-real-token");
  tree = draw(w.setup, ctx);
  await press(ctx, tree, "setup-next"); // Finish: Jira on with no fields typed, Slack on with a token
  assert.ok(!existsSync(draftReal), "Finish leaves no draft behind");
  assert.equal(readFileSync(saved, "utf8"), '{"token":"saved-key-stays"}');
  assert.equal(removeCalls, 0, "a saved key is never touched");
});

test("No says when a draft could not be removed, with one sentence and no path or key", async () => {
  const dir = mkdtempSync(join(tmpdir(), "bento setup stuck "));
  const draftReal = join(dir, "jira.draft.json");
  const keys = (args) => {
    if (args[1] === "draft") { writeFileSync(draftReal, ""); return { code: 0, stdout: JSON.stringify({ ok: true, path: draftReal }) }; }
    if (args[1] === "drop") return { code: 0, stdout: JSON.stringify({ ok: false, problem: "private" }) }; // as keys.py answers when it cannot remove
    return undefined;
  };
  const w = world({
    exec: async (cmd, args) => {
      if (cmd === "python3" && String(args?.[0]).endsWith("keys.py")) return keys(args);
      if (cmd === "python3" && String(args?.[0]).endsWith("jira.py")) return { code: 0, stdout: JSON.stringify({ ok: true, who: "Mia" }) };
      return undefined;
    },
  });
  const ctx = w.ctx; await w.ready();
  w.setup.step = 2;
  let tree = draw(w.setup, ctx);
  await press(ctx, tree, "jira-yes");
  w.setup.jiraUrl.set_value("team.atlassian.net"); w.setup.jiraUser.set_value("mia@site.example"); w.setup.jiraToken.set_value("not-a-real-token");
  await press(ctx, draw(w.setup, ctx), "jira-test");
  assert.ok(existsSync(draftReal));
  await press(ctx, draw(w.setup, ctx), "jira-no");
  tree = draw(w.setup, ctx);
  const said = byId(tree, "jira-draft-problem");
  assert.ok(said, "the step says the draft could not be removed");
  assert.equal(text(said), "The Test's private draft could not be removed.");
  const all = text(tree);
  assert.ok(!all.includes(dir) && !all.includes("meoworc") && !all.includes("not-a-real-token"), "no path and no key in the sentence");
  assert.ok(existsSync(draftReal), "and the file is not hidden: it is still there");
});

test("a Test can be tried again after No: it waits for the cancelled one, shows Testing…, and the old answer is ignored", async () => {
  let releaseOld; const oldTest = new Promise((done) => { releaseOld = done; });
  let tests = 0;
  const w = world({
    exec: async (cmd, args) => {
      if (cmd === "python3" && String(args?.[0]).endsWith("keys.py") && args[1] === "draft") return { code: 0, stdout: JSON.stringify({ ok: true, path: "/app/data/jira.draft.json" }) };
      if (cmd === "python3" && String(args?.[0]).endsWith("keys.py")) return { code: 0, stdout: JSON.stringify({ ok: true }) };
      if (cmd === "python3" && String(args?.[0]).endsWith("jira.py")) {
        tests++;
        return tests === 1 ? oldTest : { code: 0, stdout: JSON.stringify({ ok: true, who: "New" }) };
      }
      return undefined;
    },
  });
  const ctx = w.ctx; await w.ready();
  const tick = async (n = 10) => { for (let i = 0; i < n; i++) await new Promise((done) => setImmediate(done)); };
  const click = async (id) => { byId(draw(w.setup, ctx), id).handlers.click({}, ctx.cx); await tick(); };
  w.setup.step = 2;
  await press(ctx, draw(w.setup, ctx), "jira-yes");
  w.setup.jiraUrl.set_value("team.atlassian.net"); w.setup.jiraUser.set_value("mia@site.example"); w.setup.jiraToken.set_value("not-a-real-token");
  await click("jira-test"); // first Test; its answer waits
  assert.equal(tests, 1);
  assert.equal(text(byId(draw(w.setup, ctx), "jira-test")), "Testing…");
  await click("jira-no");
  assert.equal(w.setup.testing.jira, false, "Test is ready again at once");
  await click("jira-yes");
  w.setup.jiraUrl.set_value("team.atlassian.net"); w.setup.jiraUser.set_value("mia@site.example"); w.setup.jiraToken.set_value("not-a-real-token");
  let tree = draw(w.setup, ctx);
  assert.equal(text(byId(tree, "jira-test")), "Test");
  await click("jira-test"); // a second Test is pressed while the first still runs: it waits its turn
  assert.equal(tests, 1, "the new Test waits for the cancelled one in the queue");
  assert.equal(text(byId(draw(w.setup, ctx), "jira-test")), "Testing…", "its button shows as running while it waits");
  releaseOld({ code: 0, stdout: JSON.stringify({ ok: true, who: "Old" }) });
  await ctx.settle();
  assert.equal(tests, 2, "the second Test ran once the queue was free");
  tree = draw(w.setup, ctx);
  assert.equal(byId(tree, "jira-tested")?.text, "Connected as New.", "the old Test's late answer is ignored");
});

test("No during the draft write leaves no draft: the Test removes what it wrote after No", async () => {
  const dir = mkdtempSync(join(tmpdir(), "bento setup race "));
  const draftReal = join(dir, "jira.draft.json");
  let releaseWrite; const writeGate = new Promise((done) => { releaseWrite = done; });
  const keys = (args) => {
    if (args[1] === "draft") { writeFileSync(draftReal, ""); return { code: 0, stdout: JSON.stringify({ ok: true, path: draftReal }) }; }
    if (args[1] === "drop") { rmSync(draftReal, { force: true }); return { code: 0, stdout: JSON.stringify({ ok: true }) }; }
    return { code: 0, stdout: JSON.stringify({ ok: true }) };
  };
  const w = world({
    exec: async (cmd, args) => {
      if (cmd === "python3" && String(args?.[0]).endsWith("keys.py")) return keys(args);
      if (cmd === "python3" && String(args?.[0]).endsWith("jira.py")) return { code: 0, stdout: JSON.stringify({ ok: true, who: "Mia" }) };
      return undefined;
    },
    writeTextFile: async (path, text) => { await writeGate; writeFileSync(path, text); return undefined; },
  });
  const ctx = w.ctx; await w.ready();
  w.setup.step = 2;
  let tree = draw(w.setup, ctx);
  await press(ctx, tree, "jira-yes");
  w.setup.jiraUrl.set_value("team.atlassian.net"); w.setup.jiraUser.set_value("mia@site.example"); w.setup.jiraToken.set_value("not-a-real-token");
  tree = draw(w.setup, ctx);
  byId(tree, "jira-test").handlers.click({}, ctx.cx); // Test starts; its draft write waits
  for (let i = 0; i < 20 && !w.setup.testing.jira; i++) await new Promise((done) => setImmediate(done));
  await new Promise((done) => setImmediate(done));
  byId(draw(w.setup, ctx), "jira-no").handlers.click({}, ctx.cx); // No while the write is still going
  for (let i = 0; i < 12; i++) await new Promise((done) => setImmediate(done)); // not settle: the write waits
  releaseWrite(); // the typed key lands in the draft after No
  await ctx.settle();
  assert.ok(!existsSync(draftReal), "the Test removed the draft it wrote after No");
});

test("while the first lookup is still running the step says Looking…, not that it could not look", async () => {
  const w = world({ lookupOk: false });
  w.setup.step = 2;
  let tree = draw(w.setup, w.ctx);
  assert.match(text(tree), /Looking…/);
  assert.doesNotMatch(text(tree), /could not look/);
  await w.ready();
  tree = draw(w.setup, w.ctx);
  assert.match(text(tree), /Meoworc could not look for a Jira connection\. Choose No or Yes\./);
  assert.doesNotMatch(text(tree), /Looking…/);
});

test("the fs stand-in refuses writes and deletes outside the app home, as Herdr does", async () => {
  const fs = await import(pathToFileURL(join(temp, "mods/meoworc/fs-standin.js")).href);
  const app = mkdtempSync(join(tmpdir(), "bento app home "));
  const out = join(mkdtempSync(join(tmpdir(), "bento outside ")), "note.md");
  const before = globalThis.__herdrAppHome;
  globalThis.__herdrAppHome = app;
  try {
    await fs.writeFile(join(app, "ok.txt"), "fine");
    await assert.rejects(fs.writeFile(out, "no"), /outside every granted write root/);
    writeFileSync(out, "keep");
    await assert.rejects(fs.unlink(out), /outside every granted write root/);
    assert.ok(existsSync(out), "the outside file was not deleted");
    await fs.unlink(join(app, "ok.txt")); // under the app home it works
  } finally {
    globalThis.__herdrAppHome = before;
  }
});

test("a feedback text cut at 1000 keeps an emoji whole, and Open on GitHub still opens", async () => {
  const w = world(); const ctx = w.ctx; await w.ready();
  w.setup.step = 2;
  let tree = draw(w.setup, ctx);
  const text = "a".repeat(999) + "😀"; // 1000 characters, 1001 UTF-16 units
  type(w, ctx, "jira", text);
  assert.equal(w.setup.feedback.jira.value(), text, "the emoji is not split in half");
  assert.equal(w.setup.feedback.jira.value().isWellFormed(), true);
  tree = draw(w.setup, ctx);
  ctx.urls.length = 0;
  await press(ctx, tree, "jira-feedback-open");
  assert.equal(ctx.urls.length, 1, "the browser is asked to open the issue");
  assert.equal(new URL(ctx.urls[0]).searchParams.get("body"), `${text}\n\nMeoworc ${(await import(pathToFileURL(join(temp, "mods/meoworc/version.js")))).VERSION} on macos`);
  assert.equal(w.setup.feedbackProblem.jira, "", "no error sentence");
  assert.equal(w.setup.feedback.jira.value(), text, "the text stays");
  // One more character past 1000: the emoji is dropped whole, never cut in half.
  type(w, ctx, "jira", "a".repeat(999) + "😀x");
  assert.equal(w.setup.feedback.jira.value(), "a".repeat(999) + "😀");
  type(w, ctx, "jira", "a".repeat(1000) + "😀");
  assert.equal(w.setup.feedback.jira.value(), "a".repeat(1000));
});

test("without a window the feedback says unknown, not macos", async () => {
  const w = world(); const ctx = w.ctx; await w.ready();
  herdr.__get().window = null;
  w.setup.step = 2;
  const tree = draw(w.setup, ctx);
  assert.equal(w.setup.system(), "unknown");
  assert.match(text(tree), /It adds Meoworc .* on unknown\./);
});

test("M1: an older Test ending after No never deletes the newer Test's draft", async () => {
  let releaseOld; const oldTest = new Promise((done) => { releaseOld = done; });
  const dir = mkdtempSync(join(tmpdir(), "bento m1 ")); const draftReal = join(dir, "jira.draft.json");
  let tests = 0;
  const keys = (args) => {
    if (args[1] === "draft") { writeFileSync(draftReal, ""); return { code: 0, stdout: JSON.stringify({ ok: true, path: draftReal }) }; }
    if (args[1] === "drop") { rmSync(draftReal, { force: true }); return { code: 0, stdout: JSON.stringify({ ok: true }) }; }
    return { code: 0, stdout: JSON.stringify({ ok: true }) };
  };
  const w = world({
    exec: async (cmd, args) => {
      if (cmd === "python3" && String(args?.[0]).endsWith("keys.py")) return keys(args);
      if (cmd === "python3" && String(args?.[0]).endsWith("jira.py")) { tests++; return tests === 1 ? oldTest : { code: 0, stdout: JSON.stringify({ ok: true, who: "New" }) }; }
      return undefined;
    },
  });
  const ctx = w.ctx; await w.ready();
  const tick = async (n = 10) => { for (let i = 0; i < n; i++) await new Promise((done) => setImmediate(done)); };
  const click = async (id) => { byId(draw(w.setup, ctx), id).handlers.click({}, ctx.cx); await tick(); };
  w.setup.step = 2;
  await press(ctx, draw(w.setup, ctx), "jira-yes");
  w.setup.jiraUrl.set_value("team.atlassian.net"); w.setup.jiraUser.set_value("mia@site.example"); w.setup.jiraToken.set_value("not-a-real-token");
  await click("jira-test");
  await click("jira-no");
  await click("jira-yes");
  w.setup.jiraUrl.set_value("team.atlassian.net"); w.setup.jiraUser.set_value("mia@site.example"); w.setup.jiraToken.set_value("not-a-real-token");
  await click("jira-test");
  assert.equal(tests, 1, "the newer Test waits");
  releaseOld({ code: 0, stdout: JSON.stringify({ ok: true, who: "Old" }) });
  await ctx.settle();
  assert.equal(tests, 2);
  assert.equal(byId(draw(w.setup, ctx), "jira-tested")?.text, "Connected as New.");
  assert.ok(existsSync(draftReal), "the newer Test's draft is kept");
});

test("M1: a slow drop from No never deletes the newer Test's draft", async () => {
  const dir = mkdtempSync(join(tmpdir(), "bento m1b ")); const draftReal = join(dir, "jira.draft.json");
  let releaseDrop; const dropGate = new Promise((done) => { releaseDrop = done; });
  let dropCalls = 0, tests = 0;
  const keys = async (args) => {
    if (args[1] === "draft") { writeFileSync(draftReal, ""); return { code: 0, stdout: JSON.stringify({ ok: true, path: draftReal }) }; }
    if (args[1] === "drop") { dropCalls++; await dropGate; rmSync(draftReal, { force: true }); return { code: 0, stdout: JSON.stringify({ ok: true }) }; }
    return { code: 0, stdout: JSON.stringify({ ok: true }) };
  };
  const w = world({
    exec: async (cmd, args) => {
      if (cmd === "python3" && String(args?.[0]).endsWith("keys.py")) return keys(args);
      if (cmd === "python3" && String(args?.[0]).endsWith("jira.py")) { tests++; return { code: 0, stdout: JSON.stringify({ ok: true, who: tests === 1 ? "Old" : "New" }) }; }
      return undefined;
    },
  });
  const ctx = w.ctx; await w.ready();
  const tick = async (n = 10) => { for (let i = 0; i < n; i++) await new Promise((done) => setImmediate(done)); };
  const click = async (id) => { byId(draw(w.setup, ctx), id).handlers.click({}, ctx.cx); await tick(); };
  w.setup.step = 2;
  await press(ctx, draw(w.setup, ctx), "jira-yes");
  w.setup.jiraUrl.set_value("team.atlassian.net"); w.setup.jiraUser.set_value("mia@site.example"); w.setup.jiraToken.set_value("not-a-real-token");
  await press(ctx, draw(w.setup, ctx), "jira-test"); // Test 1 completes: draft exists
  assert.ok(existsSync(draftReal));
  await click("jira-no"); // its drop waits on the gate
  assert.equal(dropCalls, 1);
  await click("jira-yes");
  w.setup.jiraUrl.set_value("team.atlassian.net"); w.setup.jiraUser.set_value("mia@site.example"); w.setup.jiraToken.set_value("not-a-real-token");
  await click("jira-test"); // queued behind the slow drop: shows Testing…
  assert.equal(text(byId(draw(w.setup, ctx), "jira-test")), "Testing…", "the newer Test waits for the drop");
  assert.equal(tests, 1, "the newer Test has not started while the drop is pending");
  releaseDrop();
  await ctx.settle();
  assert.equal(tests, 2);
  assert.equal(byId(draw(w.setup, ctx), "jira-tested")?.text, "Connected as New.");
  assert.ok(existsSync(draftReal), "the newer Test's draft survives the slow drop");
});

test("M2: No on Slack leaves a running Jira Test alone, and Slack cannot Test meanwhile", async () => {
  let releaseJira; const jiraGate = new Promise((done) => { releaseJira = done; });
  let jiraTests = 0, slackTests = 0;
  const keys = (args) => {
    if (args[1] === "draft") return { code: 0, stdout: JSON.stringify({ ok: true, path: "/app/data/x.draft.json" }) };
    return { code: 0, stdout: JSON.stringify({ ok: true }) };
  };
  const w = world({
    exec: async (cmd, args) => {
      if (cmd === "python3" && String(args?.[0]).endsWith("keys.py")) return keys(args);
      if (cmd === "python3" && String(args?.[0]).endsWith("jira.py")) { jiraTests++; return jiraGate; }
      if (cmd === "python3" && String(args?.[0]).endsWith("slack.py")) { slackTests++; return { code: 0, stdout: JSON.stringify({ ok: true, who: "S" }) }; }
      return undefined;
    },
  });
  const ctx = w.ctx; await w.ready();
  const tick = async (n = 10) => { for (let i = 0; i < n; i++) await new Promise((done) => setImmediate(done)); };
  const click = async (id) => { byId(draw(w.setup, ctx), id).handlers.click({}, ctx.cx); await tick(); };
  w.setup.step = 2;
  await press(ctx, draw(w.setup, ctx), "jira-yes");
  w.setup.jiraUrl.set_value("team.atlassian.net"); w.setup.jiraUser.set_value("mia@site.example"); w.setup.jiraToken.set_value("not-a-real-token");
  await click("jira-test");
  assert.equal(jiraTests, 1);
  // Slack No while Jira's Test runs: the activity is still Jira's.
  w.setup.choose("slack", false, ctx.cx); await tick();
  assert.equal(w.setup.state.activity, "test");
  assert.equal(w.setup.testing.jira, true);
  // A Slack Test pressed now cannot start while Jira's runs.
  w.setup.switches.slack = { value: true, touched: true }; w.setup.ownMode.slack = true; w.setup.slackToken.set_value("not-a-real-token");
  w.setup.test("slack", ctx.cx); await tick();
  assert.equal(slackTests, 0, "Slack's Test waits for activity to be free");
  releaseJira({ code: 0, stdout: JSON.stringify({ ok: true, who: "J" }) });
  await ctx.settle();
  assert.equal(byId(draw(w.setup, ctx), "jira-tested")?.text, "Connected as J.");
});

test("M2: No on Jira leaves a running Slack Test alone, and Jira cannot Test meanwhile", async () => {
  let releaseSlack; const slackGate = new Promise((done) => { releaseSlack = done; });
  let jiraTests = 0, slackTests = 0;
  const keys = (args) => (args[1] === "draft" ? { code: 0, stdout: JSON.stringify({ ok: true, path: "/app/data/x.draft.json" }) } : { code: 0, stdout: JSON.stringify({ ok: true }) });
  const w = world({
    exec: async (cmd, args) => {
      if (cmd === "python3" && String(args?.[0]).endsWith("keys.py")) return keys(args);
      if (cmd === "python3" && String(args?.[0]).endsWith("slack.py")) { slackTests++; return slackGate; }
      if (cmd === "python3" && String(args?.[0]).endsWith("jira.py")) { jiraTests++; return { code: 0, stdout: JSON.stringify({ ok: true, who: "J" }) }; }
      return undefined;
    },
  });
  const ctx = w.ctx; await w.ready();
  const tick = async (n = 10) => { for (let i = 0; i < n; i++) await new Promise((done) => setImmediate(done)); };
  w.setup.switches.slack = { value: true, touched: true }; w.setup.ownMode.slack = true; w.setup.slackToken.set_value("not-a-real-token");
  w.setup.test("slack", ctx.cx); await tick();
  assert.equal(slackTests, 1);
  w.setup.choose("jira", false, ctx.cx); await tick();
  assert.equal(w.setup.state.activity, "test");
  assert.equal(w.setup.testing.slack, true);
  w.setup.switches.jira = { value: true, touched: true }; w.setup.ownMode.jira = true;
  w.setup.jiraUrl.set_value("team.atlassian.net"); w.setup.jiraUser.set_value("mia@site.example"); w.setup.jiraToken.set_value("not-a-real-token");
  w.setup.test("jira", ctx.cx); await tick();
  assert.equal(jiraTests, 0, "Jira's Test waits for activity to be free");
  releaseSlack({ code: 0, stdout: JSON.stringify({ ok: true, who: "S" }) });
  await ctx.settle();
  w.setup.step = 3;
  assert.equal(byId(draw(w.setup, ctx), "slack-tested")?.text, "Connected as S.");
});

test("S1: Finish right after No then Yes waits for the queued drop and saves the typed key", async () => {
  const dir = mkdtempSync(join(tmpdir(), "bento finish "));
  const draftReal = join(dir, "jira.draft.json"), saved = join(dir, "jira.json");
  let releaseDrop, releaseKeep; const dropGate = new Promise((done) => { releaseDrop = done; }); const keepGate = new Promise((done) => { releaseKeep = done; });
  const keys = async (args) => {
    if (args[1] === "draft") { writeFileSync(draftReal, ""); return { code: 0, stdout: JSON.stringify({ ok: true, path: draftReal }) }; }
    if (args[1] === "drop") {
      if (args[2] === "jira") await dropGate;
      rmSync(draftReal, { force: true }); rmSync(join(dir, "slack.draft.json"), { force: true });
      return { code: 0, stdout: JSON.stringify({ ok: true }) };
    }
    if (args[1] === "keep") {
      await keepGate;
      if (!existsSync(draftReal)) return { code: 0, stdout: JSON.stringify({ ok: false, problem: "draft" }) };
      writeFileSync(saved, readFileSync(draftReal, "utf8")); rmSync(draftReal, { force: true });
      return { code: 0, stdout: JSON.stringify({ ok: true, path: saved }) };
    }
    return { code: 0, stdout: JSON.stringify({ ok: true }) };
  };
  const w = world({
    exec: async (cmd, args) => {
      if (cmd === "python3" && String(args?.[0]).endsWith("keys.py")) return keys(args);
      if (cmd === "python3" && String(args?.[0]).endsWith("jira.py")) return { code: 0, stdout: JSON.stringify({ ok: true, who: "Mia" }) };
      if (cmd === "python3" && args?.[0] === "--version") return { code: 0, stdout: "Python 3.12" };
      return undefined;
    },
  });
  const ctx = w.ctx; await w.ready();
  const tick = async (n = 10) => { for (let i = 0; i < n; i++) await new Promise((done) => setImmediate(done)); };
  const click = async (id) => { byId(draw(w.setup, ctx), id).handlers.click({}, ctx.cx); await tick(); };
  w.setup.step = 2;
  await press(ctx, draw(w.setup, ctx), "jira-yes");
  w.setup.jiraUrl.set_value("team.atlassian.net"); w.setup.jiraUser.set_value("mia@site.example"); w.setup.jiraToken.set_value("not-a-real-token");
  await press(ctx, draw(w.setup, ctx), "jira-test"); // draft + answer
  await click("jira-no"); // slow drop queued
  await click("jira-yes");
  w.setup.jiraUrl.set_value("team.atlassian.net"); w.setup.jiraUser.set_value("mia@site.example"); w.setup.jiraToken.set_value("not-a-real-token");
  w.setup.step = 3;
  await click("setup-next"); // Finish: waits for the drop before its draft -> write -> keep
  releaseDrop(); await tick(12); // drop finishes; Finish starts and now waits at keep
  releaseKeep(); await ctx.settle();
  assert.equal(w.setup.error, "", "Finish saved without an error");
  assert.ok(existsSync(saved), "the typed key was saved");
  assert.ok(!existsSync(draftReal), "no draft is left");
});

test("close while a second Test waits leaves no draft and never starts the waiting Test", async () => {
  const dir = mkdtempSync(join(tmpdir(), "bento close wait ")); const draftReal = join(dir, "jira.draft.json");
  let releaseOld; const oldGate = new Promise((done) => { releaseOld = done; });
  let tests = 0;
  const keys = (args) => {
    if (args[1] === "draft") { writeFileSync(draftReal, ""); return { code: 0, stdout: JSON.stringify({ ok: true, path: draftReal }) }; }
    if (args[1] === "drop") { rmSync(draftReal, { force: true }); return { code: 0, stdout: JSON.stringify({ ok: true }) }; }
    return { code: 0, stdout: JSON.stringify({ ok: true }) };
  };
  const w = world({
    exec: async (cmd, args) => {
      if (cmd === "python3" && String(args?.[0]).endsWith("keys.py")) return keys(args);
      if (cmd === "python3" && String(args?.[0]).endsWith("jira.py")) { tests++; return tests === 1 ? oldGate : { code: 0, stdout: JSON.stringify({ ok: true, who: "New" }) }; }
      return undefined;
    },
  });
  const ctx = w.ctx; await w.ready();
  const tick = async (n = 10) => { for (let i = 0; i < n; i++) await new Promise((done) => setImmediate(done)); };
  const click = async (id) => { byId(draw(w.setup, ctx), id).handlers.click({}, ctx.cx); await tick(); };
  w.setup.step = 2;
  await press(ctx, draw(w.setup, ctx), "jira-yes");
  w.setup.jiraUrl.set_value("team.atlassian.net"); w.setup.jiraUser.set_value("mia@site.example"); w.setup.jiraToken.set_value("not-a-real-token");
  await click("jira-test");
  await click("jira-no");
  await click("jira-yes");
  w.setup.jiraUrl.set_value("team.atlassian.net"); w.setup.jiraUser.set_value("mia@site.example"); w.setup.jiraToken.set_value("not-a-real-token");
  await click("jira-test"); // waits behind the cancelled Test
  assert.equal(tests, 1, "the second Test is waiting");
  const closing = w.setup.close(); // do not settle: the cancelled Test is still held
  await tick();
  releaseOld({ code: 0, stdout: JSON.stringify({ ok: true, who: "Old" }) });
  await closing;
  await ctx.settle();
  assert.equal(tests, 1, "the waiting Test never started after closing");
  assert.ok(!existsSync(draftReal), "closing left no draft");
});

test("a failing drop does not block the next Test, and its late failure does not overwrite the new step", async () => {
  const dir = mkdtempSync(join(tmpdir(), "bento fail drop ")); const draftReal = join(dir, "jira.draft.json");
  let releaseDrop; const dropGate = new Promise((done) => { releaseDrop = done; });
  let dropCalls = 0, tests = 0;
  const keys = async (args) => {
    if (args[1] === "draft") { writeFileSync(draftReal, ""); return { code: 0, stdout: JSON.stringify({ ok: true, path: draftReal }) }; }
    if (args[1] === "drop") { dropCalls++; await dropGate; return { code: 0, stdout: JSON.stringify({ ok: false, problem: "private" }) }; }
    return { code: 0, stdout: JSON.stringify({ ok: true }) };
  };
  const w = world({
    exec: async (cmd, args) => {
      if (cmd === "python3" && String(args?.[0]).endsWith("keys.py")) return keys(args);
      if (cmd === "python3" && String(args?.[0]).endsWith("jira.py")) { tests++; return { code: 0, stdout: JSON.stringify({ ok: true, who: tests === 1 ? "Old" : "New" }) }; }
      return undefined;
    },
  });
  const ctx = w.ctx; await w.ready();
  const tick = async (n = 10) => { for (let i = 0; i < n; i++) await new Promise((done) => setImmediate(done)); };
  const click = async (id) => { byId(draw(w.setup, ctx), id).handlers.click({}, ctx.cx); await tick(); };
  w.setup.step = 2;
  await press(ctx, draw(w.setup, ctx), "jira-yes");
  w.setup.jiraUrl.set_value("team.atlassian.net"); w.setup.jiraUser.set_value("mia@site.example"); w.setup.jiraToken.set_value("not-a-real-token");
  await press(ctx, draw(w.setup, ctx), "jira-test");
  await click("jira-no"); // its drop fails, after the gate
  await click("jira-yes");
  w.setup.jiraUrl.set_value("team.atlassian.net"); w.setup.jiraUser.set_value("mia@site.example"); w.setup.jiraToken.set_value("not-a-real-token");
  await click("jira-test"); // queued behind the failing drop
  releaseDrop();
  await ctx.settle();
  assert.equal(tests, 2, "the next Test ran after the failing drop");
  assert.equal(byId(draw(w.setup, ctx), "jira-tested")?.text, "Connected as New.");
  assert.equal(w.setup.draftProblem.jira, "", "the new Test cleared the old drop's failure sentence");
  assert.ok(existsSync(draftReal), "the new Test's draft is there");
});

test("at the start leftover drafts are swept (old ones only), silently and without opening Setup", async () => {
  const seen = [];
  const w = world({ exec: async (cmd, args, options) => { seen.push([cmd, args, options]); return undefined; } });
  await w.ready();
  seen.length = 0;
  const p = setupMod.sweepDrafts();
  assert.ok(seen.some(([cmd, args]) => cmd === "python3" && String(args?.[0]).endsWith("keys.py") && args[1] === "sweep" && Number(args[2]) === setupMod.SWEEP_SECONDS), "keys.py sweep is asked for old drafts");
  assert.ok(setupMod.SWEEP_SECONDS >= 120, "longer than the longest Test (50 s)");
  assert.ok(seen.every(([cmd, args, options]) => cmd !== "python3" || String(args?.[0]).endsWith("keys.py") || (Number(options?.timeout) > 0)), "a timeout on the sweep");
  await p;
  assert.ok(!(w.state.log ?? []).some((l) => l[0] === "openOverlay"), "Setup is not opened by the sweep");
  // The top bar runs it at the start.
  assert.match(readFileSync(join(temp, "mods/meoworc/topbar.js"), "utf8"), /sweepDrafts\(\)/);
  // A failing sweep is silent and never stops anything.
  herdr.__set({ ...w.state, exec: async () => { throw new Error("python3 gone"); } });
  await setupMod.sweepDrafts().catch(() => assert.fail("the sweep threw"));
});

// close and Cancel during a Test's draft, write and run: the drop starts at once, synchronously and
// outside the queue, before any await; Cancel closes the dialog at once; no draft is left.
for (const mode of ["close", "cancel"]) {
  for (const place of ["draft", "write", "run"]) {
    test(`${mode} during the Test's ${place}: the drop starts before the first await and leaves no draft`, async () => {
      const dir = mkdtempSync(join(tmpdir(), `bento ${mode} ${place} `));
      const draftReal = join(dir, "jira.draft.json");
      let release; const gate = new Promise((done) => { release = done; });
      let reached = false, writes = 0, drops = 0;
      const keys = async (args) => {
        if (args[1] === "draft") {
          if (place === "draft") { reached = true; await gate; }
          writeFileSync(draftReal, "");
          return { code: 0, stdout: JSON.stringify({ ok: true, path: draftReal }) };
        }
        if (args[1] === "drop") { drops++; rmSync(draftReal, { force: true }); return { code: 0, stdout: JSON.stringify({ ok: true }) }; }
        return { code: 0, stdout: JSON.stringify({ ok: true }) };
      };
      const w = world({
        writeTextFile: async (p, t) => {
          writes++;
          if (place === "write") { reached = true; await gate; }
          writeFileSync(p, t);
        },
        exec: async (cmd, args) => {
          if (cmd === "python3" && String(args?.[0]).endsWith("keys.py")) return keys(args);
          if (cmd === "python3" && String(args?.[0]).endsWith("jira.py")) {
            reached = true; await gate;
            return { code: 0, stdout: JSON.stringify({ ok: true, who: "Mia" }) };
          }
          if (cmd === "python3" && args?.[0] === "--version") return { code: 0, stdout: "Python 3.12" };
          return undefined;
        },
      });
      const ctx = w.ctx; await w.ready();
      const tick = async (n = 10) => { for (let i = 0; i < n; i++) await new Promise((done) => setImmediate(done)); };
      w.setup.step = 2;
      await press(ctx, draw(w.setup, ctx), "jira-yes");
      w.setup.jiraUrl.set_value("team.atlassian.net"); w.setup.jiraUser.set_value("mia@site.example"); w.setup.jiraToken.set_value("not-a-real-token");
      byId(draw(w.setup, ctx), "jira-test").handlers.click({}, ctx.cx);
      for (let i = 0; i < 40 && !reached; i++) await new Promise((done) => setImmediate(done));
      assert.ok(reached, `the Test reached its ${place} step`);
      if (place !== "draft") assert.ok(existsSync(draftReal), "the draft exists at this step");
      const beforeDrops = drops;
      const logBefore = (w.state.log ?? []).length;
      if (mode === "close") {
        const closing = w.setup.close();
        assert.ok(drops > beforeDrops, "close() starts the drop synchronously, before its first await");
        await closing; // does not wait for the held Test
      } else {
        w.setup.cancel();
        assert.ok(drops > beforeDrops, "Cancel starts the drop synchronously, before its first await");
        assert.ok((w.state.log ?? []).slice(logBefore).some((l) => l[0] === "closeOverlay" && l[1] === "setup-overlay"), "Cancel closes the dialog at once");
      }
      release();
      await tick(30); await ctx.settle();
      assert.ok(!existsSync(draftReal), "no draft is left after the cancelled Test ends");
      assert.equal(w.setup.testing.jira, false);
      if (place === "draft") assert.equal(writes, 0, "the cancelled Test wrote nothing after its draft");
    });
  }
}

test("close() on an already closed Setup with nothing running still starts the drop at once", async () => {
  let drops = 0;
  const w = world({ exec: async (cmd, args) => {
    if (cmd === "python3" && String(args?.[0]).endsWith("keys.py") && args[1] === "drop") { drops++; return { code: 0, stdout: JSON.stringify({ ok: true }) }; }
    if (cmd === "python3" && args?.[0] === "--version") return { code: 0, stdout: "Python 3.12" };
    return undefined;
  } });
  const ctx = w.ctx; await w.ready();
  w.setup.state = { ...w.setup.state, closed: true, activity: null };
  const before = drops;
  const closing = w.setup.close();
  assert.ok(drops > before, "the drop starts synchronously, also before the early return");
  await closing;
});

test("Remove, Replace and the No/Yes switch do nothing while Finish runs, and look disabled", async () => {
  let releaseDrop; const dropGate = new Promise((done) => { releaseDrop = done; });
  let removes = 0;
  const keys = (args) => {
    if (args[1] === "status") return undefined; // the world's answer (found: jira own)
    if (args[1] === "drop" && args.length === 2) return dropGate.then(() => ({ code: 0, stdout: JSON.stringify({ ok: true }) }));
    if (args[1] === "remove") { removes++; return { code: 0, stdout: JSON.stringify({ ok: true }) }; }
    return { code: 0, stdout: JSON.stringify({ ok: true }) };
  };
  const w = world({
    found: { jira: "own", slack: null },
    exec: async (cmd, args) => {
      if (cmd === "python3" && String(args?.[0]).endsWith("keys.py")) return keys(args);
      if (cmd === "sh") return { code: 0, stdout: "/home/mia/Meoworc" };
      if (cmd === "python3" && args?.[0] === "--version") return { code: 0, stdout: "Python 3.12" };
      return undefined;
    },
  });
  const ctx = w.ctx; await w.ready();
  const tick = async (n = 10) => { for (let i = 0; i < n; i++) await new Promise((done) => setImmediate(done)); };
  w.setup.switches = { jira: { value: true, touched: true }, slack: { value: false, touched: true } };
  w.setup.step = 3;
  let tree = draw(w.setup, ctx);
  assert.equal(typeof byId(tree, "setup-next").handlers.click, "function");
  byId(tree, "setup-next").handlers.click({}, ctx.cx); // Finish: its first drop waits at the gate
  await tick();
  assert.equal(w.setup.state.activity, "finish");
  w.setup.step = 2;
  tree = draw(w.setup, ctx);
  for (const id of ["jira-no", "jira-yes", "jira-replace", "jira-remove"]) {
    const node = byId(tree, id);
    assert.ok(node, `#${id} is drawn`);
    assert.equal(node.attrs.opacity, 0.45, `#${id} looks disabled`);
    assert.equal(node.handlers.click, undefined, `#${id} does nothing while Finish runs`);
  }
  assert.equal(byId(tree, "jira-replace")?.attrs.cursor_pointer, undefined);
  w.setup.choose("jira", false, ctx.cx); // a direct call is refused too
  await w.setup.remove("jira", ctx.cx);
  assert.equal(w.setup.switches.jira.value, true, "the switch did not change");
  assert.equal(removes, 0, "Remove did nothing");
  releaseDrop();
  await tick(30); await ctx.settle();
  assert.equal(w.setup.state.activity, null, "Finish ended");
  w.setup.after = null; w.setup.step = 2;
  tree = draw(w.setup, ctx);
  assert.equal(typeof byId(tree, "jira-no").handlers.click, "function", "the switch works again after Finish");
  assert.equal(byId(tree, "jira-no").attrs.opacity, undefined);
});

test("while one service is tested, the other's Test looks disabled, says why in a tooltip, and a press is answered", async () => {
  let releaseJira, releaseSlack; const jiraGate = new Promise((done) => { releaseJira = done; }); const slackGate = new Promise((done) => { releaseSlack = done; });
  let jiraTests = 0, slackTests = 0;
  const w = world({
    exec: async (cmd, args) => {
      if (cmd === "python3" && String(args?.[0]).endsWith("keys.py")) {
        if (args[1] === "draft") return { code: 0, stdout: JSON.stringify({ ok: true, path: "/app/data/x.draft.json" }) };
        return { code: 0, stdout: JSON.stringify({ ok: true }) };
      }
      if (cmd === "python3" && String(args?.[0]).endsWith("jira.py")) { jiraTests++; return jiraGate.then(() => ({ code: 0, stdout: JSON.stringify({ ok: true, who: "J" }) })); }
      if (cmd === "python3" && String(args?.[0]).endsWith("slack.py")) { slackTests++; return slackGate.then(() => ({ code: 0, stdout: JSON.stringify({ ok: true, who: "S" }) })); }
      if (cmd === "python3" && args?.[0] === "--version") return { code: 0, stdout: "Python 3.12" };
      return undefined;
    },
  });
  const ctx = w.ctx; await w.ready();
  const tick = async (n = 10) => { for (let i = 0; i < n; i++) await new Promise((done) => setImmediate(done)); };
  w.setup.step = 2;
  await press(ctx, draw(w.setup, ctx), "jira-yes");
  w.setup.jiraUrl.set_value("team.atlassian.net"); w.setup.jiraUser.set_value("mia@site.example"); w.setup.jiraToken.set_value("not-a-real-token");
  byId(draw(w.setup, ctx), "jira-test").handlers.click({}, ctx.cx); await tick();
  assert.equal(jiraTests, 1);
  w.setup.switches.slack = { value: true, touched: true }; w.setup.ownMode.slack = true; w.setup.slackToken.set_value("not-a-real-token");
  w.setup.step = 3;
  let tree = draw(w.setup, ctx);
  let btn = byId(tree, "slack-test");
  assert.equal(btn.attrs.opacity, 0.45, "Slack's Test looks disabled while Jira's runs");
  assert.equal(btn.attrs.tooltip, "Jira is being tested. Wait for it to finish.");
  byId(tree, "slack-test").handlers.click({}, ctx.cx); await tick(); // direct, not press: ctx.settle would wait for Jira's held Test
  assert.equal(slackTests, 0, "Slack's Test did not start");
  assert.match(text(draw(w.setup, ctx)), /Jira is being tested\. Wait for it to finish\./, "the press is answered, not silently ignored");
  releaseJira();
  await tick(30); await ctx.settle();
  assert.equal(w.setup.error, "", "the answer goes when the Test ends");
  w.setup.step = 2;
  assert.equal(byId(draw(w.setup, ctx), "jira-tested")?.text, "Connected as J.");
  // The other way: Slack's Test runs, Jira's Test looks disabled and says why.
  w.setup.step = 3;
  byId(draw(w.setup, ctx), "slack-test").handlers.click({}, ctx.cx); await tick();
  assert.equal(slackTests, 1);
  w.setup.switches.jira = { value: true, touched: true }; w.setup.ownMode.jira = true;
  w.setup.jiraUrl.set_value("team.atlassian.net"); w.setup.jiraUser.set_value("mia@site.example"); w.setup.jiraToken.set_value("not-a-real-token");
  w.setup.step = 2;
  tree = draw(w.setup, ctx);
  btn = byId(tree, "jira-test");
  assert.equal(btn.attrs.opacity, 0.45, "Jira's Test looks disabled while Slack's runs");
  assert.equal(btn.attrs.tooltip, "Slack is being tested. Wait for it to finish.");
  byId(tree, "jira-test").handlers.click({}, ctx.cx); await tick();
  assert.equal(jiraTests, 1, "Jira's Test did not start");
  assert.match(text(draw(w.setup, ctx)), /Slack is being tested\. Wait for it to finish\./);
  releaseSlack();
  await tick(30); await ctx.settle();
  w.setup.step = 3;
  assert.equal(byId(draw(w.setup, ctx), "slack-tested")?.text, "Connected as S.");
  assert.equal(w.setup.error, "", "the answer goes when the Test ends");
});

test("every exec the queue waits for has a timeout", async () => {
  const seen = [];
  const w = world({
    found: { jira: "own", slack: null },
    exec: async (cmd, args, options) => {
      seen.push([cmd, args, options]);
      if (cmd === "python3" && String(args?.[0]).endsWith("keys.py") && args[1] === "draft") return { code: 0, stdout: JSON.stringify({ ok: true, path: "/app/data/d.json" }) };
      if (cmd === "python3" && String(args?.[0]).endsWith("jira.py")) return { code: 0, stdout: JSON.stringify({ ok: true, who: "Mia" }) };
      if (cmd === "python3" && args?.[0] === "--version") return { code: 0, stdout: "Python 3.12" };
      if (cmd === "sh") return { code: 0, stdout: "/home/mia/Meoworc" };
      return undefined;
    },
  });
  const ctx = w.ctx; await w.ready();
  const tick = async (n = 10) => { for (let i = 0; i < n; i++) await new Promise((done) => setImmediate(done)); };
  const click = async (id) => { byId(draw(w.setup, ctx), id).handlers.click({}, ctx.cx); await tick(20); };
  seen.length = 0; // the constructor's python --version is not a queue step
  w.setup.step = 2;
  await click("jira-replace");
  w.setup.jiraUrl.set_value("team.atlassian.net"); w.setup.jiraUser.set_value("mia@site.example"); w.setup.jiraToken.set_value("not-a-real-token");
  await click("jira-test");
  await click("jira-no");
  await click("jira-yes");
  await click("jira-remove");
  await tick(20); await ctx.settle();
  // A Finish with a typed key: draft, write, keep and the folder command.
  w.setup.ownMode.jira = true; w.setup.switches.jira = { value: true, touched: true };
  w.setup.jiraUrl.set_value("team.atlassian.net"); w.setup.jiraUser.set_value("mia@site.example"); w.setup.jiraToken.set_value("not-a-real-token");
  w.setup.step = 3;
  await click("setup-next");
  await tick(30); await ctx.settle();
  assert.ok(seen.length > 0, "the queue ran exec commands");
  const noTimeout = seen.filter(([cmd, args, options]) => !(Number(options?.timeout) > 0));
  assert.deepEqual(noTimeout.map(([cmd, args]) => [cmd, args?.slice(0, 2)]), [], "every queued exec has a timeout");
});

test("the stand-in refuses what Herdr refuses: non-function handlers, bad children, colours and sizes", async () => {
  const { div } = await import(pathToFileURL(join(temp, "node_modules/gpui-kit/index.js")));
  assert.throws(() => div().on_click(undefined), /on_click\(handler\) expects a function/);
  assert.throws(() => div().on_click(null), /expects a function/);
  assert.throws(() => div().on_mouse_down("left", undefined), /expects a function/);
  assert.throws(() => div().when(true, undefined), /not a function/);
  assert.throws(() => div().child(undefined), /child\(value\) expects an element/);
  assert.throws(() => div().child(null), /child\(value\) expects an element/);
  assert.throws(() => div().children([div(), undefined]), /child\(value\) expects an element/);
  assert.throws(() => div().bg("red"), /is not a color value/);
  assert.throws(() => div().text_color(undefined), /expected a string/);
  assert.throws(() => div().size(undefined), /expects a length/);
  assert.throws(() => div().h("bogus"), /expects a length/);
  assert.doesNotThrow(() => div().child(true).child(3).bg("#1E1E1E1f").text_color("#FFFFFF").size(24).w("50%").when(false, undefined));
});

test("while Finish runs the Test button is locked too: no on_click, disabled look and a tooltip why", async () => {
  let releaseKeep; const keepGate = new Promise((done) => { releaseKeep = done; });
  let tests = 0;
  const keys = async (args) => {
    if (args[1] === "status") return undefined;
    if (args[1] === "draft") return { code: 0, stdout: JSON.stringify({ ok: true, path: "/app/data/d.json" }) };
    if (args[1] === "keep") { await keepGate; return { code: 0, stdout: JSON.stringify({ ok: true }) }; }
    return { code: 0, stdout: JSON.stringify({ ok: true }) };
  };
  const w = world({
    exec: async (cmd, args) => {
      if (cmd === "python3" && String(args?.[0]).endsWith("keys.py")) return keys(args);
      if (cmd === "python3" && String(args?.[0]).endsWith("jira.py")) { tests++; return { code: 0, stdout: JSON.stringify({ ok: true, who: "Mia" }) }; }
      if (cmd === "python3" && args?.[0] === "--version") return { code: 0, stdout: "Python 3.12" };
      if (cmd === "sh") return { code: 0, stdout: "/home/mia/Meoworc" };
      return undefined;
    },
  });
  const ctx = w.ctx; await w.ready();
  const tick = async (n = 10) => { for (let i = 0; i < n; i++) await new Promise((done) => setImmediate(done)); };
  w.setup.step = 2;
  await press(ctx, draw(w.setup, ctx), "jira-yes");
  w.setup.jiraUrl.set_value("team.atlassian.net"); w.setup.jiraUser.set_value("mia@site.example"); w.setup.jiraToken.set_value("not-a-real-token");
  w.setup.step = 3;
  byId(draw(w.setup, ctx), "setup-next").handlers.click({}, ctx.cx); // Finish: waits at keep
  await tick(20);
  assert.equal(w.setup.state.activity, "finish");
  w.setup.step = 2;
  let tree = draw(w.setup, ctx); // must not throw with the strict stand-in
  const test = byId(tree, "jira-test");
  assert.equal(test.attrs.opacity, 0.45, "the Test button looks disabled while Finish runs");
  assert.equal(test.attrs.tooltip, "Finish is running. Wait for it to finish.");
  assert.equal(test.handlers.click, undefined, "no on_click while locked");
  await w.setup.test("jira", ctx.cx); // a direct call does not start a Test either
  assert.equal(tests, 0);
  releaseKeep();
  await tick(30); await ctx.settle();
  assert.equal(w.setup.state.activity, null);
  w.setup.after = null; w.setup.step = 2;
  tree = draw(w.setup, ctx);
  assert.equal(typeof byId(tree, "jira-test").handlers.click, "function", "Test works again after Finish");
});

test("when harness.sh init fails, Setup says why, leaves nothing made, and Finish can be tried again", async () => {
  let inits = 0;
  const w = world({
    exec: async (cmd, args) => {
      if (cmd === "sh" && String(args?.[0]).endsWith("harness.sh") && args?.[1] === "init") {
        inits++;
        if (inits === 1) return { code: 1, stdout: "", stderr: "AI Harness already exists in this vault and was not made by Meoworc." };
        return { code: 0, stdout: `${args[2]}/${args[3]}`, stderr: "" };
      }
      return undefined;
    },
  });
  const ctx = w.ctx; await w.ready();
  const toFinish = async () => {
    for (let i = 0; i < 2; i++) await press(ctx, draw(w.setup, ctx), "setup-next");
    await press(ctx, draw(w.setup, ctx), "jira-no");
    await press(ctx, draw(w.setup, ctx), "setup-next");
    await press(ctx, draw(w.setup, ctx), "slack-no");
    await press(ctx, draw(w.setup, ctx), "setup-next");
  };
  await toFinish();
  assert.equal(inits, 1, "Finish asked harness.sh to make the folder");
  assert.equal(w.setup.step, 0, "back on the Folder step");
  assert.equal(w.setup.state.activity, null, "Finish has ended, so it can be tried again");
  let tree = draw(w.setup, ctx);
  assert.equal(byId(tree, "setup-error")?.text, "AI Harness already exists in this vault and was not made by Meoworc.");
  assert.equal(w.state.shared["meoworc.setup"], undefined, "no choice was saved by the failed Finish");
  assert.equal(w.state.shared["meoworc.harness"], undefined, "no notes folder was recorded");
  assert.equal(typeof byId(tree, "setup-next").handlers.click, "function", "Next works again");
  await toFinish();
  assert.equal(inits, 2, "Finish tried again");
  assert.equal(w.setup.step, 3);
  assert.equal(w.setup.error, "", "the second try went through");
  assert.equal(w.state.shared["meoworc.harness"].folder, "/home/mia/Meoworc", "the folder is recorded only when made");
});
