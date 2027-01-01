import { test } from "node:test";
import assert from "node:assert/strict";
import { withoutLead, covered, ownPage, Typing, coordinatorPlan, openStep, localSpace, mailStep,
  counts, snapshot, record, today, dots, workerRows, agentOrder, pageStep, stamp, helpers, workers, taskText, ago, byUrgency,
  foldedIds, visibleRows, spaceCounts,
  shortcut, shortFolder, inkOn,
} from "../mods/meoworc/model.js";

const at = (h, d = 10) => new Date(2027, 0, d, h).getTime();
const a = (address, status, since = 1) => ({ address, status, since, tab: "t-" + address });
const zeros = Array(12).fill(0);

test("counts blocked as needs and done as idle", () =>
  assert.deepEqual(counts([a("1", "working"), a("2", "blocked"), a("3", "done"), a("4", "idle")]),
    { total: 4, working: 1, needs: 1, idle: 2 }));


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
  // Every tab stays open and every agent keeps running throughout.
  const tabs = [...new Set(seen.map((x) => x[1]).filter(Boolean))], agentTabs = [...new Set(seen.map((x) => x[2]).filter(Boolean))];
  for (const [page, tab, agentTab] of seen) {
    const r = pageStep(state, { page, tab, agentTab, agentTabs, tabs });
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
  // On Windows Herdr's home may hold backslashes while a folder has forward slashes: the home is still shortened.
  assert.equal(shortFolder("C:/Users/mia/code/api", "C:\\Users\\mia"), "~/code/api");
  assert.equal(shortFolder("C:\\Users\\mia", "C:\\Users\\mia"), "~");
  assert.equal(shortFolder("/home/me/code", "/home/me"), "~/code", "elsewhere unchanged");
});

test("inkOn picks the readable ink for a program's background", () => {
  assert.equal(inkOn("#ffffff"), "dark");
  assert.equal(inkOn("#D4EE5B"), "dark");
  assert.equal(inkOn("#002b36"), "light");
  assert.equal(inkOn("#0000ff"), "light");
});

// Terminals without a pane: helpers an agent started, or ones sent to the background.
const term = (address, parent, more = {}) => ({ address, parent, state: "live", status: null, status_ms: null, name: null, program: { name: "Pi", icon: "pi.svg", tint: true }, ...more });

test("helpers finds what has no pane, under the tab of the agent that started it", () => {
  const own = [{ terminal: "t1", tab: "A" }];
  const out = helpers([
    term("t1", null, { status: "working" }),
    term("t2", "t1", { status: "error", status_ms: 5, name: "tests" }),
    term("t3", "t2"),
    term("t4", "t1", { state: "exited", status: "blocked" }),
    term("t5", null, { status: "done" }),
    term("t6", null),
  ], own);
  assert.deepEqual(out.map((h) => [h.address, h.name, h.status, h.since, h.tab, h.depth]), [
    ["t2", "tests", "blocked", 5, "A", 1],
    ["t3", "Pi", null, null, "A", 2],
    ["t5", "Pi", "idle", null, null, 0],
  ]);
});

test("a helper that never changed status is timed from its start", () => {
  const [h] = helpers([term("t2", "t1", { status: "working", created_ms: 7 })], [{ terminal: "t1", tab: "A" }]);
  assert.equal(h.since, 7);
});

test("helpers survives terminals that name each other as parent", () => {
  assert.deepEqual(helpers([term("a", "b"), term("b", "a")], []), []);
});

test("workerRows puts helpers under their tab and the rest in the background", () => {
  const extra = [{ address: "t2", tab: "A", depth: 1, name: "x" }, { address: "t9", tab: null, depth: 0, name: "y" }];
  const rows = workerRows([{ id: "s", name: "s", active: true, machine: null, tabs: [
    { id: "A", name: "a", named: true, active: true, status: null }, { id: "B", name: "b", named: true, active: false, status: null }] }], [], [{ name: null }], extra);
  assert.deepEqual(rows.map((r) => [r.kind, r.name]),
    [["space", "s"], ["tab", "a"], ["helper", "x"], ["tab", "b"], ["machine", "In the background"], ["helper", "y"]]);
});

