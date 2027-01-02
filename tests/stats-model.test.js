import { test } from "node:test";
import assert from "node:assert/strict";
import { NEEDS_PYTHON } from "../mods/meoworc/platform-model.js";
import { readFileSync } from "node:fs";
import { barHeights, cost, dayLabel, dayTip, money, moment, priceText, readPrices, repoWords, sessionOf, sessionTokens, sessionWords, skillWords, summary, todayLine, tokens, usageProblem, workerLine, workerWords } from "../mods/meoworc/stats-model.js";

const shipped = JSON.parse(readFileSync(new URL("../mods/meoworc/prices.json", import.meta.url), "utf8"));
const { models } = readPrices(shipped, null);
const NOW = new Date(2026, 11, 30, 15).getTime(), TODAY = "2026-12-30", M = 1e6;
const row = (more = {}) => ({ day: TODAY, agent: "codex", session: "s1", model: "gpt-6.2-sol", long: false, fast: false, cwd: "/code/web", repo: "/code/web", replies: 1, input: 0, write5: 0, write1h: 0, cached: 0, output: 0, cost: null, ...more });
const data = (rows, more = {}) => ({ rows, sessions: {}, skills: [], limits: [], tasks: { plans: {}, done: {}, cards: {} }, skipped: 0, agents: { "claude-code": "ok", codex: "ok", opencode: "ok" }, ...more });
const sum = (d, more = {}) => summary(d, models, { range: "7", now: NOW, harness: "/vault/AI Harness", live: [], ...more });

