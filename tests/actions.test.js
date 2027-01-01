import { test } from "node:test";
import assert from "node:assert/strict";
import { makeActions } from "../mods/meoworc/actions.js";
import { formatCard, parseCard } from "../mods/meoworc/cards-model.js";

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
    refresh: async () => {},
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

test("a worker is told how to say that its whole task is done", async () => {
  const w = world(planText("web", "api"), { folder: "/v/it's $HOME" });
  await w.do.start(w.card);
  for (const { task } of w.tabs) assert.ok(task.includes(`sh '/v/it'\\''s $HOME/report.sh' done 'c.md' 2 <<'REPORT'\n`), task);
});

test("a worker is told how to say how far it is", async () => {
  const w = world(planText("web"), { folder: "/v/it's $HOME" });
  await w.do.start(w.card);
  assert.ok(w.tabs[0].task.includes("sh '/v/it'\\''s $HOME/progress.sh' <steps done> <steps in all>"), w.tabs[0].task);
  assert.match(w.tabs[0].task, /each task you give to a sub-agent is a step/i);
});

test("the folder's scripts are brought up to date before a worker is opened", async () => {
  const w = world(planText("web")); w.io.refresh = async () => { w.log.push("refresh"); };
  await w.do.start(w.card);
  assert.ok(w.log.includes("refresh") && w.log.indexOf("refresh") < w.log.indexOf("tab web"), w.log.join());
  const bad = world(planText("web"), { refresh: async () => { throw new Error("no vault"); } });
  await assert.rejects(bad.do.start(bad.card), /no vault/);
  assert.deepEqual([bad.tabs.length, bad.places, bad.files["c.md"]], [0, 0, planText("web")]);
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

const comment = '---\nkind: comment\ntitle: "Comment on ABC-1"\nfrom: "coordinator"\nticket: ABC-1\n---\nFixed in `web`.\n';
const said = (r, w = {}) => ({ post: async (card) => { (w.posts ??= []).push(card); if (r instanceof Error) throw r; return r; } });
test("sending marks the card first, posts once and tells the coordinator", async () => {
  const seen = {}, w = world(comment, { post: async (card) => { seen.disk = parseCard("c.md", w.files["c.md"]).sending; seen.n = (seen.n ?? 0) + 1; seen.card = card; return { ok: true }; } });
  const both = await Promise.allSettled([w.do.send(w.card), w.do.send(w.card)]);
  assert.deepEqual(both.map((b) => b.status).sort(), ["fulfilled", "rejected"]);
  assert.deepEqual([seen.disk, seen.n, seen.card.ticket], [5000, 1, "ABC-1"]);
  assert.equal(parseCard("c.md", w.files["c.md"]).answer, "sent");
  assert.deepEqual(w.archived, ["c.md"]);
  assert.match(w.sent[0], /The person sent .*Comment on ABC-1/);
});
test("a clear failure gives the card back", async () => {
  const w = world(comment, said({ ok: false, sure: true, detail: "No permission." }));
  await assert.rejects(w.do.send(w.card), /Not sent: No permission\./);
  assert.equal(w.files["c.md"], comment);
  assert.deepEqual([w.sent, w.archived], [[], []]);
});
test("an unclear failure stays marked, and nothing is posted by itself", async () => {
  for (const r of [{ ok: false, sure: false, detail: "" }, new Error("timed out")]) {
    const log = {}, w = world(comment, said(r, log));
    await assert.rejects(w.do.send(w.card), /not certain/);
    const now = { ...parseCard("c.md", w.files["c.md"]), text: w.files["c.md"] };
    assert.deepEqual([now.sending, now.answer, log.posts.length], [5000, null, 1]);
    await assert.rejects(w.do.send(now), /already/);
    await assert.rejects(w.do.again(now), /Wait/); // it may still be on its way
    w.io.now = () => 70_000;
    await assert.rejects(w.do.again(now), /not certain/);
    assert.equal(log.posts.length, 2);
  }
});
test("the person can say that it arrived", async () => {
  const w = world(comment, said({ ok: false, sure: false }));
  await assert.rejects(w.do.send(w.card));
  const text = w.files["c.md"];
  await w.do.arrived({ ...parseCard("c.md", text), text });
  assert.equal(parseCard("c.md", w.files["c.md"]).answer, "sent");
  assert.equal(w.sent.length, 1);
  const early = world(comment); await refuses(early, () => early.do.arrived(early.card), /was not sent/);
});
test("a card that changed, or is not a text to send, is not sent", async () => {
  const log = {}, w = world(comment, said({ ok: true }, log));
  w.files["c.md"] = comment.replace("Fixed", "Paid");
  await assert.rejects(w.do.send(w.card), /changed/);
  const q = world(question, said({ ok: true }, log));
  await assert.rejects(q.do.send(q.card), /no text to send/);
  assert.equal(log.posts, undefined);
});
test("a copied reply is closed, and the coordinator knows the person sends it", async () => {
  const text = "---\nkind: reply\ntitle: x\nthread: C0123ABCD/1700000000.000100\n---\nHi\n", w = world(text);
  await w.do.copied(w.card);
  assert.equal(parseCard("c.md", w.files["c.md"]).answer, "copied");
  assert.match(w.sent[0], /sends .* themselves/);
});
test("a reply is sent by the same rules", async () => {
  const text = "---\nkind: reply\ntitle: x\nthread: D0123ABCD/1700000000.000100\n---\nHi\n", log = {}, w = world(text, said({ ok: true }, log));
  const both = await Promise.allSettled([w.do.send(w.card), w.do.send(w.card)]);
  assert.deepEqual([both.filter((b) => b.status === "fulfilled").length, log.posts.length, log.posts[0].thread], [1, 1, "D0123ABCD/1700000000.000100"]);
  const no = world(text, said({ ok: false, sure: true, detail: "Your settings do not allow sending in this channel." }));
  await assert.rejects(no.do.send(no.card), /do not allow/);
  assert.equal(no.files["c.md"], text);
});
test("a card that is being sent takes no answer", async () => {
  const w = world(comment, said({ ok: false, sure: false }));
  await assert.rejects(w.do.send(w.card));
  const text = w.files["c.md"], now = { ...parseCard("c.md", text), text };
  await assert.rejects(w.do.answer(now, "Change it"), /being sent/);
  await assert.rejects(w.do.dismiss(now), /being sent/);
  assert.deepEqual([w.files["c.md"], w.sent.length], [text, 0]);
});
test("a card that changed while it was sent says that it was sent", async () => {
  const w = world(comment, { post: async () => { w.files["c.md"] += "more"; return { ok: true }; } });
  await assert.rejects(w.do.send(w.card), /It was sent, but/);
});

const planNoAgent = (name = "web") => formatCard({ kind: "plan", title: "Add login", from: "", created: 1, workers: [{ name, folder: `/code/${name}`, task: `Do ${name}` }], body: "Why\n" });

test("a plan whose workers name no agent opens the chosen default", async () => {
  const text = planNoAgent("web"), w = world(text, { worker: () => "codex" });
  w.card = { ...parseCard("c.md", text, "codex"), text };
  await w.do.start(w.card);
  assert.deepEqual(w.tabs[0].argv, ["codex", "--no-daemon"]);
});

test("a default that is not installed is named, and nothing opens", async () => {
  const text = planNoAgent("web"), w = world(text, { worker: () => "amp" });
  w.card = { ...parseCard("c.md", text, "amp"), text };
  await assert.rejects(w.do.start(w.card), /Amp is not installed\. Installed: Claude Code, Codex/);
  assert.deepEqual([w.tabs.length, w.places, w.files["c.md"]], [0, 0, text]);
});


test("a text of a service that is off is refused by send too", async () => {
  const log = {}, w = world(comment, { ...said({ ok: true }, log), services: () => ({ jira: false, slack: true }) });
  await assert.rejects(w.do.send(w.card), /Jira is off\. Turn it on in Setup to send this\./);
  assert.deepEqual([log.posts, w.files["c.md"], w.sent], [undefined, comment, []]);
  const reply = "---\nkind: reply\ntitle: x\nthread: D0123ABCD/1700000000.000100\n---\nHi\n";
  const r = world(reply, { ...said({ ok: true }, {}), services: () => ({ jira: true, slack: false }) });
  await assert.rejects(r.do.send(r.card), /Slack is off\. Turn it on in Setup to send this\./);
  // while a service was never checked, sending works as before
  const unknown = world(comment, said({ ok: true }, {}));
  await unknown.do.send(unknown.card);
  assert.equal(parseCard("c.md", unknown.files["c.md"]).answer, "sent");
});

test("Windows: a worker is told both shell forms, and a name with a quote is quoted for each", async () => {
  const win = { folder: "C:/v/app's & % ^ notes", windows: { sh: "C:/Program Files/Git/bin/sh.exe" } };
  const w = world(planText("web"), win);
  await w.do.start(w.card);
  const task = w.tabs[0].task;
  // Git Bash: single quotes with '\'' inside. PowerShell: single quotes with '' inside.
  assert.ok(task.includes("Git Bash: sh 'C:/v/app'\\''s & % ^ notes/report.sh' done 'c.md' 1 <<'REPORT'"), task);
  assert.ok(task.includes("& 'C:/Program Files/Git/bin/sh.exe' 'C:/v/app''s & % ^ notes/report.sh' done 'c.md' 1 --file 'report.txt'"), task);
  assert.ok(task.includes("PowerShell: & 'C:/Program Files/Git/bin/sh.exe' 'C:/v/app''s & % ^ notes/progress.sh' <steps done> <steps in all>"), task);
  assert.ok(task.includes("Git Bash: sh 'C:/v/app'\\''s & % ^ notes/progress.sh' <steps done> <steps in all>"), task);
  assert.ok(task.includes("& 'C:/Program Files/Git/bin/sh.exe' 'C:/v/app''s & % ^ notes/report.sh' --file 'report.txt'"), task);
  // The note and the project stay with slashes.
  assert.ok(task.includes("- C:/v/app's & % ^ notes/Projects/web.md (this project)"), task);
});

test("on macOS the worker's message is the same to the letter", async () => {
  const w = world(planText("web"));
  await w.do.start(w.card);
  const task = w.tabs[0].task;
  assert.ok(!task.includes("PowerShell") && !task.includes("Git Bash") && !task.includes("--file"), task);
  assert.ok(task.includes(`sh '/v/AI Harness/report.sh' done 'c.md' 1 <<'REPORT'\n`), task);
});
