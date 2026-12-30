import { test } from "node:test";
import assert from "node:assert/strict";
import { newest, readSummary, summaryName, summaryState } from "../mods/modern-bento/summary-model.js";
import { request } from "../mods/modern-bento/requests.js";

const T = 1_700_000_000_000, MIN = 60_000;
const ticket = { kind: "jira", key: "jira:ABC-1", created: T, ticket: { key: "ABC-1", updated: T + 5, url: "https://site.example/browse/ABC-1", title: "SECRET" } };
const slack = { kind: "slack", key: "slack:C0123ABCD/1700000000.000100", created: T, slack: { key: "C0123ABCD/1700000000.000100", at: T, url: "https://team.slack.com/archives/C0123ABCD/p1", text: "SECRET" } };
const file = (more = "", body = "What it is about.") => `---\nfor: ABC-1\nupTo: ${T + 5}\n${more}---\n${body}\n`;

test("names are plain, and one for each item", () => {
  assert.equal(summaryName(ticket), "ABC-1.md");
  assert.equal(summaryName(slack), "slack-C0123ABCD-1700000000-000100.md");
  assert.equal(summaryName({ ...slack, kind: "watched" }), summaryName(slack));
  assert.equal(summaryName({ kind: "question", key: "card:a.md" }), null);
  for (const key of ["../x", "ABC-1/..", ""]) assert.equal(summaryName({ kind: "jira", ticket: { key } }), null);
});
test("a summary with decisions", () => {
  assert.deepEqual(readSummary(file('decisions: ["Do it", "Ask Mia"]\n')), { for: "ABC-1", upTo: T + 5, decisions: ["Do it", "Ask Mia"], body: "What it is about." });
  assert.deepEqual(readSummary(file("decisions:\n  - Do it\n  - Ask Mia\n")).decisions, ["Do it", "Ask Mia"]);
  assert.deepEqual(readSummary(file('decisions: ["a", "b", "c", "d"]\n')).decisions, ["a", "b", "c"]);
  assert.deepEqual(readSummary(file(`decisions: ["${"x".repeat(201)}", "b\\nc", " ", 3, "ok"]\n`)).decisions, ["ok"]);
  assert.deepEqual(readSummary(file("decisions: [broken\n")).decisions, []); // the text is still worth showing
  for (const bad of ["", null, "no header", "---\nfor: ABC-1\n---\n\n", "---\nupTo: 1\n---\nx"]) assert.equal(readSummary(bad), null);
});
test("what to show: nothing, asked, ready, old or late", () => {
  const s = readSummary(file()), state = (sum, asked, now = T, item = ticket) => summaryState(item, sum, asked, now);
  assert.equal(state(null, null), "none");
  assert.equal(state(null, T, T + 9 * MIN), "asked");
  assert.equal(state(null, T, T + 11 * MIN), "late");
  assert.equal(state(s, null), "ready");
  assert.equal(state(s, null, T, { ...ticket, ticket: { ...ticket.ticket, updated: T + 9 } }), "old");
  assert.equal(state(readSummary(file().replace("ABC-1", "ABC-2")), null), "none"); // it is about something else
  assert.equal(state({ ...s, upTo: null }, null), "ready"); // without a time nobody can say that it is old
  // asked again: the old one shows until the new one is there
  const newer = { ...ticket, ticket: { ...ticket.ticket, updated: T + 9 } };
  assert.equal(state(s, T, T + MIN, newer), "asked");
  assert.equal(state({ ...s, upTo: T + 9 }, T, T + MIN, newer), "ready");
});
test("a file that cannot be read is said, unless a new one was just asked for", () => {
  assert.equal(summaryState(ticket, null, null, T, [], "nonsense"), "broken");
  assert.equal(summaryState(ticket, null, T, T + MIN, [], "nonsense"), "asked");
  assert.equal(summaryState(ticket, null, T, T + 11 * MIN, [], "nonsense"), "broken");
  assert.equal(summaryState(ticket, null, null, T, [], " "), "none");
});
test("what is newest about an item", () => {
  assert.deepEqual([newest(ticket), newest(slack)], [T + 5, T]);
  assert.equal(newest(slack, [{ at: T + 9 }, { at: null }, { at: T + 3 }]), T + 9);
  assert.equal(newest(ticket, [{ at: T + 9 }]), T + 9);
});
test("the request names the file and the time, never the text", () => {
  const r = request("summary", { ...ticket.ticket, upTo: T + 5, file: "ABC-1.md" }, "", "ABC-1");
  assert.match(r, /^The person asks: summarize this Jira ticket\.\nTicket: ABC-1\n/);
  assert.match(r, /\nWrite only this file: Inbox\/Summaries\/ABC-1\.md\n/); assert.match(r, new RegExp(`\\nfor: ABC-1\\nupTo: ${T + 5}\\n`));
  assert.ok(!r.includes("SECRET") && !r.includes("Do not post"));
  const t = request("summary", { ...slack.slack, upTo: T, file: summaryName(slack) }, "", "slack-C0123ABCD-1700000000-000100");
  assert.match(t, /this Slack thread\.\nThread: C0123ABCD\/1700000000\.000100/);
  assert.throws(() => request("summary", { ...ticket.ticket, upTo: T, file: "../x.md" }, "", "ABC-1"), /cannot be used/);
  assert.throws(() => request("summary", { ...ticket.ticket, upTo: "1\nx", file: "ABC-1.md" }, "", "ABC-1"), /cannot be used/);
});
