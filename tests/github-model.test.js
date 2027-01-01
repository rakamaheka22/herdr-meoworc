import { test } from "node:test";
import assert from "node:assert/strict";
import { feedLook, feedStep, filesUrl, issues, MINE, problem, pullQuery, PULLS, readPull, readIssues, readMine, readPulls, readWaiting, WAITING } from "../mods/meoworc/github-model.js";

const DAY = 86_400_000, NOW = Date.parse("2026-12-30T12:00:00Z");
const at = (days) => new Date(NOW - days * DAY).toISOString();
let n = 0;
const pull = (more = {}, checks) => {
  const number = more.number ?? ++n;
  return { id: `p${number}`, number, title: `T${number}`, url: `https://github.com/team/web/pull/${number}`, isDraft: false, updatedAt: at(1), additions: 3, deletions: 1,
    reviewDecision: null, mergeable: "MERGEABLE", author: { login: "mia" }, repository: { nameWithOwner: "team/web" },
    commits: { nodes: [{ commit: { statusCheckRollup: checks ? { state: checks } : null } }] }, ...more };
};
const issue = (id, days, more = {}) => ({ id, number: 7, title: "Broken", url: "https://github.com/team/web/issues/7", updatedAt: at(days), body: "Text", author: { login: "mia" },
  repository: { nameWithOwner: "team/web" }, comments: { totalCount: 2 }, labels: { nodes: [{ name: "bug" }] }, ...more });
const pulls = (mine, review = []) => ({ review: { issueCount: review.length, nodes: review }, mine: { issueCount: mine.length, nodes: mine } });

test("mine is ordered by what needs the person", () => {
  const all = [pull(), pull({ reviewDecision: "APPROVED" }), pull({ reviewDecision: "REVIEW_REQUIRED" }), pull({ mergeable: "CONFLICTING" }), pull({ reviewDecision: "CHANGES_REQUESTED" }), pull({}, "FAILURE")];
  assert.deepEqual(readPulls(pulls(all)).mine.items.map((i) => i.state), ["changes", "failing", "conflict", "approved", "waiting", "open"]);
  const two = [pull({ number: 901, updatedAt: at(5) }), pull({ number: 902, updatedAt: at(2) })];
  assert.deepEqual(readPulls(pulls(two)).mine.items.map((i) => i.number), [902, 901]);
});
test("failing with changes requested counts as changes requested", () =>
  assert.equal(readPulls(pulls([pull({ reviewDecision: "CHANGES_REQUESTED" }, "ERROR")])).mine.items[0].state, "changes"));
