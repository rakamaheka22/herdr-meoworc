import { test } from "node:test";
import assert from "node:assert/strict";
import { makeActions } from "../mods/modern-bento/actions.js";
import { formatCard, parseCard } from "../mods/modern-bento/cards-model.js";

const worker = (name, more = {}) => ({ name, folder: `/code/${name}`, agent: "claude", task: `Do ${name}`, ...more });
const planText = (...names) => formatCard({ kind: "plan", title: "Add login", from: "", created: 1, workers: names.map((n) => worker(n)), body: "Why\n" });
const question = formatCard({ kind: "question", title: "Migrate?", from: "checkout", created: 1, replies: ["Yes"], body: "" });

/** A pretend disk and Herdr. Writes check what they replace, as writeTextFile does. */
function world(text, over = {}) {
  const w = { files: { "c.md": text }, log: [], sent: [], nudges: 0, places: 0, archived: [], tabs: [] };
  w.io = {
    folder: "/v/AI Harness", now: () => 5000, running: () => w.places, isFolder: async () => true,
    agents: async () => [{ key: "claude", name: "Claude Code", run: ["claude"], installed: true }, { key: "codex", name: "Codex", run: ["codex", "--no-daemon"], installed: true }, { key: "amp", name: "Amp", run: ["amp"], installed: false }],
    read: async (name) => w.files[name] ?? null,
    write: async (name, next, expected) => {
      await null;
      if (w.files[name] !== expected) throw new Error("stale");
      w.files[name] = next; w.log.push("write");
    },
    reserve: (n) => { w.places += n; return () => { w.places -= n; }; },
    newTab: async (tab) => { w.log.push(`tab ${tab.name}`); w.tabs.push(tab); return `t${w.tabs.length}`; },
    leave: async (message) => { w.log.push("leave"); w.sent.push(message); },
    nudge: () => { w.nudges++; },
    archive: async (name) => { w.log.push("archive"); w.archived.push(name); return name; },
    ...over,
  };
  w.do = makeActions(w.io);
  w.card = { ...parseCard("c.md", text), text };
  return w;
}

test("start marks the card before opening anything, then tells the coordinator", async () => {
  const w = world(planText("web", "api"));
  assert.deepEqual(await w.do.start(w.card), { failed: [], reason: "" });
  assert.deepEqual(w.log, ["write", "tab web", "tab api", "archive", "leave"]);
  assert.deepEqual([w.nudges, w.places], [1, 0]);
  assert.equal(parseCard("c.md", w.files["c.md"]).started, 5000);
  assert.deepEqual([w.tabs[0].folder, w.tabs[0].argv, w.tabs[0].focus], ["/code/web", ["claude"], false]);
  assert.match(w.sent[0], /Add login[\s\S]*web \(t1\)[\s\S]*api \(t2\)/);
});

test("a worker is told its task, where the notes are and how to report", async () => {
  const w = world(planText("web"));
  await w.do.start(w.card);
  const { task } = w.tabs[0];
  assert.ok(task.startsWith("Do web"));
  for (const part of ["/v/AI Harness/Projects/web.md", "/v/AI Harness/Preferences.md", "'/v/AI Harness/report.sh'"]) assert.ok(task.includes(part), part);
});

test("the report command survives any vault path", async () => {
  const w = world(planText("web"), { folder: "/v/it's $HOME" });
  await w.do.start(w.card);
  assert.ok(w.tabs[0].task.includes(`sh '/v/it'\\''s $HOME/report.sh' <<'REPORT'\nweb: `), w.tabs[0].task);
  assert.match(w.tabs[0].task, /\nREPORT\n/);
});

