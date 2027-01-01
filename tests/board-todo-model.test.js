import { test } from "node:test";
import assert from "node:assert/strict";
import { firstFive, inboxKnown, inboxTodo, inboxWaiting, kindLabel, knownNumber, newestFirst, reviewCount, reviewList, tabLabel, TODO_LIMIT } from "../mods/meoworc/board-todo-model.js";
import { inboxItems, parseCard } from "../mods/meoworc/cards-model.js";

const card = (name, kind, title, created, more = "") => ({ ...parseCard(name, `---\nkind: ${kind}\ntitle: "${title}"\nfrom: "coordinator"\n${created == null ? "" : `created: ${created}\n`}${more}---\nBody\n`, "opencode"), key: `card:${name}` });
const jira = (key, at, title = key) => ({ kind: "jira", key: `jira:${key}`, created: at, what: "new", ticket: { key, title, url: `https://site.example/browse/${key}` } });
const slack = (key, at, who = "Mia", channel = "web") => ({ kind: "slack", key: `slack:${key}`, created: at, slack: { key, at, who, channel, text: `Message ${key}`, url: "https://team.slack.com/x" } });
const blocked = (address, since) => ({ kind: "waiting", key: `agent:${address}`, created: since ?? null, agent: { address, status: "blocked" } });

test("what waits for the person is the Inbox badge's rule: open cards, waiting agents, new tickets and mentions", () => {
  const cards = [
    card("a.md", "plan", "Add login", 1000),
    card("b.md", "question", "Drop the column?", 2000),
    card("c.md", "comment", "Reply on ABC-1", 3000, "ticket: ABC-1\n"),
    card("d.md", "plan", "Already answered", 4000, "answer: \"Yes\"\n"),
    card("e.md", "plan", "Already started", 5000, "started: 6000\n"),
  ];
  const agents = [{ address: "t5", status: "blocked", since: 2500 }, { address: "t6", status: "working", since: 100 }];
  const tickets = [jira("ABC-1", 1500)];
  const mentions = [slack("C1/1.1", 3500)];
  const parts = { cards, agents, tickets, mentions };
  // The same array the sidebar's badge counts and the Inbox page lists.
  assert.deepEqual(inboxWaiting(parts), [...inboxItems(cards, agents), ...tickets, ...mentions]);
  assert.deepEqual(inboxWaiting(parts).map((i) => i.key).sort(), ["agent:t5", "card:a.md", "card:b.md", "card:c.md", "jira:ABC-1", "slack:C1/1.1"].sort());
  assert.equal(inboxWaiting(parts).length, 6);
  assert.deepEqual(inboxWaiting({}), []);
});

test("the Inbox tab shows the five newest over all kinds, newest first; equal times keep their order and a missing time is last", () => {
  const items = [
    card("plan.md", "plan", "A plan", 5000),
    jira("ABC-1", 9000, "A ticket"),
    slack("C1/1.1", 7000),
    card("send.md", "comment", "A reply to send", 7000, "ticket: ABC-1\n"),
    blocked("t5", 1000),
    card("question.md", "question", "A question", 3000),
  ];
  assert.deepEqual(newestFirst(items).map((i) => i.key), ["jira:ABC-1", "slack:C1/1.1", "card:send.md", "card:plan.md", "card:question.md", "agent:t5"]);
  // The same moment for a Slack item and a card: the order given is kept, no second rule.
  const equal = newestFirst([slack("x", 7000), card("y.md", "plan", "Y", 7000), slack("z", 7000)]);
  assert.deepEqual(equal.map((i) => i.key), ["slack:x", "card:y.md", "slack:z"]);
  // No known time at all comes last, after the oldest dated item.
  const missing = newestFirst([blocked("t1", null), card("no-time.md", "plan", "No time", null), card("old.md", "plan", "Old", 1), blocked("t2")]);
  assert.deepEqual(missing.map((i) => i.key), ["card:old.md", "agent:t1", "card:no-time.md", "agent:t2"]);
  assert.deepEqual(items.map((i) => i.key), ["card:plan.md", "jira:ABC-1", "slack:C1/1.1", "card:send.md", "agent:t5", "card:question.md"]); // not sorted in place
});