test("to review has the longest untouched first, and drafts are only in drafts", () => {
  const lists = readPulls(pulls([pull({ number: 11, isDraft: true }), pull({ number: 12 })], [pull({ number: 21, updatedAt: at(1) }), pull({ number: 22, updatedAt: at(9) })]));
  assert.deepEqual(lists.review.items.map((i) => i.number), [22, 21]);
  assert.deepEqual([lists.mine.items.map((i) => i.number), lists.drafts.items.map((i) => i.number)], [[12], [11]]);
});
test("totals tell when not everything was loaded", () => {
  const data = pulls(Array.from({ length: 50 }, (_, i) => pull({ isDraft: i < 4 }))); data.mine.issueCount = 73;
  const { mine, drafts } = readPulls(data);
  assert.deepEqual([mine.items.length, drafts.items.length, mine.loaded, mine.total, drafts.total], [46, 4, 50, 73, 73]);
});
test("quiet joins both lists, once each, after 30 days", () => {
  const a = issue("a", 30), b = issue("b", 29), c = issue("c", 90);
  const r = readIssues({ assigned: { issueCount: 2, nodes: [a, b] }, created: { issueCount: 2, nodes: [a, c] }, quietAssigned: { issueCount: 1, nodes: [a] }, quietCreated: { issueCount: 2, nodes: [a, c] } });
  assert.deepEqual(r.quiet.items.map((i) => i.key), ["c", "a"]);
  assert.deepEqual([r.assigned.items.length, r.created.items.length], [2, 2]);
  assert.deepEqual([r.created.items[0].labels, r.created.items[0].comments, r.created.items[0].body], [["bug"], 2, "Text"]);
});
test("missing parts do not break a list", () => {
  const odd = pull({ author: null, commits: { nodes: [] }, repository: { nameWithOwner: "team/web" } });
  const r = readPulls({ review: null, mine: { issueCount: 3, nodes: [null, odd, {}] } });
  assert.deepEqual([r.mine.items.length, r.mine.items[0].author], [1, ""]);
  assert.ok(!("review" in r)); // not "none": GitHub did not say
  assert.equal(readIssues({ assigned: { issueCount: 1, nodes: [issue("a", 1, { labels: null, comments: null, body: null })] } }).assigned.items[0].body, "");
});
test("an item whose link is not on github.com is dropped", () => {
  for (const url of ["http://github.com/team/web/pull/1", "https://github.com.evil.test/team/web/pull/1", "javascript:x", null]) assert.equal(readPulls(pulls([pull({ url })])).mine.items.length, 0, String(url));
});
test("the queries only read, and ask for 50", () => {
  const ISSUES = issues(NOW);
  for (const q of [PULLS, ISSUES]) { assert.ok(q.trim().startsWith("query")); assert.ok(!/mutation/i.test(q)); assert.match(q, /first: 50/); }
  assert.match(PULLS, /review-requested:@me/); assert.match(ISSUES, /assignee:@me/);
  assert.match(PULLS, /review-requested:@me sort:updated-asc/); assert.equal(ISSUES.match(/updated:<2026-11-30T12:00:00Z sort:updated-asc/g).length, 2);
});
test("problems are named", () => {
  assert.match(problem(new Error("No such file or directory")), /Install.*gh/);
  assert.match(problem(new Error("gh: command not found")), /Install.*gh/);
  assert.match(problem(new Error("the command timed out after 30000 ms")), /connection/);
  assert.match(problem(new Error("odd")), /could not be read: odd/);
  const said = (stderr) => problem({ code: 1, stderr });
  assert.match(said("To get started with GitHub CLI, please run:  gh auth login"), /gh auth login/);
  assert.match(said("gh: Bad credentials (HTTP 401)"), /gh auth login/);
  assert.match(said("gh: API rate limit exceeded for user"), /limit/);
  assert.match(said("error connecting to api.github.com"), /connection/);
  assert.equal(said("odd thing\nmore"), "GitHub could not be read: odd thing");
  assert.ok(said("x".repeat(900)).length < 240);
  assert.equal(problem({ code: 0, stderr: "" }, { data: {} }), null);
  assert.match(problem({ code: 0, stderr: "" }, { data: {}, errors: [{ message: "team needs SSO" }] }), /did not send everything.*team needs SSO/i);
});
test("a failed load keeps the last list and its age", () => {
  const empty = { lists: null, asOf: null, loading: false, problem: null };
  const loading = feedStep(empty, { type: "start" });
  assert.equal(loading.loading, true); assert.equal(feedStep(loading, { type: "start" }), loading);
  const good = feedStep(loading, { type: "answer", lists: { a: 1 }, now: 5, problem: null });
  assert.deepEqual(good, { lists: { a: 1 }, asOf: { a: 5 }, loading: false, problem: null });
  const bad = feedStep(feedStep(good, { type: "start" }), { type: "failed", problem: "No connection." });
  assert.deepEqual(bad, { lists: { a: 1 }, asOf: { a: 5 }, loading: false, problem: "No connection." });
  assert.equal(feedStep(feedStep(bad, { type: "start" }), { type: "answer", lists: { a: 2 }, now: 9, problem: "Not everything" }).problem, "Not everything");
});
test("the sidebar asks for a number only", () => {
  assert.deepEqual(readWaiting({ review: { issueCount: 3 } }), { waiting: 3 });
  assert.deepEqual(readWaiting({ review: null }), {}); assert.deepEqual(readWaiting({ review: { issueCount: 0 } }), { waiting: 0 });
  assert.match(WAITING, /^query/); assert.ok(!/title|url|body|nodes/.test(WAITING));
});

