import { test } from "node:test";
import assert from "node:assert/strict";
import { arrived, jiraDone, jiraItems, jiraNews, outsideState, slackDone, slackItems } from "../mods/modern-bento/news.js";

const DAY = 86_400_000;
const t = (key, status = "To Do") => ({ key, status, title: `Secret ${key}`, url: `https://site.example/browse/${key}` });
const all = { complete: true };
const kinds = (known, tickets) => jiraItems(known, tickets).map((i) => [i.ticket.key, i.what, i.was]);

test("the first load only remembers", () => {
  const list = [t("ABC-1"), t("ABC-2")], known = jiraNews(null, list, { now: 1, ...all });
  assert.deepEqual(kinds(known, list), []);
});
test("a new ticket is new until Done", () => {
  let known = jiraNews(null, [t("ABC-1")], { now: 1, ...all });
  const list = [t("ABC-1"), t("ABC-2")];
  known = jiraNews(known, list, { now: 5, ...all });
  assert.deepEqual(jiraItems(known, list).map((i) => [i.kind, i.key, i.what, i.created]), [["jira", "jira:ABC-2", "new", 5]]);
  known = jiraNews(known, list, { now: 9, ...all });
  assert.equal(jiraItems(known, list)[0].created, 5);
  known = jiraDone(known, "ABC-2");
  assert.deepEqual(kinds(jiraNews(known, list, { now: 11, ...all }), list), []);
});
test("a moved ticket shows its old and new status, until it is back", () => {
  let known = jiraNews(null, [t("ABC-1")], { now: 1, ...all });
  known = jiraNews(known, [t("ABC-1", "In Progress")], { now: 2, ...all });
  known = jiraNews(known, [t("ABC-1", "Blocked")], { now: 3, ...all });
  assert.deepEqual(kinds(known, [t("ABC-1", "Blocked")]), [["ABC-1", "moved", "To Do"]]);
  assert.deepEqual(kinds(jiraNews(known, [t("ABC-1")], { now: 4, ...all }), [t("ABC-1")]), []);
  const fresh = jiraNews(jiraNews(known, [t("ABC-9")], { now: 5, ...all }), [t("ABC-9", "Blocked")], { now: 6, ...all });
  assert.deepEqual(kinds(fresh, [t("ABC-9", "Blocked")]), [["ABC-9", "new", undefined]]); // new says more than moved
});
test("a ticket that went away and came back is new again", () => {
  let known = jiraNews(null, [t("ABC-1"), t("ABC-2")], { now: 1, ...all });
  known = jiraNews(known, [t("ABC-1")], { now: 2, ...all });
  known = jiraNews(known, [t("ABC-1"), t("ABC-2")], { now: 3, ...all });
  assert.deepEqual(kinds(known, [t("ABC-1"), t("ABC-2")]), [["ABC-2", "new", undefined]]);
});
test("past 200, an unknown ticket is updated, not new, and missing ones are kept a while", () => {
  const part = { complete: false };
  let known = jiraNews(null, [t("ABC-1")], { now: 1, ...part });
  known = jiraNews(known, [t("ABC-2")], { now: DAY, ...part });
  assert.deepEqual(kinds(known, [t("ABC-2")]), [["ABC-2", "updated", undefined]]);
  assert.ok(known.tickets["ABC-1"]);
  assert.ok(!jiraNews(known, [t("ABC-2")], { now: 100 * DAY, ...part }).tickets["ABC-1"]);
  const later = jiraNews(jiraNews(null, [t("ABC-1")], { now: 1, ...part }), [t("ABC-1"), t("ABC-3")], { now: 2, ...all });
  assert.equal(kinds(later, [t("ABC-3")])[0][1], "updated"); // it may have been past the 200 before
});
test("two windows agree, and nothing is written when nothing changed", () => {
  const list = [t("ABC-1"), t("ABC-2")], known = jiraNews(jiraNews(null, [t("ABC-1")], { now: 1, ...all }), list, { now: 2, ...all });
  assert.equal(jiraNews(known, list, { now: 3, ...all }), known);
});
test("only ids, statuses and times are kept", () => {
  const known = jiraNews(jiraNews(null, [], { now: 1, ...all }), [t("ABC-1")], { now: 2, ...all });
  assert.ok(!/Secret|site\.example/.test(JSON.stringify(known)));
});
test("news of a ticket that is not in the list any more is not shown", () => {
  const known = jiraNews(jiraNews(null, [], { now: 1, ...all }), [t("ABC-1")], { now: 2, ...all });
  assert.deepEqual(jiraItems(known, []), []);
  assert.deepEqual(jiraItems(null, [t("ABC-1")]), []);
});

const m = (key, at) => ({ key, at, text: "secret" });
test("Done is remembered for 7 days, until something newer is said", () => {
  let known = slackDone(null, m("C1/1", 5 * DAY), 6 * DAY);
  assert.deepEqual(slackItems(known, [m("C1/1", 5 * DAY), m("C1/2", 5 * DAY)], "slack").map((i) => [i.kind, i.key, i.created]), [["slack", "slack:C1/2", 5 * DAY]]);
  assert.equal(slackItems(known, [m("C1/1", 5 * DAY + 1)], "slack").length, 1);
  known = slackDone(known, m("C1/2", 13 * DAY), 14 * DAY);
  assert.deepEqual(Object.keys(known), ["C1/2"]);
  assert.ok(!JSON.stringify(known).includes("secret"));
});
test("watched is a list of its own", () => {
  assert.equal(slackItems(null, [m("C1/1", 1)], "watched")[0].kind, "watched");
});
test("the Inbox says how old its lists are and what failed, also under All", () => {
  const good = { lists: {}, asOf: { a: 9, b: 5 }, loading: false, problem: null, note: "3 channels were left out." };
  const bad = { lists: null, asOf: null, loading: true, problem: "Slack refused the token." }, off = { lists: null, asOf: null, loading: false, problem: "Jira is not connected. It uses…" };
  assert.deepEqual(outsideState([good, bad], false), { count: 2, loading: true, asOf: 5, says: ["Slack refused the token."] });
  assert.deepEqual(outsideState([off, off], false), { count: 0, loading: false, asOf: null, says: [] });
  assert.deepEqual(outsideState([off], true).says, [off.problem]);
  assert.deepEqual(outsideState([good], true).says, [good.note]);
});
test("arrivals count once, on their own day, and old ones go", () => {
  const now = new Date(2026, 11, 30, 12).getTime(), at = (d) => new Date(2026, 11, d, 9).getTime();
  const first = arrived(null, [{ key: "slack:a", at: at(28) }, { key: "jira:b", at: at(30) }], now);
  assert.deepEqual(first, { "slack:a": "2026-12-28", "jira:b": "2026-12-30" });
  assert.equal(arrived(first, [{ key: "slack:a", at: at(28) }], now), first); // the same object: nothing is written
  assert.deepEqual(arrived({ old: "2026-11-01", new: "2026-12-01" }, [{ key: "x", at: at(30) }, { key: "older", at: new Date(2026, 9, 1).getTime() }], now), { new: "2026-12-01", x: "2026-12-30" });
  assert.equal(arrived(null, [], now), null);
});
