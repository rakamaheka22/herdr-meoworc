import { test } from "node:test";
import assert from "node:assert/strict";
import { addressOf, detailOf, readReports } from "../mods/modern-bento/detail-model.js";

const to = { ticketUrl: (k) => `https://site.example/browse/${k}`, threadUrl: (t) => `https://team.slack.com/archives/${t}` };
const card = (more) => ({ key: "card:a.md", name: "a.md", kind: "question", title: "Which one?", from: "web, t5", body: " Text ", summary: "", link: null, replies: [], workers: [], ...more });
const facts = (i) => { const d = detailOf(i, to); return [d.title, d.source, d.link, d.summary, d.text]; };

test("cards: a worker's with its address, or J.A.R.V.I.S's", () => {
  assert.deepEqual(facts(card({ summary: "Short.", link: "https://github.com/a/b/pull/1" })), ["Which one?", "Worker · web, t5", "https://github.com/a/b/pull/1", "Short.", "Text"]);
  for (const kind of ["plan", "done", "question"]) assert.equal(facts(card({ kind, from: "coordinator" }))[1], "J.A.R.V.I.S");
  assert.equal(facts(card({ from: "" }))[1], "J.A.R.V.I.S");
});
test("texts to send link to where they go, and are not shown as Markdown", () => {
  assert.deepEqual(facts(card({ kind: "comment", from: "coordinator", ticket: "ABC-1" })), ["Which one?", "J.A.R.V.I.S · for Jira, ABC-1", "https://site.example/browse/ABC-1", "", ""]);
  assert.deepEqual(facts(card({ kind: "reply", from: "coordinator", thread: "C1/2" })).slice(1, 3), ["J.A.R.V.I.S · for Slack", "https://team.slack.com/archives/C1/2"]);
});
test("tickets and messages", () => {
  const ticket = { key: "ABC-1", title: "Login fails", status: "Blocked", type: "Bug", priority: "High", url: "https://site.example/browse/ABC-1" };
  const d = detailOf({ kind: "jira", key: "jira:ABC-1", what: "moved", was: "To Do", ticket }, to);
  assert.deepEqual([d.title, d.source, d.link, d.note, d.text, d.jira], ["Login fails", "Jira · ABC-1", ticket.url, "Moved from To Do to Blocked · Bug · High", "", true]);
  const slack = { channel: "#web", who: "Mia", text: "Can you look?", url: "https://team.slack.com/archives/C1/p1" };
  for (const kind of ["slack", "watched"]) assert.deepEqual(facts({ kind, key: "x", slack }), ["Mia in #web", "Slack · #web", slack.url, "", "Can you look?"]);
});
test("a waiting agent, and a card nobody can read", () => {
  assert.deepEqual(facts({ kind: "waiting", key: "agent:t5", agent: { address: "t5" }, worker: { name: "web", task: "Tests" } }), ["web is waiting in its terminal", "Worker · web, t5", null, "", "Tests"]);
  assert.deepEqual(facts({ kind: "waiting", key: "agent:t5", agent: { address: "t5" } })[0], "An agent is waiting");
  assert.deepEqual(facts({ broken: true, name: "x.md", reason: "The file is empty." }), ["x.md", "A card that cannot be read", null, "", "The file is empty."]);
});
test("an address is only what stands at the end like one", () => {
  assert.deepEqual(["web, t5", "t5", "web (t5)", "mini/t12", "web, mini/t12", "the t5 team", "web", "", undefined, "web, t5; rm", "web, t3v", "t1b", "web, test"].map(addressOf), ["t5", "t5", "t5", "mini/t12", "mini/t12", null, null, null, null, null, "t3v", "t1b", null]);
});
test("reports of one worker, oldest first", () => {
  const files = [["1700000200-001.md", "Report from t5: Done\nAll pass\n"], ["1700000100-001.md", "Report from t5: Half way\n"], ["1700000300-001.md", "Report from t55: No\n"], ["1700000400-123.md", "Inbox answer to x\nReport from t5: quoted"], ["odd.md", "Report from t5: no time"], ["1700000500-001.md", null]]
    .map(([name, text]) => ({ name, text }));
  assert.deepEqual(readReports(files, "t5"), [{ who: "t5", at: 1700000100000, text: "Half way" }, { who: "t5", at: 1700000200000, text: "Done\nAll pass" }]);
});
