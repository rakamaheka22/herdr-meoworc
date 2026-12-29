import { test } from "node:test";
import assert from "node:assert/strict";
import {
  counts, longestWaiting, snapshot, record, today, dots, workerRows, agentOrder, pageStep, bubbles,
  shortcut, shortFolder, inkOn,
} from "../mods/modern-bento/model.js";

const at = (h, d = 10) => new Date(2027, 0, d, h).getTime();
const a = (address, status, since = 1) => ({ address, status, since, tab: "t-" + address });
const zeros = Array(12).fill(0);

test("counts blocked as needs and done as idle", () =>
  assert.deepEqual(counts([a("1", "working"), a("2", "blocked"), a("3", "done"), a("4", "idle")]),
    { total: 4, working: 1, needs: 1, idle: 2 }));

test("longest waiting ranks unknown times last", () => {
  assert.equal(longestWaiting([a("1", "blocked", null), a("2", "blocked", 9), a("3", "blocked", 5), a("4", "working", 1)]), "3");
  assert.equal(longestWaiting([a("1", "blocked", null)]), "1");
  assert.equal(longestWaiting([]), null);
});

test("snapshot maps address to status", () =>
  assert.deepEqual(snapshot([a("1", "working"), a("vps/2", "idle")]), { 1: "working", "vps/2": "idle" }));

test("working to done is one finish and one activity", () => {
  const h = record({}, { x: "working" }, { x: "done" }, at(13));
  assert.equal(today(h, at(14)).finished, 1);
  assert.equal(today(h, at(14)).buckets[6], 1);
});

test("being blocked is activity but not a finish", () => {
  const t = today(record({}, { x: "working" }, { x: "blocked" }, at(13)), at(13));
  assert.equal(t.finished, 0);
  assert.equal(t.buckets[6], 1);
});

test("looking at a finished agent records nothing", () => {
  const h = {};
  assert.equal(record(h, { x: "done" }, { x: "idle" }, at(13)), h);
});

test("new and vanished agents record nothing", () => {
  const h = {};
  assert.equal(record(h, { x: "working" }, { y: "working" }, at(13)), h);
});

test("starts from zero after midnight", () => {
  const h = record({}, { x: "working" }, { x: "idle" }, at(23, 10));
  assert.equal(today(h, at(0, 11)).finished, 0);
});

test("keeps 14 days including today", () => {
  let h = {};
  for (let d = 1; d <= 20; d++) h = record(h, { x: "working" }, { x: "done" }, at(9, d));
  assert.equal(Object.keys(h).length, 14);
  assert.ok(h["2027-01-07"] && !h["2027-01-06"]);
});

test("malformed history reads as zero and can be recorded over", () => {
  for (const bad of [undefined, null, "x", [], { "2027-01-10": { finished: "a", buckets: [1] } }]) {
    assert.deepEqual(today(bad, at(9)), { finished: 0, buckets: zeros });
    assert.equal(today(record(bad, { x: "working" }, { x: "done" }, at(9)), at(9)).finished, 1);
  }
});

test("dots are exact up to 7, then scaled, and never hide activity", () => {
  assert.deepEqual(dots([0, 1, 7, ...Array(9).fill(0)]).slice(0, 3), [0, 1, 7]);
  assert.deepEqual(dots([1, 70, ...Array(10).fill(0)]).slice(0, 2), [1, 7]);
});

const program = (name) => ({ name, icon: `icons/${name}.svg`, tint: true });
const tab = (id, extra = {}) => ({ id, name: id, named: true, active: false, status: null, settled: false, ...extra });
const pane = (tabId, extra = {}) => ({ tab: tabId, status: null, title: "", name: null, program: program("shell"), ...extra });

test("every tab gets a row, shells and settled tabs included", () => {
  const rows = workerRows(
    [{ id: "s1", name: "web", machine: null, tabs: [tab("a", { status: "working" }), tab("b", { settled: true })] }],
    [pane("a", { status: "working", program: program("claude") }), pane("b")],
    [{ name: null }]);
  assert.deepEqual(rows.map((r) => [r.kind, r.id]), [["space", "s1"], ["tab", "a"], ["tab", "b"]]);
  assert.equal(rows[1].icon, "icons/claude.svg");
  assert.equal(rows[2].icon, "icons/shell.svg");
});

test("a tab's icon comes from the pane its status is about", () => {
  const [, row] = workerRows([{ id: "s", name: "s", machine: null, tabs: [tab("a", { status: "blocked" })] }],
    [pane("a"), pane("a", { status: "blocked", program: program("codex") })], []);
  assert.equal(row.icon, "icons/codex.svg");
});

test("an unnamed tab is called after its program's title, not its number", () => {
  const rows = workerRows([{ id: "s", name: "s", machine: null, tabs: [
    tab("a", { name: "1", named: false }), tab("b", { name: "2", named: false }), tab("c", { name: "3", named: false })] }],
    [pane("a", { title: "Fix login" }), pane("b")], []);
  assert.deepEqual(rows.slice(1).map((r) => r.name), ["Fix login", "shell", "3"]);
});

test("a title that is only the terminal's address is not a name", () => {
  const [, row] = workerRows([{ id: "s", name: "s", machine: null, tabs: [tab("a", { name: "1", named: false })] }],
    [pane("a", { title: "t7", terminal: "t7" })], []);
  assert.equal(row.name, "shell");
});

