import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { WIN, homeEnv, privateRights, pythonSpawn, readOnlyFolder, unreadableFile } from "./helpers.mjs";
import { claudeTitle, codexCount, codexMeta, codexRecord, codexSkill, codexTier, codexTurn, ocReply, person, reply, SECRET } from "./stand-ins/records.mjs";

const helper = fileURLToPath(new URL("../mods/meoworc/usage.py", import.meta.url));
const DAY = 86_400_000, NOON = new Date().setHours(12, 0, 0, 0) - DAY; // yesterday
const dayOf = (t) => new Date(t).toLocaleDateString("sv");
const A = "aaaaaaaa-0000-4000-8000-000000000001", B = "bbbbbbbb-0000-4000-8000-000000000002";

async function load(p, { env = {}, harness, kill } = {}) {
  const child = pythonSpawn([helper, "load", join(p.home, "saved"), ...(harness ? [harness] : [])], { env: homeEnv(p.home, env) });
  let out = "", err = "";
  child.stdout.on("data", (d) => { out += d; }); child.stderr.on("data", (d) => { err += d; });
  if (kill) setTimeout(() => child.kill("SIGKILL"), kill);
  await new Promise((done) => child.on("close", done));
  if (kill) return null;
  assert.equal(err, "");
  const answer = JSON.parse(out);
  assert.equal(answer.ok, true, out);
  return answer;
}
const FIELDS = ["replies", "input", "write5", "write1h", "cached", "output"];
const sums = (rows) => FIELDS.map((f) => rows.reduce((n, r) => n + r[f], 0));
const saved = (p) => join(p.home, "saved", "totals.json");

