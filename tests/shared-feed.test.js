// Tests shared-feed.js with a stand-in for Herdr: one load per list shared by every view, a load whose
// first view closes still landing, a second view seeing it, Load again, and a stale loading mark forgotten.
import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";

const modsDir = fileURLToPath(new URL("../mods/meoworc/", import.meta.url));
const temp = mkdtempSync(join(tmpdir(), "bento shared feed "));
copyFileSync(join(modsDir, "github-model.js"), join(temp, "github-model.js"));
const src = join(temp, "shared-feed.js");
writeFileSync(src, readFileSync(join(modsDir, "shared-feed.js"), "utf8").replace('from "herdr"', 'from "./herdr-standin.js"'));
writeFileSync(join(temp, "herdr-standin.js"), `
export const checking = () => false;
export const window = () => ({ visible: true });
`);

const { sharedFeed, SharedView } = await import(pathToFileURL(src).href);

const settle = async (n = 6) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };

/** A stand-in view: its AsyncContext, its timers, and what happens when it closes. */
function view() {
  const v = { closed: false, notified: 0, timers: [], tasks: [] };
  const ctx = {
    notify() { if (v.closed) throw new Error("the view is closed"); v.notified++; },
    spawn(body, opts) { (v.owners ??= []).push(opts); v.tasks.push({ opts, body }); return { cancel() {}, is_done: () => false }; },
    timer: {
      after(ms, fn) { v.timers.push({ ms, fn, once: true }); },
      every(ms, fn) { v.timers.push({ ms, fn, once: false }); },
    },
  };
  // Run the tasks a live view spawned; a task owned by the view (no owner: null) does not continue after it closes.
  const runTasks = async () => {
    for (const task of v.tasks.splice(0)) {
      const free = { notify() { if (v.closed && !(task.opts && task.opts.owner === null)) throw new Error("closed"); v.notified++; } };
      task.promise = Promise.resolve().then(() => task.body(free));
      task.promise.catch(() => {});
    }
    await settle();
  };
  const fire = async (ms) => {
    for (const t of [...v.timers]) {
      if (t.ms <= ms) { if (t.once) v.timers.splice(v.timers.indexOf(t), 1); t.fn(ctx); }
    }
    await runTasks();
  };
  return { v, ctx, fire, runTasks, close() { v.closed = true; } };
}

test("a load started by a view that closes still lands, and a second view sees it without loading again", async () => {
  let resolveLoad;
  const loads = [];
  const feed = sharedFeed("closes", () => { loads.push(1); return new Promise((r) => { resolveLoad = r; }); });
  const a = view(), b = view();
  new SharedView(a.ctx, feed);
  const vb = new SharedView(b.ctx, feed);
  await a.fire(500); // a's first look starts the one load
  assert.equal(loads.length, 1);
  assert.equal(feed.state.loading, true);
  assert.equal(a.v.owners[0]?.owner, null, "the load is not owned by the copy that asked");
  const toldAtStart = a.v.notified;
  a.close(); // the view that asked closes while the load is in flight
  resolveLoad({ lists: { review: { items: ["one"] } }, problem: null });
  await a.runTasks();
  await settle();
  assert.equal(feed.state.loading, false, "the answer landed although its view closed");
  assert.deepEqual(feed.state.lists, { review: { items: ["one"] } });
  assert.equal(a.v.notified, toldAtStart, "the closed copy was told nothing after it closed");
  // The second view sees the answer on its own check timer, with no second load.
  await b.fire(500);
  assert.equal(loads.length, 1, "no second load");
  assert.deepEqual(vb.state.lists, { review: { items: ["one"] } });
  assert.ok(b.v.notified >= 1, "the second view redrew");
});