test("taskText keeps what the agent says it is doing and drops the rest", () => {
  assert.equal(taskText("✳ Fix the login test", ["Claude Code"]), "Fix the login test");
  assert.equal(taskText("⠐ Fix the login test", []), "Fix the login test");
  assert.equal(taskText("✳ claude code", ["Claude Code"]), null);
  for (const t of ["", null, undefined, "✳ ", "~/code/api", "/Users/me", "me@mac:~/code", "t1a"]) assert.equal(taskText(t, ["t1a"]), null, String(t));
  assert.equal(taskText("Перевести текст", []), "Перевести текст");
});

test("ago is short, and empty when the time is unknown", () => {
  const now = 1e12, min = 60e3;
  assert.deepEqual([0, 59e3, min, 59 * min, 60 * min, 47 * 60 * min, 48 * 60 * min].map((d) => ago(now - d, now)), ["now", "now", "1m", "59m", "1h", "47h", "2d"]);
  assert.equal(ago(now + 5000, now), "now"); // another machine's clock runs ahead
  assert.equal(ago(null, now), "");
});

const pi = { name: "Pi", icon: "pi.svg", tint: true };
const crewSpaces = [{ id: "s", name: "api", active: true, machine: "vps", tabs: [
  { id: "A", name: "1", named: false, active: true, status: "blocked" }, { id: "B", name: "login", named: true, active: false, status: "idle" }, { id: "C", name: "3", named: false, active: false, status: null }] }];
const crewPanes = [
  { pane: "p1", terminal: "t1", tab: "A", cwd: "/a", status: "working", program: pi, title: "one" }, { pane: "p2", terminal: "t2", tab: "A", cwd: "/b", status: "blocked", program: pi, title: "two" },
  { pane: "p3", terminal: "t3", tab: "B", cwd: "/a", status: "idle", program: pi, title: "" }, { pane: "p4", terminal: "t4", tab: "C", cwd: "/a", status: null, program: { name: "zsh" }, title: "" }];
const crewAgents = [
  { address: "t1", pane: "p1", tab: "A", status: "working", since: 1, program: pi, title: "one", pane_name: null },
  { address: "t2", pane: "p2", tab: "A", status: "blocked", since: 2, program: pi, title: "two", pane_name: "db" },
  { address: "t3", pane: "p3", tab: "B", status: "idle", since: null, program: pi, title: "", pane_name: null }];

test("workers says who, where, since when and on what", () => {
  const [one, two, three] = workers(crewAgents, crewPanes, crewSpaces);
  assert.deepEqual([one.address, one.name, one.task, one.since, one.cwd, one.machine], ["t1", "Pi", "one", 1, "/a", "vps"]);
  assert.equal(two.name, "db");
  assert.deepEqual([three.name, three.task], ["login", null]);
});

test("workerRows gives every agent its own details, also two in one tab", () => {
  const rows = workerRows(crewSpaces, crewPanes, [{ name: null }], [], workers(crewAgents, crewPanes, crewSpaces)).slice(1);
  assert.deepEqual(rows.map((r) => [r.kind, r.name, r.address, r.status, r.task]), [
    ["tab", "db", "t2", "blocked", "two"], ["agent", "Pi", "t1", "working", "one"],
    ["tab", "login", "t3", "idle", null], ["tab", "zsh", null, null, null]]);
});

test("byUrgency lists who needs you first and plain terminals last", () => {
  const rows = ["idle", null, "working", "blocked", "done"].map((status, id) => ({ kind: "tab", id, status }));
  assert.deepEqual(byUrgency([{ kind: "space" }, ...rows]).map((r) => r.status), ["blocked", "done", "working", "idle", null]);
});

// [tab, agentTab, every tab with an agent, every tab]
function onBoard(...sightings) {
  let state = null; const opened = [];
  for (const [tab, agentTab, agentTabs, tabs] of sightings) {
    const r = pageStep(state, { page: "board", tab, agentTab, agentTabs, tabs });
    state = r.state; if (r.open) opened.push(r.open);
  }
  return opened;
}