describe("usage", { concurrency: 4 }, () => {
test("OpenCode's database is read from OPENCODE_DB when it is set", async () => {
  const p = person(), db = p.opencode({
    sessions: [{ id: "ses_1", directory: "/none", title: "T", cost: 0, time_created: NOON, time_updated: NOON }],
    messages: [ocReply("m1", "ses_1", NOON, [1, 0, 0, 0, 0], 0)],
  });
  const moved = join(p.home, "custom", "opencode.db");
  mkdirSync(dirname(moved), { recursive: true });
  renameSync(db, moved);
  const { agents, rows } = await load(p, { env: { OPENCODE_DB: moved } });
  assert.equal(agents.opencode, "ok");
  assert.deepEqual([rows.length, rows[0].agent], [1, "opencode"]);
});
test("a reply written on three lines counts once, and a helper's tokens belong to its session", async () => {
  const p = person(), r = reply("m1", NOON);
  p.claude(A, [r, r, claudeTitle("Fix login"), r, reply("m2", NOON + 1000), reply("s", NOON, [0, 0, 0, 0, 0], { model: "<synthetic>" })]);
  p.claude(A, [reply("m3", NOON, [1, 2, 3, 4, 5])], "h1");
  const { rows, sessions, agents } = await load(p);
  assert.deepEqual(sums(rows), [3, 21, 4, 85, 603, 42]);
  assert.deepEqual([rows[0].agent, rows[0].model, rows[0].cwd, rows[0].day, rows[0].cost, rows[0].fast, rows[0].long], ["claude-code", "claude-opus-5-6", "/none/shop", dayOf(NOON), null, false, false]);
  assert.deepEqual(sessions[`claude-code:${A}`], { title: "Fix login", parent: null });
  assert.equal(sessions["claude-code:agent-h1"].parent, A);
  assert.deepEqual(agents, { "claude-code": "ok", codex: "none", opencode: "none" });
});
test("a copy of another session's replies is not counted, a fast reply is kept apart", async () => {
  const p = person();
  p.claude(A, [reply("m1", NOON, undefined, { line: { forkedFrom: { sessionId: B, messageUuid: "u" } } }), reply("m2", NOON, undefined, { speed: "fast" }), reply("m3", NOON)]);
  const { rows } = await load(p);
  assert.deepEqual(rows.map((r) => [r.fast, r.replies]).sort(), [[false, 1], [true, 1]]);
});
test("each reply counts on its local day", async () => {
  const p = person(), year = new Date().getUTCFullYear(), utc = (s) => Date.parse(s);
  if (!WIN) {
    const d = new Date(Date.now() - 5 * DAY).toISOString().slice(0, 10), next = new Date(Date.parse(d) + DAY).toISOString().slice(0, 10);
    p.claude(A, [reply("m1", utc(`${d}T16:59:00Z`)), reply("m2", utc(`${d}T17:01:00Z`))]); // 23:59 and 00:01 in Jakarta
    assert.deepEqual((await load(p, { env: { TZ: "Asia/Jakarta" } })).rows.map((r) => r.day).sort(), [d, next]);
  } else {
    // Windows cannot be handed another time zone: two replies either side of this computer's own midnight.
    const midnight = new Date(); midnight.setHours(0, 0, 0, 0); midnight.setDate(midnight.getDate() - 5);
    const before = midnight.getTime() - 60_000, after = midnight.getTime() + 60_000;
    p.claude(A, [reply("m1", before), reply("m2", after)]);
    assert.deepEqual((await load(p)).rows.map((r) => r.day).sort(), [dayOf(before), dayOf(after)]);
  }
  // The day of a clock change, asked of the function itself: such a day may be months away.
  const child = pythonSpawn(["-c", "import sys; sys.dont_write_bytecode=True; sys.path.insert(0,sys.argv[1]); import usage; print(*[usage.day_of(x) for x in sys.argv[2:]])", dirname(helper), `${year}-03-29T00:30:00Z`, "2026-03-28T23:30:00Z", "2026-03-29T21:59:00Z", "2026-03-29T22:01:00Z"], { env: homeEnv(process.env.HOME ?? "", WIN ? {} : { TZ: "Europe/Berlin" }) });
  let out = ""; child.stdout.on("data", (x) => { out += x; }); await new Promise((done) => child.on("close", done));
  assert.deepEqual(out.trim().split(" ").slice(1), WIN
    ? ["2026-03-28T23:30:00Z", "2026-03-29T21:59:00Z", "2026-03-29T22:01:00Z"].map((t) => dayOf(Date.parse(t)))
    : ["2026-03-29", "2026-03-29", "2026-03-30"]);
});
test("Codex: records count once by response, and only the session's own", async () => {
  const p = person();
  p.codex(A, [codexMeta(A, NOON), codexTurn(NOON), codexRecord(NOON, A, "r1", [100, 60, 7]), codexCount(NOON, [100, 60, 7], [100, 60, 7]), codexRecord(NOON, A, "r1", [100, 60, 7]),
    codexRecord(NOON, B, "r0", [900, 0, 9]), codexRecord(NOON, A, "r2", [272001, 272000, 1]), codexRecord(NOON, A, "r3", [272000, 272000, 1])]);
  const { rows } = await load(p);
  assert.deepEqual(sums(rows), [3, 41, 0, 0, 544060, 9]); // input leaves out what was cached
  assert.deepEqual(rows.map((r) => [r.long, r.replies]).sort(), [[false, 2], [true, 1]]);
});
test("Codex without records: repeated totals, totals that start again, a fork", async () => {
  const p = person(), one = codexCount(NOON, [100, 50, 10], [100, 50, 10]), two = codexCount(NOON + 1000, [200, 150, 20], [300, 200, 30]);
  p.codex(A, [codexMeta(A, NOON), codexTurn(NOON, "gpt-6-sol"), codexCount(NOON, null), one, one, two, codexCount(NOON + 2000, [50, 0, 5], [50, 0, 5])]);
  p.codex(B, [codexMeta(B, NOON + 5000, { forked_from_id: A }), codexMeta(A, NOON + 5000), codexTurn(NOON + 5000), one, one, two, codexCount(NOON + 9000, [10, 0, 1], [310, 200, 31])]);
  const { rows, sessions } = await load(p);
  const of = (id) => sums(rows.filter((r) => r.session === id));
  assert.deepEqual([of(A), of(B)], [[3, 150, 0, 0, 200, 35], [1, 10, 0, 0, 0, 1]]);
  assert.equal(rows.find((r) => r.session === A).model, "gpt-6-sol");
  assert.equal(sessions[`codex:${B}`].parent, null); // a fork is a session of its own
});
test("Codex: requests in its fast mode are kept apart", async () => {
  const p = person(), r = (n) => codexRecord(NOON + n, A, `r${n}`, [10, 0, 1]);
  p.codex(A, [codexMeta(A, NOON), codexTurn(NOON), r(1), codexTier(NOON, "priority"), r(2), r(3), codexTier(NOON, "default"), r(4), codexTier(NOON, "fast"), r(5), codexTier(NOON, null), r(6)]);
  assert.deepEqual((await load(p)).rows.map((x) => [x.fast, x.replies]).sort(), [[false, 3], [true, 3]]);
});
test("Codex: helpers, names, moved files", async () => {
  const p = person();
  const from = p.codex(A, [codexMeta(A, NOON), codexTurn(NOON), codexCount(NOON, [5, 0, 5], [5, 0, 5])]);
  p.codex(B, [codexMeta(B, NOON, { source: { subagent: { thread_spawn: { parent_thread_id: A, depth: 1 } } } }), codexTurn(NOON), codexCount(NOON, [5, 0, 5], [5, 0, 5])]);
  p.put(".codex/session_index.jsonl", `{"id":"${A}","thread_name":"Old"}\n{"id":"${A}","thread_name":"New name"}\n`);
  const first = await load(p);
  assert.deepEqual([first.sessions[`codex:${A}`], first.sessions[`codex:${B}`].parent], [{ title: "New name", parent: null }, A]);
  mkdirSync(join(p.home, ".codex/archived_sessions"));
  renameSync(from, join(p.home, ".codex/archived_sessions", basename(from)));
  assert.deepEqual(sums((await load(p)).rows), sums(first.rows));
});
test("OpenCode: thinking is output, a compaction counts, the left-over cost is on the first day", async () => {
  const p = person(), s = { id: "ses_1", directory: "/none/web", title: "Build", cost: 0.5, time_created: NOON - DAY, time_updated: NOON };
  p.opencode({ sessions: [s, { ...s, id: "ses_2", parent_id: "ses_1", cost: 0 }], messages: [
    ocReply("m1", "ses_1", NOON, [10, 20, 30, 40, 5], 0.3), ocReply("c1", "ses_1", NOON, [1, 1, 0, 0, 0], 0.1, { type: "compaction" }),
    { ...ocReply("u1", "ses_1", NOON, [0, 0, 0, 0, 0], 0), type: "user", data: { text: SECRET } }, ocReply("m2", "ses_2", NOON, [7, 0, 0, 0, 0], 0)] });
  const { rows, sessions } = await load(p), own = rows.filter((r) => r.session === "ses_1");
  assert.deepEqual(sums(own), [2, 11, 5, 0, 40, 51]);
  assert.deepEqual(own.map((r) => [r.day, Number(r.cost.toFixed(6)), r.replies]).sort(), [[dayOf(NOON - DAY), 0.1, 0], [dayOf(NOON), 0.4, 2]]);
  assert.equal(rows.find((r) => r.session === "ses_2").cost, 0); // recorded as 0, which is not "unknown"
  assert.deepEqual(sessions["opencode:ses_2"], { title: "Build", parent: "ses_1" });
});
test("OpenCode: old tables, no message twice, a fork without its parent's messages", async () => {
  const p = person(), s = { id: "ses_1", directory: "/none/web", title: "T", cost: 1, time_created: NOON, time_updated: NOON };
  const old = (id, session) => ({ id, session_id: session, time_created: NOON, time_updated: NOON, data: { role: "assistant", modelID: "kimi-k3", providerID: "a", cost: 1, tokens: { input: 1, output: 2, reasoning: 3, cache: { read: 4, write: 0 } } } });
  p.opencode({ sessions: [s, { ...s, id: "ses_f", fork_session_id: "ses_1", cost: 3 }],
    messages: [ocReply("m1", "ses_1", NOON, [1, 2, 3, 4, 0], 1), ocReply("f0", "ses_f", NOON - 9000, [100, 0, 0, 0, 0], 2), ocReply("f1", "ses_f", NOON + 9000, [5, 0, 0, 0, 0], 1)],
    old: { sessions: [s, { ...s, id: "ses_0" }], messages: [old("m1", "ses_1"), old("m0", "ses_0")] } });
  const { rows } = await load(p), of = (id) => rows.filter((r) => r.session === id);
  assert.deepEqual([sums(of("ses_1")), sums(of("ses_0")), sums(of("ses_f"))], [[1, 1, 0, 0, 4, 5], [1, 1, 0, 0, 4, 5], [1, 5, 0, 0, 0, 0]]);
  assert.equal(of("ses_f").reduce((n, r) => n + r.cost, 0), 1);
  const q = person();
  q.opencode({ onlyOld: true, old: { sessions: [s], messages: [old("m1", "ses_1")] } });
  assert.deepEqual(sums((await load(q)).rows), [1, 1, 0, 0, 4, 5]);
});
test("OpenCode's database opens when it is closed in a read-only folder, and is not changed", async () => {
  const p = person(), db = p.opencode({ sessions: [{ id: "ses_1", directory: "/none", title: "T", cost: 0, time_created: NOON, time_updated: NOON }], messages: [ocReply("m1", "ses_1", NOON, [1, 0, 0, 0, 0], 0)] });
  const before = [readFileSync(db).toString("hex"), readdirSync(dirname(db)).sort()];
  const writeAgain = readOnlyFolder(dirname(db));
  try { assert.deepEqual(sums((await load(p)).rows), [1, 1, 0, 0, 0, 0]); } finally { writeAgain(); }
  assert.deepEqual([readFileSync(db).toString("hex"), readdirSync(dirname(db)).sort()], before);
  writeFileSync(db, "this is no database");
  const broken = await load(p);
  assert.equal(broken.agents.opencode, "unreadable");
  assert.deepEqual(sums(broken.rows), [1, 1, 0, 0, 0, 0]); // what was known stays
});
test("skills of all three", async () => {
  const p = person(), use = (id, skill) => reply(id, NOON, undefined, { content: [{ type: "tool_use", id: `t-${id}`, name: "Skill", input: { skill, args: SECRET } }] });
  p.claude(A, [use("m1", "review"), use("m1", "review"), use("m2", "review"), reply("m3", NOON, undefined, { content: [{ type: "text", text: '"name":"Skill" is a tool' }] })]);
  p.codex(A, [codexMeta(A, NOON), codexTurn(NOON), codexSkill(NOON, "ui"), codexCount(NOON, [1, 0, 1], [1, 0, 1])]);
  const part = (id, name, input, at = NOON) => ({ message_id: "m1", session_id: "ses_1", ordinal: Number(id), type: "tool", time_created: at, time_updated: at, data: { name, state: { status: "completed", input } } });
  p.opencode({ sessions: [{ id: "ses_1", directory: "/none", title: "T", cost: 0, time_created: NOON, time_updated: NOON }], messages: [ocReply("m1", "ses_1", NOON, [1, 0, 0, 0, 0], 0)], parts: [part("1", "skill", { id: "ui" }), part("2", "bash", { id: "no" })] });
  assert.deepEqual((await load(p)).skills.map((s) => [s.agent, s.name, s.count, s.day]).sort(), [["claude-code", "review", 2, dayOf(NOON)], ["codex", "ui", 1, dayOf(NOON)], ["opencode", "ui", 1, dayOf(NOON)]]);
});
test("limits: Claude's saved copy and Codex's newest, without the account", async () => {
  const p = person(), limit = (used, minutes, id) => ({ limit_id: id, primary: { used_percent: used, window_minutes: minutes, resets_at: 1800000000 }, secondary: null, plan_type: "plus" });
  p.put(".claude.json", JSON.stringify({ oauthAccount: { emailAddress: SECRET }, cachedUsageUtilization: { fetchedAtMs: NOON, accountUuid: SECRET, utilization: { five_hour: { utilization: 20, utilization_precise: 19.2, resets_at: "2026-12-30T10:00:00.5+00:00" }, seven_day: { utilization: 3, resets_at: null }, seven_day_opus: null } } }));
  p.codex(A, [codexMeta(A, NOON), codexTurn(NOON), codexCount(NOON, [1, 0, 1], [1, 0, 1], limit(5, 300, "codex")), codexCount(NOON + 1000, null, null, limit(55, 43200, "codex"))]);
  p.codex(B, [codexMeta(B, NOON - DAY), codexTurn(NOON - DAY), codexCount(NOON - DAY, [1, 0, 1], [1, 0, 1], limit(99, 43200, "codex"))]);
  const want = [
    { agent: "claude-code", minutes: 300, percent: 19.2, resets: Date.parse("2026-12-30T10:00:00.5Z"), at: NOON }, { agent: "claude-code", minutes: 10080, percent: 3, resets: null, at: NOON },
    { agent: "codex", minutes: 43200, percent: 55, resets: 1800000000000, at: NOON + 1000 }];
  assert.deepEqual((await load(p)).limits, want);
  assert.deepEqual((await load(p)).limits, want); // the second time nothing is read again
});
test("a second load prints the same, half a line waits, nonsense is skipped", async () => {
  const p = person(), file = p.claude(A, [claudeTitle("First"), reply("m1", NOON), claudeTitle("Second")]);
  p.codex(A, [codexMeta(A, NOON), codexTurn(NOON), codexCount(NOON, [5, 0, 5], [5, 0, 5])]);
  p.put(".claude/projects/-x/zzz.jsonl", "\u0000 not json\n{\"usage\"\n[1,2]\n\"usage\"\n");
  const first = await load(p);
  assert.equal(first.skipped, 1);
  assert.equal(first.sessions[`claude-code:${A}`].title, "Second");
  assert.deepEqual(await load(p), first);
  const line = JSON.stringify(reply("m2", NOON));
  appendFileSync(file, line.slice(0, 200));
  assert.deepEqual(sums((await load(p)).rows), sums(first.rows));
  appendFileSync(file, line.slice(200) + "\n");
  assert.equal(sums((await load(p)).rows)[0], sums(first.rows)[0] + 1);
});
test("history does not shrink when a session's file is emptied or damaged", async () => {
  for (const text of ["", "\u0000 nonsense\n", JSON.stringify(reply("m9", NOON)) + "\n"]) {
    const p = person(), file = p.claude(A, [reply("m1", NOON), reply("m2", NOON)]);
    await load(p);
    writeFileSync(file, text);
    assert.equal(sums((await load(p)).rows)[0], 2, text);
    assert.equal(sums((await load(p)).rows)[0], 2, text);
  }
});
test("one odd line costs one reply, not the rest of the file, and is said", async () => {
  const p = person(), odd = reply("m2", NOON), meta = codexMeta(A, NOON), strange = codexCount(NOON, [1, 0, 1], [1, 0, 1]);
  odd.message.usage.cache_creation = "text"; strange.timestamp = "no time";
  p.claude(A, [reply("m1", NOON), odd, reply("m3", NOON), reply("m4", NOON)]);
  p.codex(A, [meta, codexTurn(NOON), codexCount(NOON, [5, 0, 5], [5, 0, 5]), strange, codexCount(NOON + 9000, [5, 0, 5], [10, 0, 10])]);
  const { rows, skipped } = await load(p), of = (agent) => sums(rows.filter((r) => r.agent === agent))[0];
  assert.deepEqual([of("claude-code"), of("codex"), skipped], [3, 2, 2]);
});
test("a session that may not be read is said", async () => {
  const p = person(), file = p.claude(A, [reply("m1", NOON)]);
  const readAgain = unreadableFile(file);
  try { assert.equal((await load(p)).skipped, 1); } finally { readAgain(); }
  assert.deepEqual([(await load(p)).skipped, sums((await load(p)).rows)[0]], [0, 1]);
});
test("a fork whose parent is gone does not count the parent's replies", async () => {
  const p = person(), one = codexCount(NOON, [100, 50, 10], [100, 50, 10]), two = codexCount(NOON + 1000, [200, 150, 20], [300, 200, 30]);
  const start = NOON + 5000, at = (t, e) => ({ ...e, timestamp: new Date(t).toISOString() });
  const fork = (copies) => [codexMeta(B, start, { forked_from_id: A }), codexTurn(start), codexSkill(start, "ui"), ...copies, codexCount(start + 9000, [10, 0, 1], [310, 200, 31])];
  const late = [at(start + 4000, one), at(start + 4000, two)]; // copied some time after the fork began
  const parent = p.codex(A, [codexMeta(A, NOON), codexTurn(NOON), codexSkill(NOON, "ui"), one, two]);
  p.codex(B, fork(late));
  const first = await load(p);
  assert.deepEqual([sums(first.rows)[0], first.skills.map((s) => s.count)], [3, [1]]);
  rmSync(parent);
  p.codex(B, [...fork(late), codexCount(start + 20000, [10, 0, 1], [320, 200, 32])]);
  assert.equal(sums((await load(p)).rows)[0], 4);
  const q = person();
  q.codex(B, fork([one, two])); // never seen with its parent
  assert.equal(sums((await load(q)).rows)[0], 1);
});
test("only Codex's main limit is shown, and another one when there is no main one", async () => {
  const limit = (used, id) => ({ limit_id: id, primary: { used_percent: used, window_minutes: 300, resets_at: 1800000000 }, secondary: null });
  const count = (t, ...l) => codexCount(NOON + t, null, null, limit(...l));
  const p = person();
  p.codex(A, [codexMeta(A, NOON), count(0, 92, "codex"), count(1000, 0, "codex_other")]);
  p.codex(B, [codexMeta(B, NOON), count(5000, 1, "codex_other")]);
  assert.deepEqual((await load(p)).limits.map((l) => [l.percent, l.at]), [[92, NOON]]);
  const q = person();
  q.codex(B, [codexMeta(B, NOON), count(5000, 1, "premium")]);
  assert.deepEqual((await load(q)).limits, [{ agent: "codex", minutes: 300, percent: 1, resets: 1800000000000, at: NOON + 5000 }]);
});
test("one broken row in OpenCode's old tables leaves the others", async () => {
  const p = person(), m = (id, data) => ({ id, session_id: "ses_1", time_created: NOON, time_updated: NOON, data });
  p.opencode({ old: { sessions: [{ id: "ses_1", directory: "/none", title: "T", cost: 0, time_created: NOON, time_updated: NOON }],
    messages: [m("a", "{broken"), m("b", { role: "assistant", modelID: "kimi-k3", cost: 1, tokens: { input: 5, output: 1, reasoning: 0, cache: { read: 0, write: 0 } } })] } });
  const { rows, agents } = await load(p);
  assert.deepEqual([agents.opencode, sums(rows)[0]], ["ok", 1]);
});
test("a deleted session keeps its numbers, two loads at once and a killed one do no harm", async () => {
  const p = person(), file = p.claude(A, [reply("m1", NOON)]);
  p.claude(B, [reply("m2", NOON)]);
  const all = await Promise.all([load(p), load(p), load(p, { kill: 60 }), load(p)]);
  for (const a of all) if (a) assert.equal(sums(a.rows)[0], 2);
  rmSync(file);
  assert.equal(sums((await load(p)).rows)[0], 2);
  assert.equal(sums((await load(p)).rows)[0], 2);
  assert.ok(privateRights(join(p.home, "saved"), 0o700), "the saved numbers folder is private");
  writeFileSync(saved(p), "{broken");
  assert.equal(sums((await load(p)).rows)[0], 1); // the deleted one is only in the file that was put aside
  assert.equal(readFileSync(join(p.home, "saved/totals.bad.json"), "utf8"), "{broken");
});
test("no agents at all, and nothing private in what is saved or printed", async () => {
  const empty = await load(person());
  assert.deepEqual([empty.rows, empty.skills, empty.limits, empty.skipped, empty.agents["claude-code"]], [[], [], [], 0, "none"]);
  const p = person();
  p.claude(A, [claudeTitle("A title"), { type: "user", timestamp: new Date(NOON).toISOString(), message: { content: SECRET } }, reply("m1", NOON)]);
  p.codex(A, [codexMeta(A, NOON), codexTurn(NOON), codexSkill(NOON, "ui"), codexCount(NOON, [5, 0, 5], [5, 0, 5])]);
  p.opencode({ sessions: [{ id: "ses_1", directory: "/none", title: "B title", cost: 0, time_created: NOON, time_updated: NOON }], messages: [ocReply("m1", "ses_1", NOON, [1, 0, 0, 0, 0], 0)] });
  const answer = await load(p), kept = readFileSync(saved(p), "utf8");
  assert.ok(!JSON.stringify(answer).includes(SECRET)); assert.ok(!kept.includes(SECRET)); assert.ok(!kept.includes("title\"") && !kept.includes("A title") && !kept.includes("B title"));
});
test("the repository: a subfolder, a worktree, a folder without git, one that is gone", async () => {
  const p = person(), at = (path) => join(p.home, path);
  p.put("code/shop/.git/HEAD", "x"); p.put("code/shop/src/a", ""); p.put("wt/fix/.git", `gitdir: ${at("code/shop")}/.git/worktrees/fix\n`); p.put("plain/a", "");
  p.claude(A, [["src", "code/shop/src"], ["wt", "wt/fix"], ["plain", "plain"], ["gone", "code/shop/.claude/worktrees/old/src"]].map(([id, cwd]) => reply(id, NOON, undefined, { cwd: at(cwd) })));
  const by = Object.fromEntries((await load(p)).rows.map((r) => [r.cwd.slice(p.home.length + 1), r.repo.slice(p.home.length + 1)]));
  assert.deepEqual(by, { "code/shop/src": "code/shop", "wt/fix": "code/shop", plain: "plain", "code/shop/.claude/worktrees/old/src": "code/shop" });
});
test("plans, cards and finished plans on their days", async () => {
  const p = person(), h = join(p.home, "AI Harness"), card = (name, kind, at) => p.put(`AI Harness/Inbox/${name}`, `---\nkind: ${kind}\ntitle: "${SECRET}"\ncreated: ${new Date(at).toISOString()}\n---\n${SECRET}\n`);
  card("a.md", "plan", NOON); card("Archive/b.md", "plan", NOON - DAY); card("c.md", "question", NOON);
  p.put("AI Harness/Inbox/broken.md", "no header"); p.put("AI Harness/Inbox/Reports/r.md", "---\nkind: plan\n---");
  const s = Math.floor(NOON / 1000);
  card("two workers.md", "question", NOON);
  p.put("AI Harness/.done", `${s} 1 t5 b.md\n${s + 86400} 1 t5 b.md\nnonsense\n${s - 86400} 2 t6 two workers.md\n${s - 86400} 2 t6 two workers.md\n${s} 2 t7 two workers.md\n${s} 2 t8 half.md\n`);
  assert.deepEqual((await load(p, { harness: h })).tasks, { plans: { [dayOf(NOON)]: 1, [dayOf(NOON - DAY)]: 1 }, cards: { [dayOf(NOON)]: 3, [dayOf(NOON - DAY)]: 1 }, done: { [dayOf(NOON)]: 2 } });
  assert.deepEqual((await load(p)).tasks, { plans: {}, cards: {}, done: {} });
});
test("when time runs out it keeps what it has and goes on the next time", async () => {
  const p = person();
  for (let i = 0; i < 30; i++) p.claude(`s${i}`, Array.from({ length: 1500 }, (_x, n) => reply(`m${i}-${n}`, NOON)));
  let last = await load(p, { env: { MEOWORC_LIMIT: "0.4" } });
  assert.equal(last.partial, true);
  for (let i = 0; i < 25 && last.partial; i++) last = await load(p, { env: { MEOWORC_LIMIT: "0.6" } });
  assert.deepEqual([last.partial, sums(last.rows)[0]], [undefined, 45000]);
});
});