test("Load again asks for a new load, and the other view redraws on its 2 s check", async () => {
  let n = 0;
  const answers = [{ lists: { review: { items: ["first"] } }, problem: null }, { lists: { review: { items: ["again"] } }, problem: null }];
  const loads = [];
  const feed = sharedFeed("again", async () => { loads.push(1); return answers[n++]; });
  const a = view(), b = view();
  const va = new SharedView(a.ctx, feed);
  new SharedView(b.ctx, feed);
  const check = b.v.timers.find((t) => !t.once);
  assert.ok(check && check.ms <= 2_000, `a view checks the shared version at least every 2 s (got ${check?.ms})`);
  await a.fire(500);
  assert.equal(loads.length, 1);
  assert.deepEqual(feed.state.lists, { review: { items: ["first"] } });
  await b.fire(500);
  b.v.notified = 0;
  va.refresh(a.ctx); // the person pressed Load again, though the last load was a moment ago
  await a.runTasks();
  await settle();
  assert.equal(loads.length, 2, "Load again started another load");
  assert.deepEqual(feed.state.lists, { review: { items: ["again"] } });
  await b.fire(2_000); // b's own check, no calls
  assert.equal(loads.length, 2, "the check asked nothing");
  assert.equal(b.v.notified, 1, "b redrew when the lists changed");
});

test("a load that never answers is forgotten after the time limit, and its late answer is ignored", async () => {
  const realNow = Date.now;
  let now = 1_000_000_000;
  Date.now = () => now;
  try {
    const waiting = [];
    const loads = [];
    const feed = sharedFeed("stale", () => { loads.push(1); return new Promise((r) => waiting.push(r)); });
    const a = view(), b = view();
    new SharedView(a.ctx, feed);
    const vb = new SharedView(b.ctx, feed);
    await a.fire(500); // the first load starts and never answers
    assert.equal(loads.length, 1);
    assert.equal(feed.state.loading, true);
    now += 5_000;
    await b.fire(500); // not due: no second load yet
    assert.equal(loads.length, 1);
    now += 200_000; // well past any load
    vb.refresh(b.ctx); // Load again
    await b.runTasks();
    assert.equal(loads.length, 2, "the stale loading mark is forgotten and a new load starts");
    waiting[1]({ lists: { review: { items: ["fresh"] } }, problem: null });
    await settle();
    assert.equal(feed.state.loading, false);
    assert.deepEqual(feed.state.lists, { review: { items: ["fresh"] } });
    waiting[0]({ lists: { review: { items: ["old"] } }, problem: null }); // the abandoned load answers late
    await settle();
    assert.deepEqual(feed.state.lists, { review: { items: ["fresh"] } }, "the old answer is ignored");
  } finally {
    Date.now = realNow;
  }
});

test("a refresh while a load is already running starts no second load and leaves the wait where it was", async () => {
  const realNow = Date.now;
  let now = 3_000_000_000;
  Date.now = () => now;
  try {
    const waiting = [], loads = [];
    const feed = sharedFeed("busy", () => { loads.push(now); return new Promise((r) => waiting.push(r)); });
    const a = view(), b = view();
    const va = new SharedView(a.ctx, feed);
    new SharedView(b.ctx, feed);
    await a.fire(500);
    assert.equal(loads.length, 1);
    const tried = feed.lookState.tried;
    now += 20_000;
    va.refresh(a.ctx); // Load again while that load is still running
    await a.runTasks();
    assert.equal(loads.length, 1, "no second load");
    assert.equal(feed.lookState.tried, tried, "the wait is not moved to the click");
    waiting[0]({ lists: { review: { items: ["one"] } }, problem: null });
    await settle();
    assert.equal(feed.state.loading, false);
    // The next scheduled load is five minutes after the first load started, not after the refresh click.
    now = tried + 299_999;
    await b.fire(2_000);
    assert.equal(loads.length, 1, "still waiting 4m59.999s after the first load");
    now = tried + 300_000;
    await b.fire(2_000);
    assert.equal(loads.length, 2, "five minutes after the first load it asks again");
  } finally { Date.now = realNow; }
});