test("the Board stays when its tab closes and Herdr moves on", () => {
  assert.deepEqual(onBoard(["a", "a", ["a", "b"], ["a", "b"]], ["b", "b", ["b"], ["b"]]), []);
});
test("the Board stays when its agent exits, at once or a moment later", () => {
  assert.deepEqual(onBoard(["a", "a", ["a", "b"], ["a", "b"]], ["b", "b", ["b"], ["a", "b"]]), []);
  assert.deepEqual(onBoard(["a", "a", ["a", "b"], ["a", "b"]], ["a", "b", ["b"], ["a", "b"]], ["b", "b", ["b"], ["a", "b"]]), []);
});
test("the Board stays when the first agent starts in another tab", () => {
  assert.deepEqual(onBoard(["a", null, [], ["a", "b"]], ["b", "b", ["b"], ["a", "b"]]), []);
  assert.deepEqual(onBoard(["a", null, [], ["a", "b"]], ["a", "b", ["b"], ["a", "b"]], ["b", "b", ["b"], ["a", "b"]]), []);
});
test("a choice still opens Work while agents come and go", () => {
  const all = ["a", "b", "c"];
  assert.deepEqual(onBoard(["a", "a", ["a", "b"], all], ["b", "b", ["a", "b"], all]), ["b"]);
  assert.deepEqual(onBoard(["a", "a", ["a", "b"], all], ["b", "b", ["b"], all], ["c", "b", ["b"], all]), ["c"]);
  assert.deepEqual(onBoard(["a", null, [], all], ["c", null, [], all]), ["c"]);
});

test("the Inbox follows a chosen tab too, and switching between it and the Board opens nothing", () => {
  const all = { agentTabs: ["a", "b"], tabs: ["a", "b"] };
  const go = (...seen) => { let state = null; return seen.map(([page, tab, agentTab]) => { const r = pageStep(state, { page, tab, agentTab, ...all }); state = r.state; return r.open; }); };
  assert.deepEqual(go(["inbox", "a", "a"], ["inbox", "b", "a"]), [null, "b"]);
  assert.deepEqual(go(["board", "a", "b"], ["inbox", "a", "b"], ["board", "a", "b"], ["board", "b", "b"]), [null, null, null, null]);
});

test("the coordinator is nudged once it is free, not over and over", () => {
  let state = null;
  const at = (now, files, status) => { const r = mailStep(state, { now, files, status }); state = r.state; return r.nudge; };
  assert.equal(at(0, ["a"], "blocked"), false);
  assert.equal(at(60_000, ["a"], "blocked"), false);
  assert.equal(at(61_000, ["a"], "idle"), true);
  assert.equal(at(66_000, ["a"], "idle"), false); // it was told
  assert.equal(at(400_000, ["a"], "done"), true); // still there: once more
  assert.equal(at(401_000, [], "idle"), false);
  assert.equal(at(402_000, ["b"], "idle"), false); // the sender nudges first
  assert.equal(at(420_000, ["b"], "working"), false); // it may be reading them now
  assert.equal(at(425_000, ["b"], null), false); // not running
  assert.equal(at(430_000, ["b"], "idle"), true);
});

test("new work opens in a space on this computer", () => {
  const s = (id, machine, active = false) => ({ id, machine, active });
  assert.equal(localSpace([s("a", null), s("b", null, true)]), "b");
  assert.equal(localSpace([s("a", "server", true), s("b", null)]), "b");
  assert.equal(localSpace([s("a", "server", true)]), null);
  assert.equal(localSpace([]), null);
});

test("the coordinator is shown while its program runs, and continues only a conversation it had", () => {
  const h = { coordinator: "t1", talked: true, seen: true };
  assert.deepEqual(coordinatorPlan(h, { shell: false }), { show: true, again: true }); // a trust prompt, however old
  assert.deepEqual(coordinatorPlan(h, { shell: true }), { show: false, again: true });
  assert.deepEqual(coordinatorPlan(h, null), { show: false, again: true });
  assert.equal(coordinatorPlan({ ...h, talked: false }, null).again, false); // closed before a word was said
  assert.equal(coordinatorPlan({ ...h, seen: false }, null).again, false); // the last start ended at once
  assert.deepEqual(coordinatorPlan({}, null), { show: false, again: false });
});

