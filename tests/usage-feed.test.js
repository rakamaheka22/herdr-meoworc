// Tests usage.js's feed with small stand-ins: one shared usage feed for the sidebar, the Board, Statistics
// and the worker panel; loaded at most every 5 minutes; nothing during herdr-app check; nothing while the
// view that asks does not want it (the sidebar asks only while an agent runs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

const modsDir = fileURLToPath(new URL("../mods/meoworc/", import.meta.url));
const temp = mkdtempSync(join(tmpdir(), "bento usage feed "));
const dir = join(temp, "mods/meoworc");
mkdirSync(dir, { recursive: true });
for (const f of ["usage.js", "shared-feed.js", "stats-model.js", "github-model.js", "names.js"]) {
  copyFileSync(join(modsDir, f), join(dir, f));
}
for (const f of ["usage.js", "shared-feed.js"]) {
  const file = join(dir, f);
  writeFileSync(file, readFileSync(file, "utf8").replace('from "herdr"', 'from "./herdr-standin.js"'));
}
writeFileSync(join(dir, "herdr-standin.js"), `
export const appHome = () => "/app";
export const readTextFile = (p) => Promise.resolve(String(p).endsWith("prices.json") ? globalThis.__prices : null);
export const agents = () => globalThis.__agents ?? [];
export const panes = () => globalThis.__panes ?? [];
export const terminals = () => globalThis.__terminals ?? [];
export const checking = () => globalThis.__checking === true;
export const window = () => ({ visible: true });
`);
writeFileSync(join(dir, "crew.js"), "export const crewRows = () => globalThis.__crew ?? [];\n");
writeFileSync(join(dir, "harness.js"), "export const harness = () => null;\n");
writeFileSync(join(dir, "platform.js"), `
export const slash = (p) => String(p);
export const runPython = async (args) => {
  (globalThis.__py ??= []).push(args);
  const answer = globalThis.__answer ?? { ok: true, rows: [], sessions: {}, skills: [], limits: [], tasks: { plans: {}, done: {}, cards: {} }, skipped: 0, agents: { "claude-code": "ok", codex: "ok", opencode: "ok" } };
  return { stdout: JSON.stringify(answer) };
};
`);

globalThis.__prices = readFileSync(join(modsDir, "prices.json"), "utf8");
globalThis.__py = [];

const { usageFeed, liveAgents } = await import(pathToFileURL(join(dir, "usage.js")).href);
const { sharedFeed } = await import(pathToFileURL(join(dir, "shared-feed.js")).href);

const settle = async (n = 8) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };

/** A stand-in part: its AsyncContext, its timers, and its spawned tasks. */
function part() {
  const p = { timers: [], tasks: [], notified: 0 };
  const ctx = {
    notify() { p.notified++; },
    spawn(fn, opts) { p.tasks.push({ fn, opts }); return { cancel() {}, is_done: () => false }; },
    timer: { after(ms, fn) { p.timers.push({ ms, fn, once: true }); }, every(ms, fn) { p.timers.push({ ms, fn, once: false }); } },
  };
  p.ctx = ctx;
  p.run = async () => {
    for (const t of p.tasks.splice(0)) { const done = Promise.resolve().then(() => t.fn(p.ctx)); done.catch(() => {}); p.last = done; }
    await settle();
  };
  p.fire = async (ms) => {
    for (const t of [...p.timers]) if (t.ms <= ms) { if (t.once) p.timers.splice(p.timers.indexOf(t), 1); t.fn(p.ctx); }
    await p.run();
    await settle();
  };
  return p;
}

test("one usage feed for the sidebar, the Board, Statistics and the worker panel: a single load, at most every 5 minutes", async () => {
  const realNow = Date.now;
  let now = 1_000_000_000;
  Date.now = () => now;
  try {
    globalThis.__py = [];
    const side = part(), board = part(), stats = part(), panel = part();
    // The four parts make their views with the same options shape they use: the sidebar asks only while an
    // agent runs, the pages when they show.
    const vs = usageFeed(side.ctx, { wanted: () => true });
    const vb = usageFeed(board.ctx, { wanted: () => true });
    const vst = usageFeed(stats.ctx, { wanted: () => true });
    const vp = usageFeed(panel.ctx, { wanted: () => true });
    assert.equal(vs.feed, sharedFeed("usage"), "the sidebar's view is the one \"usage\" feed");
    assert.equal(vb.feed, vs.feed, "the Board shares it");
    assert.equal(vst.feed, vs.feed, "Statistics shares it");
    assert.equal(vp.feed, vs.feed, "the worker panel shares it");
    for (const p of [side, board, stats, panel]) {
      const first = p.timers.find((t) => t.ms === 500 && t.once);
      const check = p.timers.find((t) => !t.once && t.ms <= 2_000);
      assert.ok(first, "a view looks soon after it starts");
      assert.ok(check, "and checks the shared version at least every 2 s, with no calls");
    }
    // All four look at once: one Python run.
    for (const v of [vs, vb, vst, vp]) v.look(v === vs ? side.ctx : v === vb ? board.ctx : v === vst ? stats.ctx : panel.ctx);
    await side.run(); await board.run(); await stats.run(); await panel.run();
    await settle();
    assert.equal(globalThis.__py.length, 1, "one load for all four parts");
    assert.ok(vs.state.lists?.usage, "the counted usage landed on the shared feed");
    assert.ok(vs.state.lists.usage.data && vs.state.lists.usage.models, "with its rows and prices");
    assert.equal(vb.state.lists?.usage, vs.state.lists?.usage, "every part sees the same answer");

    // It stays calm: another look 4 minutes later asks nothing; at 5 minutes it loads once more.
    now += 4 * 60_000;
    vs.look(side.ctx); await side.run(); await settle();
    assert.equal(globalThis.__py.length, 1, "not again within 5 minutes");
    now += 60_000;
    vs.look(side.ctx); await side.run(); await settle();
    assert.equal(globalThis.__py.length, 2, "5 minutes after the last load it asks again");
  } finally {
    Date.now = realNow;
  }
});

