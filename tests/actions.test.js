import { test } from "node:test";
import assert from "node:assert/strict";
import { makeActions } from "../mods/modern-bento/actions.js";
import { formatCard, parseCard } from "../mods/modern-bento/cards-model.js";

const worker = (name, more = {}) => ({ name, folder: `/code/${name}`, agent: "claude", task: `Do ${name}`, ...more });
const planText = (...names) => formatCard({ kind: "plan", title: "Add login", from: "", created: 1, workers: names.map((n) => worker(n)), body: "Why\n" });
const question = formatCard({ kind: "question", title: "Migrate?", from: "checkout", created: 1, replies: ["Yes"], body: "" });

/** A pretend disk and Herdr. Writes check what they replace, as writeTextFile does. */
function world(text, over = {}) {
  const w = { files: { "c.md": text }, log: [], sent: [], left: [], archived: [], tabs: [] };
  w.io = {
    folder: "/v/AI Harness", now: () => 5000, running: () => 0, isFolder: async () => true,
    read: async (name) => w.files[name] ?? null,
    write: async (name, next, expected) => {
      await null;
      if (w.files[name] !== expected) throw new Error("stale");
      w.files[name] = next; w.log.push("write");
    },
    newTab: async (tab) => { w.log.push(`tab ${tab.name}`); w.tabs.push(tab); return `t${w.tabs.length}`; },
    send: async (message) => { w.log.push("send"); w.sent.push(message); },
    leave: async (message) => { w.left.push(message); },
    archive: async (name) => { w.log.push("archive"); w.archived.push(name); },
    ...over,
  };
  w.do = makeActions(w.io);
  w.card = { ...parseCard("c.md", text), text };
  return w;
}

test("start marks the card before opening anything, then tells the coordinator", async () => {
  const w = world(planText("web", "api"));
  assert.deepEqual(await w.do.start(w.card), { failed: [] });
  assert.deepEqual(w.log, ["write", "tab web", "tab api", "archive", "send"]);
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
  assert.ok(w.tabs[0].task.includes(`sh '/v/it'\\''s $HOME/report.sh' "web: `), w.tabs[0].task);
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
  assert.deepEqual(await w.do.start(w.card), { failed: ["web"] });
  assert.deepEqual(w.tabs.map((t) => t.name), ["api"]);
  assert.match(w.sent[0], /could not be opened: web/i);
});

test("an answer is kept, archived and sent", async () => {
  const w = world(question);
  await w.do.answer(w.card, "Yes, $(now)");
  assert.deepEqual(w.log, ["write", "archive", "send"]);
  assert.equal(parseCard("c.md", w.files["c.md"]).answer, "Yes, $(now)");
  assert.equal(w.sent[0], 'Inbox answer to "Migrate?" (asked by checkout, Inbox/Archive/c.md): Yes, $(now)');
});

test("an answer that cannot be sent is left for the coordinator", async () => {
  const w = world(question, { send: async () => { throw new Error("not running"); } });
  await w.do.answer(w.card, "Yes");
  assert.deepEqual([w.left.length, w.archived], [1, ["c.md"]]);
  assert.match(w.left[0], /Migrate\?.*Yes/);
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