test("machine rows appear only with two or more machines", () => {
  const spaces = [{ id: "s1", name: "x", machine: null, tabs: [] }, { id: "v/s2", name: "y", machine: "vps", tabs: [] }];
  assert.deepEqual(workerRows([spaces[0]], [], [{ name: null }]).map((r) => r.kind), ["space"]);
  assert.deepEqual(workerRows(spaces, [], [{ name: null }, { name: "vps" }]).map((r) => r.name),
    ["This computer", "x", "vps", "y"]);
});

test("agentOrder follows row order, two agents in one tab included", () => {
  const rows = [{ kind: "space", id: "s" }, { kind: "tab", id: "t2" }, { kind: "tab", id: "t1" }];
  const agents = [{ address: "1", tab: "t1" }, { address: "2", tab: "t2" }, { address: "3", tab: "t2" }];
  assert.deepEqual(agentOrder(rows, agents), ["2", "3", "1"]);
});

// Feeds a sequence of sightings through pageStep; returns which tabs it opened.
const walk = (...seen) => {
  let state, opened = [];
  for (const [page, tab, agentTab] of seen) {
    const r = pageStep(state, { page, tab, agentTab });
    state = r.state;
    opened.push(r.open);
  }
  return opened;
};

test("starting on the Board stays there", () => assert.deepEqual(walk(["board", "a", "a"]), [null]));
test("a new tab on the Board opens it", () =>
  assert.deepEqual(walk(["board", "a", "a"], ["board", "b", "b"]), [null, "b"]));
test("Herdr moving to the agent on arrival stays on the Board", () =>
  assert.deepEqual(walk(["work", "shell", "a"], ["board", "shell", "a"], ["board", "a", "a"]), [null, null, null]));
test("the arrival move is forgiven only once", () =>
  assert.deepEqual(walk(["board", "shell", "a"], ["board", "a", "a"], ["board", "shell", "a"]), [null, null, "shell"]));
test("a different tab right after arrival still opens", () =>
  assert.deepEqual(walk(["board", "shell", "a"], ["board", "b", "b"]), [null, "b"]));
test("tab changes on Work open nothing", () =>
  assert.deepEqual(walk(["work", "a", "a"], ["work", "b", "b"]), [null, null]));
test("closing the last tab opens nothing", () =>
  assert.deepEqual(walk(["board", "a", "a"], ["board", null, null]), [null, null]));

test("bubbles skips zero counts, stays inside the box, and the largest count is the largest", () => {
  assert.deepEqual(bubbles({ total: 0, working: 0, needs: 0, idle: 0 }, 300, 200), []);
  for (const [w, h] of [[300, 220], [180, 120], [500, 160]]) {
    const list = bubbles({ total: 8, working: 5, needs: 1, idle: 2 }, w, h);
    assert.deepEqual(list.map((b) => b.kind), ["working", "idle", "needs"]);
    for (const b of list) {
      assert.ok(b.x - b.r > -0.01 && b.x + b.r < w + 0.01 && b.y - b.r > -0.01 && b.y + b.r < h + 0.01, JSON.stringify([w, h, b]));
    }
    assert.ok(list[0].r > list[1].r && list[1].r > list[2].r);
  }
  assert.deepEqual(bubbles({ total: 2, working: 0, needs: 0, idle: 2 }, 300, 200).map((b) => b.kind), ["idle"]);
});

test("shortcut shows the first binding the way the platform writes it", () => {
  assert.equal(shortcut("shift-cmd-p", true), "⇧⌘P");
  assert.equal(shortcut("cmd-shift-p", true), "⇧⌘P");
  assert.equal(shortcut("ctrl-shift-p ctrl-k", false), "Ctrl+Shift+P");
  assert.equal(shortcut(undefined, true), "");
});

test("shortFolder shortens only the home folder itself", () => {
  assert.equal(shortFolder("/home/me", "/home/me"), "~");
  assert.equal(shortFolder("/home/me/code/api", "/home/me"), "~/code/api");
  assert.equal(shortFolder("/home/mercy", "/home/me"), "/home/mercy");
  assert.equal(shortFolder(null, "/home/me"), "");
});

test("inkOn picks the readable ink for a program's background", () => {
  assert.equal(inkOn("#ffffff"), "dark");
  assert.equal(inkOn("#D4EE5B"), "dark");
  assert.equal(inkOn("#002b36"), "light");
  assert.equal(inkOn("#0000ff"), "light");
});

test("no bubble covers another's number, even when all are equal", () => {
  for (const c of [[1, 1, 1], [5, 1, 5], [1, 5, 1], [2, 9, 9], [9, 1, 1]]) {
    const list = bubbles({ total: 1, working: c[0], needs: c[1], idle: c[2] }, 360, 400);
    list.forEach((under, i) => list.slice(i + 1).forEach((over) => {
      const apart = Math.hypot(under.x - over.x, under.y - over.y);
      assert.ok(apart >= over.r + under.r * 0.45, `${c}: ${over.kind} over ${under.kind}`);
    }));
  }
});

test("neighbouring bubbles overlap slightly whatever their sizes", () => {
  for (const c of [[3, 1, 1], [1, 1, 1], [9, 1, 4], [0, 1, 6], [4, 1, 0]]) {
    const list = bubbles({ total: 1, working: c[0], needs: c[1], idle: c[2] }, 360, 300);
    list.forEach((a, i) => list.slice(i + 1).forEach((b) => {
      assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < a.r + b.r, `${c}: ${a.kind} and ${b.kind}`);
    }));
  }
});