test("every page but Work is the mod's own, and all follow a new tab alike", () => {
  for (const p of ["board", "inbox", "pr", "issue", "kanban", "stats"]) {
    assert.equal(ownPage(p), true, p);
    const at = (state, tab) => pageStep(state, { page: p, tab, agentTab: "a", agentTabs: ["a"], tabs: ["a", "b"] });
    const first = at(null, "a");
    assert.equal(first.open, null, p);
    assert.equal(at(first.state, "b").open, "b", p);
  }
  for (const p of ["work", null, undefined]) assert.equal(ownPage(p), false);
});

test("a text box that is not drawn any more does not hold the keyboard", () => {
  const t = new Typing();
  t.begin(); t.drawn(); t.focused = true; assert.equal(t.on(), true);
  t.begin(); t.drawn(); assert.equal(t.on(), true); // drawn again: still typing
  t.begin(); assert.equal(t.on(), false); // gone, without a blur event
  t.begin(); t.drawn(); assert.equal(t.on(), false); // back, but nobody chose it
  t.begin(); t.take(); assert.equal(t.on(), true); // a box about to be drawn, already focused
  t.leave(); assert.equal(t.on(), false); // its page was left
});
test("a notification does not count as an open window: it never has the keyboard", () => {
  assert.equal(covered({ overlays: [], floats: {} }), false);
  assert.equal(covered({ overlays: ["toast"] }), false);
  assert.equal(covered({ overlays: ["toast", "prompt"], floats: {} }), true);
  assert.equal(covered({ overlays: [], floats: { a: 1 } }), true);
});
test("the coordinator's own row leaves the list, with a heading that has nothing else under it", () => {
  const space = (id) => ({ kind: "space", id }), tab = (address) => ({ kind: "tab", address });
  assert.deepEqual(withoutLead([space(1), tab("t1"), space(2), tab("t2"), { kind: "tab" }], "t1"), [space(2), tab("t2"), { kind: "tab" }]);
  assert.deepEqual(withoutLead([space(1), tab("t1"), tab("t3")], "t1"), [space(1), tab("t3")]);
  const all = [{ kind: "machine" }, space(1), space(2), tab("t2")];
  assert.deepEqual(withoutLead(all, undefined), all); // an empty space of the person's own stays
});

test("the coordinator has its name in every list, whatever its tab was called", () => {
  const pane = { pane: "p1", tab: "b1", terminal: "t1", cwd: "/notes" };
  const agent = { address: "t1", tab: "b1", pane: "p1", status: "idle", since: 1, title: "Plan the week", program: { name: "Claude Code" } };
  const spaces = [{ id: "s1", name: "Coordinator", tabs: [{ id: "b1", name: "Coordinator", named: true, status: "idle" }] }];
  const names = (lead) => workerRows(spaces, [pane], [], [], workers([agent], [pane], spaces, lead)).filter((r) => r.kind === "tab").map((r) => [r.name, r.place, r.task]);
  assert.deepEqual(names("t1"), [["C.A.T", "", "Plan the week"]]);
  assert.deepEqual(names(null), [["Coordinator", "Coordinator", "Plan the week"]]);
});

test("a time stamp has the day and time, and the year when it is another", () => {
  const now = new Date(2026, 11, 30, 9).getTime();
  assert.equal(stamp(new Date(2026, 11, 29, 14, 5).getTime(), now), "29 Dec, 14:05");
  assert.equal(stamp(new Date(2025, 0, 2, 3, 4).getTime(), now), "2 Jan 2025, 03:04");
  assert.equal(stamp(0, now), "");
});