test("the sidebar asks only while an agent runs, and nothing is loaded during herdr-app check", async () => {
  const realNow = Date.now;
  let now = 2_000_000_000;
  Date.now = () => now;
  try {
    globalThis.__py = [];
    const side = part();
    const asking = () => globalThis.__agentRuns === true;
    const v = usageFeed(side.ctx, { wanted: asking });
    // No agent runs: the first look asks nothing, and the service is not marked as seen on.
    globalThis.__agentRuns = false;
    await side.fire(500);
    assert.equal(globalThis.__py.length, 0, "no Python run on an idle app");
    // An agent starts: the next look loads at once, not five minutes later.
    globalThis.__agentRuns = true;
    now += 3_000;
    await side.fire(2_000);
    assert.equal(globalThis.__py.length, 1, "the first agent starts the load");
    // herdr-app check: even when a load would be due, nothing is loaded.
    globalThis.__checking = true;
    now += 10 * 60_000;
    await side.fire(2_000);
    assert.equal(globalThis.__py.length, 1, "nothing while checking");
    // Checking over: the next look loads (the time is due and the service is on).
    globalThis.__checking = false;
    await side.fire(2_000);
    assert.equal(globalThis.__py.length, 2, "it loads again once checking is over");
    // No agent runs again: pages that still want it could load, but the sidebar alone asks nothing.
    globalThis.__agentRuns = false;
    now += 10 * 60_000;
    await side.fire(2_000);
    assert.equal(globalThis.__py.length, 2, "an idle sidebar asks nothing");
  } finally {
    Date.now = realNow;
    globalThis.__checking = false;
    globalThis.__agentRuns = false;
  }
});

test("liveAgents: only agents of this computer, with Herdr's agent keys mapped to usage.py's names", () => {
  globalThis.__crew = [{ address: "t1", name: "Fix login" }, { address: "t2", name: "Claude Code" }, { address: "t5", name: "Codex" }, { address: "t6", name: "Codex" }];
  globalThis.__agents = [
    { address: "t1", program: { agent: true, key: "claude", name: "Claude Code" }, title: "Add login", pane: "p-t1" },
    { address: "t2", program: { agent: true, key: "claude", name: "Claude Code" }, title: "", pane: "p-t2" },
    { address: "t3", program: { agent: false, key: "shell", name: "shell" }, title: "ls", pane: "p-t3" },
    { address: "box/t4", program: { agent: true, key: "codex", name: "Codex" }, title: "Other", pane: "p-t4" },
  ];
  globalThis.__panes = [{ pane: "p-t1", cwd: "/code/web" }, { pane: "p-t2", cwd: "/code/web" }, { pane: "p-t3", cwd: "/code/web" }];
  globalThis.__terminals = [
    { address: "t5", state: "live", status: "working", program: { agent: true, key: "codex", name: "Codex" }, title: "Run tests", cwd: "/code/api" },
    { address: "t6", state: "gone", status: "working", program: { agent: true, key: "codex", name: "Codex" }, title: "Gone", cwd: "/code/api" },
  ];
  const live = liveAgents();
  assert.deepEqual(live.map((l) => [l.address, l.agent, l.label]), [["t1", "claude-code", "Claude Code"], ["t2", "claude-code", "Claude Code"], ["t5", "codex", "Codex"]]);
  assert.deepEqual(live.map((l) => [l.name, l.cwd]), [["Fix login", "/code/web"], [null, "/code/web"], [null, "/code/api"]]);
  globalThis.__agents = []; globalThis.__terminals = []; globalThis.__crew = [];
  assert.deepEqual(liveAgents(), [], "no agent runs: the sidebar's wanted() is false");
});