test("two clicks open each worker once", async () => {
  const w = world(planText("web", "api"));
  const both = await Promise.allSettled([w.do.start(w.card), w.do.start(w.card)]);
  assert.deepEqual(both.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
  assert.equal(w.tabs.length, 2);
});

test("a second window clicking later opens nothing", async () => {
  const w = world(planText("web"));
  await w.do.start(w.card);
  await assert.rejects(makeActions(w.io).start(w.card), /changed/);
  assert.equal(w.tabs.length, 1);
});

const refuses = async (w, act, reason) => {
  const before = { ...w.files };
  await assert.rejects(act(), reason);
  assert.deepEqual([w.files, w.tabs, w.sent, w.archived], [before, [], [], []]);
};
test("a card that changed since it was drawn is refused", async () => {
  const w = world(planText("web")); w.files["c.md"] = planText("web", "extra");
  await refuses(w, () => w.do.start(w.card), /changed/);
  const q = world(question); q.files["c.md"] = question.replace("Migrate", "Delete");
  await refuses(q, () => q.do.answer(q.card, "Yes"), /changed/);
});
test("a card that is gone is refused", async () => {
  const w = world(planText("web")); delete w.files["c.md"];
  await refuses(w, () => w.do.start(w.card), /changed/);
});
test("a missing folder starts none of the workers", async () => {
  const w = world(planText("web", "api"), { isFolder: async (f) => f !== "/code/api" });
  await refuses(w, () => w.do.start(w.card), /\/code\/api/);
});
test("the limit starts none of the workers", async () => {
  const w = world(planText("web", "api"), { running: () => 5 });
  await refuses(w, () => w.do.start(w.card), /limit/);
});

test("one worker that cannot open is reported and the others keep going", async () => {
  const w = world(planText("web", "api"));
  const open = w.io.newTab;
  w.io.newTab = async (tab) => { if (tab.name === "web") throw new Error("no"); return open(tab); };
  assert.deepEqual(await w.do.start(w.card), { failed: ["web"], reason: "no" });
  assert.deepEqual(w.tabs.map((t) => t.name), ["api"]);
  assert.match(w.sent[0], /could not be opened: web/i);
});

test("an answer is kept, archived and sent", async () => {
  const w = world(question);
  await w.do.answer(w.card, "Yes, $(now)");
  assert.deepEqual(w.log, ["write", "archive", "leave"]);
  assert.equal(parseCard("c.md", w.files["c.md"]).answer, "Yes, $(now)");
  assert.equal(w.sent[0], 'Inbox answer to "Migrate?" (asked by checkout, Inbox/Archive/c.md): Yes, $(now)');
});

test("an answer that could not be kept for the coordinator says so", async () => {
  const w = world(question, { leave: async () => { throw new Error("disk full"); } });
  await assert.rejects(w.do.answer(w.card, "Yes"), /saved in the card.*disk full/);
});

test("two plans started together stay within the limit", async () => {
  const w = world(planText("a", "b", "c", "d"));
  w.files["d.md"] = planText("e", "f", "g", "h");
  const other = { ...parseCard("d.md", w.files["d.md"]), text: w.files["d.md"] };
  const both = await Promise.allSettled([w.do.start(w.card), w.do.start(other)]);
  assert.deepEqual(both.map((r) => r.status), ["fulfilled", "rejected"]);
  assert.match(both[1].reason.message, /limit/);
  assert.deepEqual([w.tabs.length, w.places, w.files["d.md"]], [4, 0, other.text]);
});

test("a refused start gives its places back", async () => {
  const w = world(planText("web")); w.files["c.md"] = planText("other");
  await assert.rejects(w.do.start(w.card), /changed/);
  assert.equal(w.places, 0);
});

test("a plan of which nothing opened can be started again, and says why", async () => {
  const w = world(planText("web", "api"), { newTab: async () => { throw new Error("Herdr is away"); } });
  await assert.rejects(w.do.start(w.card), /Nothing was opened.*Herdr is away/);
  assert.equal(w.files["c.md"], w.card.text);
  assert.deepEqual([w.archived, w.sent, w.places], [[], [], 0]);
});

test("an empty answer does nothing", async () => {
  const w = world(question);
  await refuses(w, () => w.do.answer(w.card, "  "), /empty/i);
});

test("dismiss opens nothing", async () => {
  const w = world(planText("web"));
  await w.do.dismiss(w.card);
  assert.deepEqual([w.tabs, w.archived], [[], ["c.md"]]);
  assert.match(w.sent[0], /dismissed/i);
});

test("each worker starts with the agent its plan names", async () => {
  const w = world(formatCard({ kind: "plan", title: "x", workers: [worker("a", { agent: "Claude Code" }), worker("b", { agent: "codex" })] }));
  await w.do.start(w.card);
  assert.deepEqual(w.tabs.map((t) => t.argv), [["claude"], ["codex", "--no-daemon"]]);
});
test("one agent that is not installed starts none of the workers", async () => {
  const w = world(formatCard({ kind: "plan", title: "x", workers: [worker("a"), worker("b", { agent: "amp" })] }));
  await refuses(w, () => w.do.start(w.card), /Amp is not installed/);
});

test("a failed save says why", async () => {
  const w = world(question, { write: async () => { throw new Error("disk full"); } });
  await refuses(w, () => w.do.answer(w.card, "Yes"), /disk full/);
  const late = world(question, { write: async () => { late.files["c.md"] = "other"; throw new Error("stale"); } });
  await assert.rejects(late.do.answer(late.card, "Yes"), /changed/);
});
test("the coordinator is told the name the card was filed under", async () => {
  const w = world(question, { archive: async () => "c-2.md" });
  await w.do.answer(w.card, "Yes");
  assert.match(w.sent[0], /Inbox\/Archive\/c-2\.md/);
  const stuck = world(question, { archive: async () => { throw new Error("no"); } });
  await stuck.do.answer(stuck.card, "Yes");
  assert.match(stuck.sent[0], /, Inbox\/c\.md\)/);
});