test("only Claude Code continues an earlier conversation, and only the one it ran", () => {
  const h = { coordinator: "t1", talked: true, seen: true };
  assert.equal(coordinatorPlan(h, null).again, true); // a 1.0.0 state has no agent: it was Claude
  assert.equal(coordinatorPlan({ ...h, agent: "claude" }, null).again, true);
  assert.equal(coordinatorPlan({ ...h, agent: "codex" }, null, "codex").again, false); // the new agent never continues
  assert.equal(coordinatorPlan(h, null, "codex").again, false);
  assert.equal(coordinatorPlan({ ...h, agent: "codex" }, null).again, false);
  // Claude -> Codex (talked) -> Claude: the talk was cleared, so Claude starts fresh too
  assert.equal(coordinatorPlan({ ...h, agent: "codex", talked: false, seen: false }, null, "claude").again, false);
  assert.equal(coordinatorPlan({ ...h, agent: "claude", met: true }, null, "claude").again, true);
});


const AGENTS = [
  { key: "claude", name: "Claude Code", run: ["claude"], installed: true },
  { key: "codex", name: "Codex", run: ["codex", "--no-daemon"], installed: true },
  { key: "amp", name: "Amp", run: ["amp"], installed: false },
];
test("a running C.A.T is focused first, without looking for agents", () => {
  assert.deepEqual(openStep({ h: {}, program: null, running: true, saved: {}, known: null }), { act: "focus" });
  assert.deepEqual(openStep({ h: {}, program: { shell: false }, running: false, saved: {}, known: null }), { act: "focus" });
});
test("when C.A.T must start, agents that cannot be read are not the same as none installed", () => {
  assert.deepEqual(openStep({ h: {}, program: null, running: false, saved: {}, known: null }), { act: "fail", problem: "agents" });
  assert.deepEqual(openStep({ h: {}, program: { shell: true }, running: false, saved: {}, known: null }), { act: "fail", problem: "agents" });
  const none = AGENTS.map((a) => ({ ...a, installed: false }));
  assert.deepEqual(openStep({ h: {}, program: null, running: false, saved: {}, known: none }), { act: "install" });
});
test("starting C.A.T uses the chosen agent and knows whether Claude may continue", () => {
  const h = { talked: true, seen: true };
  const step = openStep({ h, program: null, running: false, saved: {}, known: AGENTS });
  assert.deepEqual(step, { act: "start", lead: { key: "claude", name: "Claude Code", installed: true }, again: true });
  const codex = openStep({ h, program: null, running: false, saved: { lead: "codex" }, known: AGENTS });
  assert.deepEqual([codex.act, codex.lead.key, codex.again], ["start", "codex", false]);
});

test("folded spaces: only ids still there, kept in order, and their rows hidden under their heading", () => {
  const spaces = [{ id: "a" }, { id: "b" }, { id: "c" }];
  assert.deepEqual(foldedIds(undefined, spaces), [], "first time: all open");
  assert.deepEqual(foldedIds(["c", "gone", "a", "c"], spaces), ["c", "a"]);
  assert.deepEqual(foldedIds("x", spaces), []);
  const rows = [
    { kind: "space", id: "a", name: "A" }, { kind: "tab", id: "t1", status: "blocked", active: false }, { kind: "agent", id: "t2", status: "working" },
    { kind: "space", id: "b", name: "B" }, { kind: "tab", id: "t3", status: "working", active: true }, { kind: "helper", id: "h1" },
    { kind: "space", id: "c", name: "C" }, { kind: "tab", id: "t4", status: null, active: false },
  ];
  assert.deepEqual(visibleRows(rows, []).map((r) => r.id), ["a", "t1", "t2", "b", "t3", "h1", "c", "t4"], "all open: every row");
  assert.deepEqual(visibleRows(rows, ["b"]).map((r) => r.id), ["a", "t1", "t2", "b", "c", "t4"], "folded: its heading stays, its rows go");
  assert.deepEqual(visibleRows(rows, ["a", "c"]).map((r) => r.id), ["a", "b", "t3", "h1", "c"]);
  const counts = spaceCounts(rows);
  assert.deepEqual(counts.get("a"), { workers: 2, needs: true, open: false });
  assert.deepEqual(counts.get("b"), { workers: 2, needs: false, open: true });
  assert.deepEqual(counts.get("c"), { workers: 1, needs: false, open: false });
});