test("half an answer changes only the lists it has, each with its own age", () => {
  const start = { lists: { a: 1, b: 1 }, asOf: { a: 5, b: 5 }, loading: true, problem: null };
  const half = feedStep(start, { type: "answer", lists: { b: 2 }, now: 9, problem: "Not everything" });
  assert.deepEqual(half, { lists: { a: 1, b: 2 }, asOf: { a: 5, b: 9 }, loading: false, problem: "Not everything" });
  assert.deepEqual(feedStep(start, { type: "answer", lists: {}, now: 9, problem: null }).problem, "The answer had no list in it.");
  assert.equal(feedStep({ lists: null, asOf: null, loading: true, problem: null }, { type: "answer", lists: {}, now: 9, problem: "No" }).lists, null);
});
test("quiet says when there is more than was loaded, and is left out when half of it is missing", () => {
  const some = Array.from({ length: 50 }, (_, i) => issue(`q${i}`, 40)), none = { issueCount: 0, nodes: [] };
  const { quiet } = readIssues({ quietAssigned: { issueCount: 73, nodes: some }, quietCreated: none });
  assert.deepEqual([quiet.items.length, quiet.loaded, quiet.total], [50, 50, 73]);
  assert.ok(!("quiet" in readIssues({ quietAssigned: null, quietCreated: none })));
});
test("a note comes with an answer and goes with the next", () => {
  const start = { lists: null, asOf: null, loading: true, problem: null };
  const noted = feedStep(start, { type: "answer", lists: { a: 1 }, now: 5, problem: null, note: "More" });
  assert.equal(noted.note, "More");
  assert.equal(feedStep(noted, { type: "answer", lists: { a: 1 }, now: 6, problem: null }).note, undefined);
});