test("the Inbox tab's number is all of them, and only five are listed", () => {
  const six = [1000, 2000, 3000, 4000, 5000, 6000].map((at, n) => card(`${n}.md`, n % 2 ? "question" : "plan", `Card ${n}`, at));
  const todo = inboxTodo({ cards: six });
  assert.deepEqual([todo.count, todo.items.length, todo.items.map((i) => i.title)], [6, 5, ["Card 5", "Card 4", "Card 3", "Card 2", "Card 1"]]);
  const five = inboxTodo({ cards: six.slice(0, 5) });
  assert.deepEqual([five.count, five.items.map((i) => i.title)], [5, ["Card 4", "Card 3", "Card 2", "Card 1", "Card 0"]]);
  assert.deepEqual(inboxTodo({ cards: [six[0]] }).count, 1);
  assert.deepEqual(inboxTodo({ cards: [] }), { count: 0, items: [] });
  assert.deepEqual(firstFive([1, 2, 3, 4, 5, 6, 7]).length, TODO_LIMIT);
  assert.deepEqual(firstFive([1, 2, 3], 2), [1, 2]);
  assert.deepEqual(firstFive([1, 2], 0), []);
});

test("the Pull requests tab counts the whole number, lists the page's first five in its order, and knows no number when none came", () => {
  const list = { items: [6, 5, 4, 3, 2, 1].map((n) => ({ key: `p${n}`, title: `PR ${n}`, repo: "mia/shop", number: n, updated: n * 1000 })), total: 9, loaded: 6 };
  const pr = reviewList(list);
  assert.equal(pr.count, 9); // the whole number, not the 6 loaded
  assert.deepEqual(pr.items.map((i) => i.number), [6, 5, 4, 3, 2]); // the page's order kept
  assert.deepEqual(reviewList({ items: [], total: 0, loaded: 0 }), { count: 0, items: [] });
  assert.deepEqual(reviewList(undefined), { count: null, items: [] });
  assert.deepEqual(reviewList({ items: [] }), { count: null, items: [] });
  assert.deepEqual(reviewCount({ waiting: 4, review: list }), 4); // the sidebar badge's number first
  assert.deepEqual(reviewCount({ waiting: null, review: list }), 9); // else the page's whole number
  assert.deepEqual(reviewCount({ waiting: undefined, review: undefined }), null);
  assert.deepEqual(reviewCount({ waiting: 0 }), 0); // a known zero is a number
  assert.deepEqual(reviewCount({}), null);
});

test("the tab names show a number only when it is known, and never 0 for unknown", () => {
  assert.deepEqual([tabLabel("Inbox", null), tabLabel("Inbox", undefined), tabLabel("Inbox", Number.NaN)], ["Inbox", "Inbox", "Inbox"]);
  assert.deepEqual([tabLabel("Inbox", 0), tabLabel("Inbox", 3), tabLabel("Pull requests", 12)], ["Inbox (0)", "Inbox (3)", "Pull requests (12)"]);
  assert.deepEqual([knownNumber(0), knownNumber(7), knownNumber(null), knownNumber("3"), knownNumber(Infinity)], [0, 7, null, null, null]);
});

test("the Inbox's number is known only when the notes folder and the lists of the services that are on have answered", () => {
  const ok = { cardsState: "ready", jiraOn: false, slackOn: false, tickets: { lists: null, problem: null }, slack: { lists: null, problem: null } };
  assert.equal(inboxKnown(ok), true); // Jira off: its list is not needed
  assert.equal(inboxKnown({ ...ok, cardsState: "loading" }), false);
  assert.equal(inboxKnown({ ...ok, cardsState: "unset" }), false);
  assert.equal(inboxKnown({ ...ok, cardsState: "missing" }), false);
  assert.equal(inboxKnown({ ...ok, jiraOn: true, tickets: { lists: null, problem: "no token" } }), false);
  assert.equal(inboxKnown({ ...ok, jiraOn: true, tickets: { lists: { news: { items: [] } }, problem: null } }), true);
  assert.equal(inboxKnown({ ...ok, slackOn: true, slack: { lists: null, problem: null } }), false);
  assert.equal(inboxKnown({ ...ok, slackOn: true, slack: { lists: { mentions: { items: [] } }, problem: null } }), true);
});

test("each kind of Inbox item has its word", () => {
  const words = [card("p.md", "plan", "P", 1), card("q.md", "question", "Q", 1), card("c.md", "comment", "C", 1, "ticket: ABC-1\n"), card("r.md", "reply", "R", 1, "thread: C0123ABCD/1700000000.000100\n"),
    card("d.md", "done", "D", 1), { broken: true }, { kind: "jira" }, { kind: "slack" }, { kind: "waiting" }, { kind: "watched" }].map(kindLabel);
  assert.deepEqual(words, ["Plan", "Question", "To send", "To send", "Done", "Cannot read", "Jira", "Slack", "Waiting", "Watched"]);
});