test("cost of a short, a long and a fast request, and of both kinds of cache writes", () => {
  const both = { input: M, output: M };
  assert.deepEqual(cost(row(both), models), { dollars: 12, estimated: true });
  assert.equal(cost(row({ ...both, long: true }), models).dollars, 19);
  assert.equal(cost(row({ ...both, fast: true }), models).dollars, 24);
  assert.deepEqual(["write5", "write1h", "cached"].map((f) => cost(row({ model: "claude-opus-5-6", [f]: M }), models).dollars), [5, 8, 0.2]);
  assert.equal(cost(row({ model: "claude-opus-5-6", input: M, long: true }), models).dollars, 4); // no higher price for long ones
  assert.equal(cost(row({ model: "claude-haiku-5-5", input: M, long: true }), models).dollars, 0.5);
  assert.equal(cost(row({ model: "claude-sonnet-4-5-20250929", input: M }), models).dollars, 3);
  assert.equal(cost(row({ model: "claude-sonnet-4-6", input: M, fast: true }), models).dollars, null); // no fast price is known
  for (const model of ["codex-auto-review", "constructor", "__proto__", ""]) assert.equal(cost(row({ model, input: M }), models).dollars, null, model);
  assert.deepEqual(cost(row({ agent: "opencode", model: "kimi-k3", cost: 0.5 }), models), { dollars: 0.5, estimated: false });
});
test("the person's own prices win, a mistake in them is said", () => {
  const own = readPrices(shipped, '{"codex-auto-review": {"input": 1, "output": 2}, "gpt-6.2-sol": {"input": 3, "output": 4, "cached": 1}}');
  assert.equal(own.problem, null);
  assert.equal(cost(row({ model: "codex-auto-review", input: M, cached: M, output: M }), own.models).dollars, 4); // cached costs as input when it is not said
  assert.equal(cost(row({ cached: M }), own.models).dollars, 1);
  for (const text of ["{broken", "[]", '{"a": 5}', '{"a": {"input": "2", "output": 1}}', '{"a": {"input": -1, "output": 1}}']) {
    const r = readPrices(shipped, text);
    assert.match(r.problem, /meoworc-prices\.json/, text);
    assert.equal(cost(row({ input: M }), r.models).dollars, 2);
  }
});
test("each agent: new and cached tokens, dollars, and what is missing", () => {
  const s = sum(data([
    row({ input: 1000, write5: 200, write1h: 30, output: 4, cached: 9000 }), row({ model: "codex-auto-review", input: 500 }),
    row({ agent: "opencode", session: "o", model: "kimi-k3", input: 10, cost: 0.25 }), row({ agent: "opencode", session: "o", model: "free-one", input: 10, cost: 0 }),
    row({ day: "2026-12-01", input: M })]));
  const by = Object.fromEntries(s.agents.map((a) => [a.agent, a]));
  assert.deepEqual([by.codex.fresh, by.codex.cached, by.codex.estimated, by.codex.unpriced], [1734, 9000, true, ["codex-auto-review"]]);
  assert.deepEqual([by.opencode.dollars, by.opencode.estimated, by.opencode.zero], [0.25, false, ["free-one"]]);
  assert.deepEqual([s.total.estimated, s.total.unpriced], [true, 1]);
  assert.ok(Math.abs(s.total.dollars - by.codex.dollars - 0.25) < 1e-9);
  assert.equal(sum(data([row({ agent: "opencode", cost: 1, input: 1 })])).total.estimated, false);
  assert.equal(by["claude-code"].fresh, 0);
  assert.deepEqual(sum(data([], { agents: { "claude-code": "none", codex: "unreadable", opencode: "ok" } })).agents.map((a) => [a.agent, a.state]), [["opencode", "ok"], ["codex", "unreadable"], ["claude-code", "none"]]);
});
test("the days of a range, empty ones too", () => {
  const d = data([row({ input: M }), row({ day: "2026-12-24", input: M, agent: "opencode", cost: 1 }), row({ day: "2026-12-23", input: M })]);
  const week = sum(d), today = sum(d, { range: "today" }), month = sum(d, { range: "30" });
  assert.deepEqual([week.days.length, week.days[0].day, week.days.at(-1).day], [7, "2026-12-24", TODAY]);
  assert.deepEqual([week.days[0], week.days[1].dollars, week.days.at(-1).byAgent], [{ day: "2026-12-24", byAgent: { opencode: 1 }, dollars: 1, estimated: [], says: { opencode: "$1.00" } }, 0, { codex: 2 }]);
  assert.deepEqual([week.total.dollars, today.total.dollars, today.days.length, month.days.length, month.total.dollars], [3, 2, 7, 30, 5]);
  assert.equal(new Set(summary(d, models, { range: "30", now: new Date(2026, 10, 10, 0, 5).getTime(), live: [] }).days.map((x) => x.day)).size, 30);
});
test("agents and workers: helpers add to their session, the coordinator is one row", () => {
  const s = sum(data([
    row({ session: "a", input: 10 }), row({ session: "h1", input: 5 }), row({ session: "h2", input: 5 }), row({ session: "loop1", input: 1 }),
    row({ session: "c1", cwd: "/vault/AI Harness", input: 40 }), row({ agent: "opencode", session: "c2", cwd: "/vault/AI Harness", input: 2, cost: 1 }), row({ session: "near", cwd: "/vault/AI Harness 2", input: 3 }),
  ], { sessions: { "codex:a": { title: "Fix\nlogin  now", parent: null }, "codex:h1": { title: "x", parent: "a" }, "codex:h2": { title: "x", parent: "h1" }, "codex:loop1": { title: null, parent: "loop2" }, "codex:loop2": { title: null, parent: "loop1" } } }));
  assert.deepEqual(s.workers.map((w) => [w.name, w.fresh, w.agents]), [["C.A.T", 42, ["opencode", "codex"]], ["Fix login now", 20, ["codex"]], ["AI Harness 2", 3, ["codex"]], ["web", 1, ["codex"]]]);
});
test("five rows, ties always in the same order", () => {
  const rows = ["f", "b", "d", "a", "c", "e"].map((session) => row({ session, cwd: `/code/${session}`, repo: `/code/${session}`, input: 5 }));
  const names = (r) => [sum(data(r)).workers, sum(data(r)).repos].map((l) => l.map((x) => x.name).join(""));
  assert.deepEqual(names(rows), ["abcde", "abcde"]); assert.deepEqual(names([...rows].reverse()), ["abcde", "abcde"]);
});
test("a running worker has its own name, only with a single match", () => {
  const d = data([row({ session: "a" , input: 1}), row({ session: "b", input: 1 })], { sessions: { "codex:a": { title: "Fix the login page of the shop", parent: null }, "codex:b": { title: "Other", parent: null } } });
  const live = (title, more) => ({ agent: "codex", cwd: "/code/web", title, name: "fix-login", address: "t5", ...more });
  const of = (l) => sessionOf(l, d.sessions, d.rows);
  assert.deepEqual([of(live("Fix the login page of the shop")), of(live("✳ Fix the login page of the shop")), of(live("OC | Fix the login p…")), of(live("Fix the login p...")), of(live("Fix the login p")), of(live("")), of(live("…")), of(live("Other", { cwd: "/x" })), of(live("Other", { agent: "pi" }))],
    ["codex:a", "codex:a", "codex:a", "codex:a", null, null, null, null, null]);
  assert.deepEqual(sum(d, { live: [live("Other")] }).workers.map((w) => [w.name, w.address]), [["Fix the login page of the shop", null], ["fix-login", "t5"]].sort((a, b) => (a[0] < b[0] ? -1 : 1)));
  const twice = data(d.rows, { sessions: { "codex:a": { title: "Same", parent: null }, "codex:b": { title: "Same", parent: null } } });
  assert.equal(sessionOf(live("Same"), twice.sessions, twice.rows), null);
});
test("repos by replies, always of 7 days; skills over all agents", () => {
  const d = data([row({ day: "2026-12-24", replies: 9 }), row({ day: "2026-12-23", replies: 500, repo: "/code/old" }), row({ agent: "opencode", repo: "/code/web", replies: 2, cost: 0 }), row({ repo: "/a/web", replies: 3 }), row({ repo: "/none", replies: 0, input: 1 }), row({ repo: "/vault/AI Harness", replies: 99 })],
    { skills: [{ day: TODAY, agent: "codex", name: "ui", count: 2 }, { day: TODAY, agent: "opencode", name: "ui", count: 3 }, { day: TODAY, agent: "codex", name: "constructor", count: 1 }, { day: "2026-12-01", agent: "codex", name: "old", count: 9 }] });
  for (const range of ["today", "7", "30"]) assert.deepEqual(sum(d, { range }).repos.map((r) => [r.name, r.replies, r.agents]), [["AI Harness", 99, ["codex"]], ["code/web", 11, ["opencode", "codex"]], ["a/web", 3, ["codex"]]]);
  assert.deepEqual(sum(d).skills, [{ name: "ui", count: 5, agents: ["opencode", "codex"] }, { name: "constructor", count: 1, agents: ["codex"] }]);
});
test("limits, tasks and notes", () => {
  const limits = [{ agent: "claude-code", minutes: 300, percent: 41.4, resets: NOW + 1, at: NOW - 60e3 }, { agent: "codex", minutes: 43200, percent: 55, resets: NOW - 1, at: NOW - 9e8 }, { agent: "codex", minutes: 90, percent: 130, resets: null, at: NOW }];
  const s = sum(data([], { limits, tasks: { plans: { [TODAY]: 2 }, done: { "2026-12-29": 1 }, cards: { [TODAY]: 4 } }, skipped: 2, partial: true, agents: { "claude-code": "ok", codex: "unreadable", opencode: "ok" } }), { live: [{ agent: "antigravity", name: "x", label: "Antigravity" }] });
  assert.deepEqual(s.limits.map((l) => [l.label, l.percent, l.over]), [["5 hours", 41, false], ["30 days", 0, true], ["90 minutes", 100, false]]);
  assert.deepEqual(s.tasks.at(-1), { day: TODAY, plans: 2, done: 0, items: 4 });
  assert.equal(s.tasks.at(-2).done, 1);
  assert.deepEqual(s.notes, ["Still reading older sessions. The numbers grow at the next load.", "2 sessions could not be read, or only in part.", "Codex's records could not be read.", "Antigravity keeps no usage records that can be read here."]);
});
test("amounts in words", () => {
  assert.deepEqual([0, 0.004, 0.005, 14.2, 999.999, 1234.4, null].map(money), ["$0.00", "<$0.01", "$0.01", "$14.20", "$1,000", "$1,234", "no price"]);
  assert.deepEqual([0, 950, 999.6, 12_345, 999_600, 2_140_000, 45_600_000, 1_158_000_000].map(tokens), ["0", "950", "1K", "12K", "1M", "2.1M", "46M", "1.2B"]);
});
test("tokens: the edges under 999, 999950, 999999999, and T above B", () => {
  assert.deepEqual([999, 999.4, 999.5, 999_400, 999_499_999, 999_500_000, 999_950, 999_999_999].map(tokens),
    ["999", "999", "1K", "999K", "999M", "1B", "1M", "1B"]);
  assert.deepEqual([1_495_000_000, 9_949_000_000, 9_950_000_000].map(tokens), ["1.5B", "9.9B", "10B"]);
  // A thousand billion is a T now, with the same edges as each unit below it.
  assert.deepEqual([999_499_999_999, 999_500_000_000, 999_999_999_999, 1e12, 1_500_000_000_000, 9_949_000_000_000, 9_950_000_000_000, 12_000_000_000_000].map(tokens),
    ["999B", "1T", "1T", "1T", "1.5T", "9.9T", "10T", "12T"]);
});
test("10 000 rows are quick", () => {
  const rows = Array.from({ length: 10_000 }, (_x, i) => row({ session: `s${i % 900}`, input: i, day: `2026-12-${String(1 + (i % 30)).padStart(2, "0")}` }));
  const d = data(rows, { sessions: Object.fromEntries(Array.from({ length: 900 }, (_x, i) => [`codex:s${i}`, { title: `t${i}`, parent: i % 3 ? `s${i - 1}` : null }])) });
  const live = Array.from({ length: 20 }, (_x, i) => ({ agent: "codex", cwd: "/code/web", title: `t${i}`, name: "n" }));
  // On Windows process.cpuUsage() comes from GetProcessTimes (libuv's uv_getrusage), whose clock counts in
  // steps of about 15.6 ms: one run of sum() is shorter than a step and a single delta is off by steps
  // (47, 63 ms...), not by the work it did. One run also pays for warming up. So warm up once, then time a
  // batch of runs together and divide: the step error is spread over the whole batch.
  sum(d, { range: "30", live });
  const RUNS = 20;
  const start = process.cpuUsage();
  for (let i = 0; i < RUNS; i++) sum(d, { range: "30", live });
  const used = process.cpuUsage(start);
  const each = (used.user + used.system) / 1000 / RUNS;
  assert.ok(each < 50, `${each.toFixed(1)} ms per run`);
});
test("bars: parts add up, small amounts can be seen, nothing gives nothing", () => {
  const day = (byAgent) => ({ day: TODAY, byAgent, dollars: Object.values(byAgent).reduce((a, b) => a + b, 0) });
  const bars = barHeights([day({ codex: 6, opencode: 2 }), day({ "claude-code": 4 }), day({}), day({ codex: 0.001 }), day({ codex: 7.99, opencode: 0.001, "claude-code": 0.009 })], 100);
  assert.deepEqual(bars.slice(0, 4), [[{ agent: "opencode", h: 25 }, { agent: "codex", h: 75 }], [{ agent: "claude-code", h: 50 }], [], [{ agent: "codex", h: 2 }]]);
  assert.deepEqual(bars[4].map((b) => b.h), [2, 96, 2]);
  assert.deepEqual(barHeights([day({}), day({})], 100), [[], []]);
});
test("prices and days in words", () => {
  const p = (dollars, estimated = false, unpriced = [], zero = []) => priceText({ dollars, estimated, unpriced, zero });
  assert.deepEqual([p(3.2, true), p(3.2), p(0, false, ["x"]), p(1, true, ["x"]), p(1, false, ["x", "y"]), p(0), p(0, false, [], ["z"]), p(1, false, [], ["z"])],
    ["$3.20 est.", "$3.20", "no price", "$1.00 est. + 1 model without a price", "$1.00 + 2 models without a price", "$0.00", "$0 recorded", "$1.00 + 1 model recorded as $0"]);
  assert.deepEqual([dayLabel("2026-12-30", 7), dayLabel("2026-12-30", 30), dayLabel("2026-12-30")], ["Wed", "30", "Wed 30 Dec"]);
});
test("a moment is a time today, and a date on other days", () => {
  assert.deepEqual([moment(new Date(2026, 11, 30, 9, 5).getTime(), NOW), moment(new Date(2026, 11, 29, 23, 59).getTime(), NOW), moment(new Date(2027, 0, 8, 9).getTime(), NOW)], ["09:05", "29 Dec", "8 Jan"]);
});
test("every problem has a sentence", () => {
  assert.equal(usageProblem({ ok: true }), null);
  assert.match(usageProblem({ ok: false, problem: "time" }), /too long/);
  assert.match(usageProblem({ ok: false, problem: "odd", detail: "PermissionError" }), /could not be counted \(PermissionError\)/);
  assert.match(usageProblem(new Error("No such file or directory (os error 2)")), /python3/);
  assert.match(usageProblem(new Error(NEEDS_PYTHON)), /This needs Python 3, which is not installed/);
  assert.doesNotMatch(usageProblem(new Error(NEEDS_PYTHON)), /python3/);
  assert.match(usageProblem(new Error("Unexpected end of JSON input")), /python3/);
  assert.match(usageProblem(new Error("timed out")), /too long/);
  assert.doesNotMatch(usageProblem({ ok: false, problem: "odd", detail: "a\nb" }), /\n/);
});
test("the words of the leaderboards", () => {
  const w = { fresh: 1_200_000, cached: 60_000_000, dollars: 3.1, estimated: true, unpriced: [], zero: [], agents: ["codex"] };
  assert.equal(workerWords(w), "1.2M new · 60M cached · $3.10 est.");
  assert.equal(workerWords({ ...w, dollars: 0, estimated: false, unpriced: ["x"] }), "1.2M new · 60M cached · no price");
  assert.deepEqual([repoWords({ replies: 212, agents: ["opencode", "codex", "claude-code"] }), repoWords({ replies: 1, agents: ["codex"] })], ["212 replies · 3 agents", "1 reply · Codex"]);
  assert.equal(skillWords({ count: 14, agents: ["opencode", "codex"] }), "OpenCode, Codex");
});
test("titles are one line of at most 200 characters", () => {
  const long = data([row({ session: "a", input: 1 })], { sessions: { "codex:a": { title: `a\n\u202e**b**\t${"x".repeat(5000)}`, parent: null } } });
  const [{ name }] = sum(long).workers;
  assert.equal(name.length, 200); assert.ok(name.startsWith("a **b** xxx"));
});
test("the coordinator is always on the list, below when it used little", () => {
  const rows = ["a", "b", "c", "d", "e", "f"].map((session, i) => row({ session, cwd: `/code/${session}`, input: 100 - i }));
  const s = sum(data([...rows, row({ session: "k", cwd: "/vault/AI Harness", input: 1 })]));
  assert.deepEqual(s.workers.map((w) => w.name), ["a", "b", "c", "d", "e", "C.A.T"]);
});
test("Inbox items are cards and what came from Slack and Jira", () => {
  const s = sum(data([], { tasks: { plans: { [TODAY]: 1 }, done: {}, cards: { [TODAY]: 2 } } }), { arrivals: { "slack:a": TODAY, "jira:b": TODAY, "slack:c": "2026-12-29", "slack:d": "2026-11-01" } });
  assert.deepEqual(s.tasks.slice(-2), [{ day: "2026-12-29", plans: 0, done: 0, items: 1 }, { day: TODAY, plans: 1, done: 0, items: 4 }]);
});
test("today on the Board", () => {
  const line = (rows, more) => todayLine(data(rows, more), models, NOW);
  assert.equal(line([row({ input: 2 * M, output: 0.01 * M }), row({ day: "2026-12-29", input: M })]), "$4.10 est. today");
  assert.equal(line([row({ agent: "opencode", cost: 0.25, input: 5 })]), "$0.25 today");
  assert.equal(line([row({ model: "codex-auto-review", input: 5 })]), "no price today");
  assert.equal(line([]), "$0.00 today");
  assert.equal(line([row({ input: M }), row({ model: "codex-auto-review", input: 51 * M })]), "$2.00 est. today + 1 model without a price");
  assert.equal(line([row({ agent: "opencode", model: "free-one", cost: 0, input: 9 * M })]), "$0 recorded today");
  assert.equal(line([row({ input: M })], { agents: { "claude-code": "ok", codex: "ok", opencode: "unreadable" } }), "$2.00 est. today + OpenCode not read");
  assert.equal(line([], { agents: { "claude-code": "none", codex: "none", opencode: "none" } }), null);
  assert.equal(line([], { agents: { "claude-code": "ok", codex: "none", opencode: "unreadable" } }), null); // a zero would not be certain
});
test("a worker's own session, only when that is certain", () => {
  const at = (address, title, more = {}) => ({ agent: "codex", address, title, cwd: "/code/web", ...more });
  const d = data([row({ session: "a", input: M, cached: 2 * M }), row({ session: "b", input: 0.5 * M, day: "2026-12-10" }), row({ session: "c", input: 9 * M })],
    { sessions: { "codex:a": { title: "Add login", parent: null }, "codex:b": { title: "A helper", parent: "a" }, "codex:c": { title: "Other", parent: null }, "codex:d": { title: "New", parent: null } } });
  const line = (address, live) => workerLine(d, models, address, live);
  assert.equal(line("t1", [at("t1", "Add login"), at("t2", "Other")]), `1.5M new · 2M cached · ${money(cost(row({ input: 1.5 * M, cached: 2 * M }), models).dollars)} est.`);
  assert.equal(line("t1", [at("t1", "Add login"), at("t2", "Add login")]), null);
  assert.equal(line("t1", [at("t1", "Something else")]), null);
  assert.equal(line("box/t1", [at("t1", "Add login")]), null);
  assert.equal(line("t1", [at("t1", "New")]), null);
});
test("the sidebar's token number is the worker panel's new tokens, helpers included, and the Statistics large number", () => {
  const at = (address, title, more = {}) => ({ agent: "codex", address, title, cwd: "/code/web", ...more });
  const d = data([
    row({ session: "a", input: 1_000_000, cached: 29_000_000 }),
    row({ session: "h1", cwd: "/code/web", input: 200_000, cached: 1_000_000 }), // a helper of a
    row({ session: "c", input: 820, cached: 999 }), // another session
    row({ session: "z", cached: 4_000_000 }), // cached only: no new tokens
  ], { sessions: { "codex:a": { title: "Add login", parent: null }, "codex:h1": { title: "A helper", parent: "a" }, "codex:c": { title: "Other", parent: null }, "codex:z": { title: "Cached only", parent: null } } });
  const live = [at("t1", "Add login"), at("t2", "Other"), at("t3", "Cached only")];
  const tok = sessionTokens(d, models, "t1", live);
  assert.deepEqual(tok, { fresh: 1_200_000, cached: 30_000_000 }, "the helper's tokens count with its session's");
  assert.equal(tokens(tok.fresh), "1.2M");
  assert.equal(sessionWords(tok), "1.2M new tokens, 30M cached in this session");
  // One session sum feeds all three: the worker panel's line starts with the same new tokens, and Statistics'
  // worker leaderboard shows the same fresh number big.
  assert.match(workerLine(d, models, "t1", live), /^1\.2M new · 30M cached · /);
  const w = summary(d, models, { range: "7", now: NOW, live }).workers.find((x) => x.address === "t1");
  assert.equal(w.fresh, tok.fresh);
  assert.equal(tokens(w.fresh), tokens(tok.fresh));
  // A bare small number: 820 stays 820, its cached tokens still said in the words.
  const small = sessionTokens(d, models, "t2", live);
  assert.deepEqual(small, { fresh: 820, cached: 999 });
  assert.equal(tokens(small.fresh), "820");
  assert.equal(sessionWords(small), "820 new tokens, 999 cached in this session");
  // Cached only: nothing new, so no number; a worker's line still exists for its price.
  assert.equal(sessionTokens(d, models, "t3", live), null);
  assert.match(workerLine(d, models, "t3", live), /^0 new · 4M cached · /);
  // Not certain which session, another machine, or nothing recorded: no number at all (never "0").
  assert.equal(sessionTokens(d, models, "t9", live), null);
  assert.equal(sessionTokens(d, models, "t1", [at("t1", "Add login"), at("t2", "Add login")]), null);
  assert.equal(sessionTokens(d, models, "box/t1", live), null);
  assert.equal(sessionTokens(data([]), models, "t1", [at("t1", "Add login")]), null);
});
test("a session over two days: the sidebar and worker panel count the whole session, Statistics counts the chosen time", () => {
  const live = [{ agent: "codex", address: "t1", title: "Add login", cwd: "/code/web" }];
  const d = data([
    row({ session: "s1", day: TODAY, input: 500_000, replies: 1 }),
    row({ session: "s1", day: "2026-12-29", input: 1_000_000, replies: 1 }),
  ], { sessions: { "codex:s1": { title: "Add login", parent: null } } });
  // The sidebar row and the worker panel: the whole session in the loaded records, every day it has there.
  assert.deepEqual(sessionTokens(d, models, "t1", live), { fresh: 1_500_000, cached: 0 });
  assert.match(workerLine(d, models, "t1", live), /^1\.5M new /);
  // Statistics: what was used in the chosen time. Today is only today's row; 7 days covers both.
  const of = (range) => summary(d, models, { range, now: NOW, live }).workers.find((w) => w.address === "t1");
  assert.equal(of("today").fresh, 500_000);
  assert.equal(tokens(of("today").fresh), "500K");
  assert.equal(of("7").fresh, 1_500_000);
});
test("two coordinator sessions: Statistics puts C.A.T's sessions together, the sidebar row shows the live one", () => {
  const vault = "/vault/AI Harness";
  const live = [{ agent: "codex", address: "t1", title: "Plan this week", cwd: vault, name: "C.A.T" }];
  const d = data([
    row({ session: "old", cwd: vault, input: 2_000_000, replies: 2 }),
    row({ session: "now", cwd: vault, input: 300_000, replies: 1 }),
  ], { sessions: { "codex:old": { title: "Plan last week", parent: null }, "codex:now": { title: "Plan this week", parent: null } } });
  // C.A.T's sidebar row and the worker panel: the session running in its terminal.
  assert.deepEqual(sessionTokens(d, models, "t1", live), { fresh: 300_000, cached: 0 });
  assert.match(workerLine(d, models, "t1", live), /^300K new /);
  // Statistics: C.A.T's row is every session in the notes folder together, for the chosen days.
  const s = summary(d, models, { range: "7", now: NOW, harness: vault, live });
  const cat = s.workers.filter((w) => w.key === "coordinator");
  assert.equal(cat.length, 1, "one C.A.T row, never one per session");
  assert.equal(cat[0].name, "C.A.T");
  assert.equal(cat[0].fresh, 2_300_000);
  assert.equal(s.workers.find((w) => w.address === "t1"), undefined, "the live session is not a row of its own beside it");
});
test("an own price keeps what it does not name, and counts for fast requests too", () => {
  const { models: own, problem } = readPrices(shipped, '{"nope": {"input": 1, "cached": 0.1, "output": 4}, "gpt-6.2-sol": {"input": 3, "output": 10}, "gpt-5.5": {"input": 5, "output": 30}, "twice": {"input": 1, "output": 1, "fast": 2}}');
  const of = (model, more) => cost(row({ model, input: M, ...more }), own).dollars;
  assert.equal(problem, null);
  assert.deepEqual([of("nope", { fast: true }), of("gpt-6.2-sol"), of("gpt-6.2-sol", { fast: true }), of("gpt-6.2-sol", { input: 0, cached: M }), of("gpt-6.2-sol", { long: true }), of("gpt-5.5", { fast: true }), of("twice", { fast: true })], [1, 3, 6, 0.1, 4, 5, 2]);
});
test("a model without a fast price is named so", () => {
  const s = sum(data([row({ model: "gpt-5.5", input: M, fast: true })]));
  assert.deepEqual(s.agents.find((a) => a.agent === "codex").unpriced, ["gpt-5.5 in fast mode"]);
});
test("saved numbers show although the agent's records are gone or locked", () => {
  const s = sum(data([row({ input: M })], { agents: { "claude-code": "none", codex: "none", opencode: "unreadable" } }));
  assert.deepEqual(s.agents.map((a) => [a.agent, a.state, a.kept]), [["opencode", "unreadable", false], ["codex", "none", true], ["claude-code", "none", false]]);
});
test("a day says which of its costs are estimates", () => {
  const s = sum(data([row({ agent: "opencode", cost: 1, input: 5 }), row({ input: M, day: "2026-12-29" })]), { range: "today" });
  assert.equal(s.total.estimated, false);
  assert.deepEqual(s.days.slice(-2).map((d) => d.estimated), [["codex"], []]);
});
test("the total and each day say what they leave out", () => {
  const none = row({ model: "codex-auto-review", input: 51 * M }), free = row({ agent: "opencode", model: "free-one", cost: 0, input: 5 }), paid = row({ input: M });
  const of = (...rows) => { const s = sum(data(rows), { range: "today" }); return [s.total.text, s.total.leftOut, dayTip(s.days.at(-1), s.agents)]; };
  assert.deepEqual(of(none), ["no price", "", "Wed 30 Dec · Codex no price"]);
  assert.deepEqual(of(free), ["$0 recorded", "", "Wed 30 Dec · OpenCode $0 recorded"]);
  assert.deepEqual(of(none, free, paid), ["$2.00", "1 model without a price + 1 model recorded as $0", "Wed 30 Dec · OpenCode $0 recorded · Codex $2.00 est. + 1 model without a price"]);
  assert.deepEqual(of(), ["$0.00", "", "Wed 30 Dec · nothing"]);
});