test("one pull request is asked for by its checked name, and only read", () => {
  const q = pullQuery("team/web.js", 40);
  assert.match(q, /^query \{/);
  assert.match(q, /repository\(owner: "team", name: "web\.js"\)/);
  assert.match(q, /pullRequest\(number: 40\)/);
  assert.match(q, /commits\(last: 20\)/);
  for (const [repo, number] of [['a/b"){x', 1], ["a", 1], ["a/b/c", 1], ["a/b", "1) x"], ["a/b", 1.5], ["a/b", -1]]) assert.throws(() => pullQuery(repo, number), /not one pull request/);
});
test("the details of a pull request, newest commit first", () => {
  const commit = (i) => ({ commit: { abbreviatedOid: `abc${i}`, messageHeadline: `Step ${i}`, committedDate: at(9 - i), author: { name: "Mia B", user: i === 2 ? { login: "mia" } : null } } });
  const p = readPull({ repository: { pullRequest: { body: "Why", author: { login: "mia" }, headRefName: "login", baseRefName: "main", assignees: { nodes: [{ login: "noor" }, null] }, labels: { nodes: [{ name: "bug" }] }, commits: { totalCount: 25, nodes: [commit(1), commit(2)] } } } });
  assert.deepEqual(p, { body: "Why", author: "mia", branch: "login", base: "main", assignees: ["noor"], labels: ["bug"], more: 23,
    commits: [{ id: "abc2", title: "Step 2", who: "mia", at: Date.parse(at(7)) }, { id: "abc1", title: "Step 1", who: "Mia B", at: Date.parse(at(8)) }] });
  assert.deepEqual(readPull({ repository: { pullRequest: { author: null, commits: null } } }), { body: "", author: "", branch: "", base: "", assignees: [], labels: [], more: 0, commits: [] });
  assert.equal(readPull({ repository: null }), null);
});
test("review opens the changed files", () => assert.equal(filesUrl({ url: "https://github.com/team/web/pull/40" }), "https://github.com/team/web/pull/40/files"));

test("the Board's list holds every open pull request of the person, newest first, with labels", () => {
  assert.match(MINE, /is:open archived:false is:pr author:@me/);
  assert.ok(!/mutation/.test(MINE));
  const labels = { nodes: [{ name: "web", color: "0e8a16" }, { name: "odd", color: "red;" }, null] };
  const { mine } = readMine({ mine: { issueCount: 60, nodes: [pull({ number: 31, updatedAt: at(5) }), pull({ number: 32, isDraft: true, labels, updatedAt: at(2) }), {}] } });
  assert.deepEqual([mine.items.map((i) => i.number), mine.total, mine.items[0].draft], [[32, 31], 60, true]);
  assert.deepEqual([mine.items[0].labels, mine.items[1].labels], [[{ name: "web", color: "#0e8a16" }, { name: "odd", color: null }], []]);
  assert.deepEqual(readMine({ mine: null }), {});
});
test("approved is said also where a repository asks for no review", () => {
  const said = (reviewDecision, ...states) => readMine({ mine: { nodes: [pull({ reviewDecision, latestReviews: { nodes: states.map((state) => ({ state })) } })] } }).mine.items[0].review;
  assert.deepEqual([said("APPROVED"), said("CHANGES_REQUESTED", "APPROVED"), said("REVIEW_REQUIRED", "APPROVED"), said(null, "APPROVED", "COMMENTED"), said(null, "APPROVED", "CHANGES_REQUESTED"), said(null, "COMMENTED"), said(null)],
    ["approved", "changes", "waiting", "approved", "changes", "waiting", "waiting"]);
});


test("a feed keeps its wait across pages, never asks a service that is off, and loads at once when it comes on", () => {
  const T = 1_000_000;
  const first = feedLook(undefined, { now: T, service: true, ready: true, visible: true });
  assert.deepEqual(first, { state: { tried: T, on: true }, load: true });
  // the page goes away and comes back within five minutes: no load
  const away = feedLook(first.state, { now: T + 1000, service: true, ready: false, visible: true });
  assert.deepEqual(away, { state: first.state, load: false });
  assert.deepEqual(feedLook(away.state, { now: T + 2000, service: true, ready: true, visible: true }), { state: first.state, load: false });
  assert.deepEqual(feedLook(first.state, { now: T + 299_999, service: true, ready: true, visible: true }).load, false);
  assert.deepEqual(feedLook(first.state, { now: T + 300_000, service: true, ready: true, visible: true }), { state: { tried: T + 300_000, on: true }, load: true });
  // a hidden window waits too
  assert.equal(feedLook(first.state, { now: T + 400_000, service: true, ready: true, visible: false }).load, false);
  // a service that is off never loads, even when asked to refresh
  const off = feedLook(first.state, { now: T + 1000, service: false, ready: true, visible: true });
  assert.deepEqual(off, { state: { tried: T, on: false }, load: false });
  assert.equal(feedLook(off.state, { now: T + 2000, service: false, ready: true, visible: true, force: true }).load, false);
  // when it comes on, it loads at once, whatever the wait
  assert.deepEqual(feedLook(off.state, { now: T + 3000, service: true, ready: true, visible: true }), { state: { tried: T + 3000, on: true }, load: true });
  // off from the start: the first load waits until the service is on
  const startOff = feedLook(undefined, { now: T, service: false, ready: true, visible: true });
  assert.deepEqual(startOff, { state: { tried: 0, on: false }, load: false });
  assert.deepEqual(feedLook(startOff.state, { now: T + 1000, service: true, ready: true, visible: true }), { state: { tried: T + 1000, on: true }, load: true });
  // a manual refresh works while the service is on, even from a page that is not showing
  assert.deepEqual(feedLook(first.state, { now: T + 1000, service: true, ready: false, visible: true, force: true }), { state: { tried: T + 1000, on: true }, load: true });
});

test("a service turned on while its page is away loads at once when the page shows; a first show loads at once too", () => {
  const T = 1_000_000;
  // off, then on while the page is away: the state still says off, so the first look on the page loads
  const loaded = feedLook(undefined, { now: T, service: true, ready: true, visible: true });
  const off = feedLook(loaded.state, { now: T + 1000, service: false, ready: true, visible: true });
  assert.deepEqual(off.state, { tried: T, on: false });
  const onAway = feedLook(off.state, { now: T + 2000, service: true, ready: false, visible: true });
  assert.deepEqual(onAway, { state: { tried: T, on: false }, load: false });
  const onHidden = feedLook(off.state, { now: T + 2500, service: true, ready: true, visible: false });
  assert.deepEqual(onHidden, { state: { tried: T, on: false }, load: false });
  assert.deepEqual(feedLook(onAway.state, { now: T + 3000, service: true, ready: true, visible: true }), { state: { tried: T + 3000, on: true }, load: true });
  // the GitHub list of Issues: never shown yet, then shown, then hidden and shown again within five minutes
  const unseen = feedLook(undefined, { now: T, service: true, ready: false, visible: true });
  assert.deepEqual(unseen, { state: { tried: 0, on: true }, load: false });
  const firstShow = feedLook(unseen.state, { now: T + 1000, service: true, ready: true, visible: true });
  assert.deepEqual(firstShow, { state: { tried: T + 1000, on: true }, load: true });
  const hidden = feedLook(firstShow.state, { now: T + 2000, service: true, ready: false, visible: true });
  assert.deepEqual(feedLook(hidden.state, { now: T + 3000, service: true, ready: true, visible: true }), { state: { tried: T + 1000, on: true }, load: false });
});
