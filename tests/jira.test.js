import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { WIN, homeEnv, pythonSpawn, removeFile, withPath } from "./helpers.mjs";
import { NEEDS_PYTHON } from "../mods/meoworc/platform-model.js";
import { jiraProblem, LIST_FIELDS, readIssue, readSprint, readTickets, SPRINT, sprintLabel, TICKETS } from "../mods/meoworc/jira-model.js";

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const TOKEN = "tok-very-secret-1", SITE = "https://site.example";

/** Runs jira.py with made-up OpenCode settings, or the person's own key file. */
async function jira(args, { say = "", entry = {}, settings, limit, env = {}, own, uvx, path, opencode = true, home: given } = {}) {
  const home = given ?? mkdtempSync(join(tmpdir(), "bento jira ")), log = join(home, "log");
  if (opencode) {
    mkdirSync(join(home, "opencode"), { recursive: true });
    const mcp = { atlassian: { type: "local", command: [process.execPath, at("stand-ins/mcp.mjs")], environment: { JIRA_URL: `${SITE}/`, JIRA_USERNAME: "mia@site.example", JIRA_API_TOKEN: TOKEN, SAY: say, LOG: log, ...env }, enabled: true, ...entry } };
    if (settings !== null) writeFileSync(join(home, "opencode", "opencode.json"), settings ?? JSON.stringify({ mcp }));
  }
  if (own !== undefined) {
    mkdirSync(join(home, "meoworc"), { recursive: true });
    writeFileSync(join(home, "meoworc", "jira.json"), typeof own === "string" ? own : JSON.stringify(own));
    chmodSync(join(home, "meoworc", "jira.json"), 0o600);
  }
  const child = pythonSpawn([at("../mods/meoworc/jira.py"), ...args], { env: { ...homeEnv(home), PATH: path ?? (uvx ? withPath(uvx) : process.env.PATH), XDG_CONFIG_HOME: home, ...(limit && { MEOWORC_LIMIT: String(limit) }), ...(own !== undefined && { LOG: log, SAY: say }), ...env } });
  let out = "", err = "";
  child.stdout.on("data", (d) => { out += d; }); child.stderr.on("data", (d) => { err += d; });
  await new Promise((done) => child.on("close", done));
  let lines = [];
  try { lines = readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l)); } catch { /* it was never started */ }
  for (const secret of [TOKEN, own?.token].filter((t) => typeof t === "string" && t.trim())) assert.ok(!(out + err).includes(secret.trim()), "the token shows");
  assert.equal(err, "");
  return { answer: JSON.parse(out), log: lines, home };
}

/** A stand-in uvx on PATH: logs its arguments, then runs the pretend mcp-atlassian. */
function standInUvx(home, { sleep = 0 } = {}) {
  const bin = join(home, "bin");
  mkdirSync(bin, { recursive: true });
  const uvxLog = join(home, "uvx-log"), mcp = at("stand-ins/mcp.mjs");
  if (WIN) {
    const script = join(bin, "uvx.cmd"); // Python finds uvx by PATHEXT on Windows
    writeFileSync(script, sleep
      ? `@echo off\r\nping -n ${sleep + 1} 127.0.0.1 >nul\r\n`
      : `@echo off\r\n>>"${uvxLog}" echo %*\r\n"${process.execPath}" "${mcp}"\r\n`);
    return { bin, uvxLog };
  }
  const script = join(bin, "uvx");
  writeFileSync(script, sleep ? `#!/bin/sh\nsleep ${sleep}\n` : `#!/bin/sh\nprintf '%s\\n' "$*" >> "${uvxLog}"\nexec "${process.execPath}" "${mcp}"\n`);
  chmodSync(script, 0o755);
  return { bin, uvxLog };
}

/** A pretend Jira for the direct myself call. */
async function pretendJira(answer = { body: { displayName: "Mia R" } }) {
  const calls = [];
  const server = createServer((req, res) => {
    calls.push({ method: req.method, url: req.url, auth: req.headers.authorization });
    if (answer === "drop") return req.socket.destroy();
    if (answer === "silent") return;
    if (answer.status) { res.writeHead(answer.status, answer.headers ?? {}); return res.end(answer.text ?? ""); }
    res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(answer.body ?? answer));
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  return { url: `http://127.0.0.1:${server.address().port}`, calls, close: () => { server.closeAllConnections(); server.close(); } };
}
const closedPort = async () => {
  const probe = await pretendJira({ body: {} });
  const url = probe.url;
  probe.close();
  return url;
};
const load = (options) => jira(["search", "1", LIST_FIELDS, ...Object.values(TICKETS)], options);
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

test("lists come from the person's own server, which may only read", async () => {
  const { answer, log } = await load();
  const lists = readTickets(answer);
  assert.deepEqual(Object.keys(lists), ["assigned", "created", "quiet"]);
  assert.deepEqual(lists.assigned.items[0], { key: "ABC-1", project: "ABC", title: "About ABC-1", body: "Do it", status: "To Do", priority: "High", type: "Bug", updated: Date.parse("2026-01-02T03:04:05Z"), url: `${SITE}/browse/ABC-1` });
  assert.equal(jiraProblem(answer), null);
  assert.deepEqual([log[0].readOnly, log[0].tools, log[0].tz], ["true", "jira_search", "UTC"]);
  assert.deepEqual(log.slice(1).map((l) => l.a.jql), Object.values(TICKETS));
});
test("every problem has a sentence, without the token", async () => {
  const cases = [
    [{ settings: null }, /OpenCode/], [{ settings: "{ nope" }, /cannot be read/], [{ settings: "[]" }, /OpenCode/], [{ settings: '{"mcp":{"x":{"type":"remote"},"y":3}}' }, /OpenCode/],
    [{ entry: { enabled: false } }, /switched off/], [{ entry: { command: ["no-such-program-x"] } }, /no-such-program-x/], [{ entry: { command: [] } }, /command/],
    [{ say: "auth" }, /token/], [{ say: "odd" }, /could not be read/], [{ say: "die" }, /could not be read/],
  ];
  await Promise.all(cases.map(async ([options, says]) => {
    const { answer } = await load(options);
    assert.match(jiraProblem(answer), says, JSON.stringify(options));
    assert.deepEqual(readTickets(answer), {});
  }));
});
test("silence ends in time and leaves nothing running", async () => {
  const before = Date.now(), { answer, log } = await load({ say: "silent", limit: 1.5 });
  assert.ok(Date.now() - before < 5000);
  assert.match(jiraProblem(answer), /did not answer in time/);
  await new Promise((done) => setTimeout(done, 200));
  assert.ok(!alive(log[0].pid));
});
test("half an answer keeps the other lists", async () => {
  const { answer } = await load({ say: "half" });
  assert.deepEqual(Object.keys(readTickets(answer)), ["assigned", "quiet"]);
  assert.match(jiraProblem(answer), /did not send everything/);
});
test("a full list says there may be more, and more pages can be asked for", async () => {
  const one = readTickets((await load({ say: "many" })).answer).assigned;
  assert.deepEqual([one.items.length, one.more], [50, true]);
  const { answer, log } = await jira(["search", "4", "summary,status", TICKETS.assigned], { say: "many" });
  assert.deepEqual([answer.lists[0].issues.length, answer.lists[0].more, log.length], [200, true, 5]);
});
test("a ticket with a strange key or link is dropped", () => {
  const i = (key, browse_url) => ({ key, browse_url, summary: "x" });
  const issues = [i("ABC-1", `${SITE}/browse/ABC-1`), i("abc-1", `${SITE}/browse/abc-1`), i("ABC-2", `${SITE}/browse/ABC-3`), i("ABC-4", "https://evil.example/browse/ABC-4"), i("ABC-5"), null];
  const list = readTickets({ ok: true, site: SITE, lists: [{ issues, more: false }] }).assigned;
  assert.deepEqual(list.items.map((t) => t.key), ["ABC-1"]);
  assert.deepEqual([list.items[0].status, list.items[0].updated, list.items[0].body], ["", 0, ""]);
});
test("not being able to run the helper is said too", () => {
  assert.match(jiraProblem(new Error("No such file or directory")), /python3/);
  assert.match(jiraProblem(new Error(NEEDS_PYTHON)), /Jira needs Python 3 for Windows/);
  assert.match(jiraProblem(new Error("odd")), /odd/);
});

test("a comment starts the server with that one tool, and sends the exact text", async () => {
  const text = "Fixed in `web`.\n\n- don't \"quote\" $HOME";
  const { answer, log } = await jira(["comment", "ABC-1", text]);
  assert.deepEqual(answer, { ok: true });
  assert.deepEqual([log[0].readOnly, log[0].tools, log.length], ["false", "jira_add_comment", 2]);
  assert.deepEqual(log[1], { name: "jira_add_comment", a: { issue_key: "ABC-1", body: text } });
});
test("a comment that failed says whether that is certain", async () => {
  const sure = async (say, limit) => (await jira(["comment", "ABC-1", "Hi"], { say, limit })).answer.sure;
  assert.deepEqual(await Promise.all([sure("forbidden"), sure("auth"), sure("timeout"), sure("die"), sure("silent", 1.5)]), [true, true, false, false, false]);
  assert.equal((await jira(["comment", "ABC-1", "Hi"], { settings: null })).answer.sure, true);
  for (const key of ["abc-1", "ABC-1,ABC-2", ""]) assert.deepEqual([(await jira(["comment", key, "Hi"])).log.length], [0], key);
});

test("a ticket's number is not taken for an answer's", async () => {
  for (const key of ["ABC-404", "ABC-401", "ABC-7"]) {
    const { answer } = await jira(["comment", key, "Hi"], { say: "gateway" });
    assert.deepEqual([answer.sure, answer.problem], [false, "said"], key);
    assert.equal((await jira(["comment", key, "Hi"], { say: "missing" })).answer.sure, true, key);
  }
});
test("a program that is missing is named without the rest of its command", async () => {
  const { answer } = await load({ entry: { command: [`no-such-x --jira-token other-secret`] } });
  assert.match(jiraProblem(answer), /no-such-x/);
  assert.ok(!JSON.stringify(answer).includes("other-secret"));
});
test("one ticket with its comments, newest 20, and only read", async () => {
  const { answer, log } = await jira(["issue", "ABC-7"]);
  assert.deepEqual([log[0].readOnly, log[0].tools], ["true", "jira_get_issue"]);
  assert.deepEqual(log[1].a, { issue_key: "ABC-7", fields: "summary,description,comment", comment_limit: 100, update_history: false });
  const t = readIssue(answer);
  assert.equal(t.text, "Do it");
  assert.equal(t.entries.length, 20);
  assert.deepEqual(t.entries.at(-1), { who: "Noor", at: Date.parse("2026-01-25T03:04:05Z"), text: "Comment 25" });
  assert.deepEqual(readIssue({ issue: { key: "ABC-7" } }), { text: "", entries: [] });
  assert.deepEqual(["2026-01-02 03:04:05 UTC", "2026-01-02 03:04:05.120000+00:00", "2026-01-02T03:04:05.120+0700", "x"].map((created) => readIssue({ issue: { comments: [{ body: "a", created }] } }).entries[0].at),
    [Date.parse("2026-01-02T03:04:05Z"), Date.parse("2026-01-02T03:04:05Z"), Date.parse("2026-01-01T20:04:05Z"), null]);
});
test("one ticket: nothing else is asked for, and errors are said", async () => {
  for (const args of [["issue", "ABC-1; x"], ["issue"], ["issue", "ABC-1", "x"]]) { const { answer, log } = await jira(args); assert.deepEqual([answer.ok, log], [false, []]); }
  assert.match(jiraProblem((await jira(["issue", "ABC-404"], { say: "missing" })).answer), /404/);
  assert.match(jiraProblem((await jira(["issue", "ABC-1"], { say: "odd" })).answer), /could not be read/);
});

test("the running sprint comes with its name, from whichever field holds it", async () => {
  const { answer, log } = await jira(["sprint", "summary,status,updated", SPRINT]);
  assert.deepEqual([log[0].readOnly, log[0].tools], ["true", "jira_search,jira_search_fields"]);
  assert.equal(log[2].a.fields, "summary,status,updated,customfield_10023");
  const { sprint } = readSprint(answer, Date.parse("2026-12-30T12:00:00Z"));
  assert.deepEqual([sprint.names, sprint.items.map((i) => [i.key, i.phase])], [["Web 2026 Q4 S7"], [["ABC-2", "doing"], ["ABC-1", "todo"], ["ABC-3", "done"]]]);
  assert.match(SPRINT, /openSprints\(\)/);
});
test("sprints nobody closed are not the current one", () => {
  const at = (iso) => Date.parse(iso), t = (n, ...sprint) => ({ key: `ABC-${n}`, browse_url: `${SITE}/browse/ABC-${n}`, summary: "x", sprint });
  const s = (name, startDate, endDate, state = "active") => ({ name, state, startDate, endDate });
  const old = s("Old", "2025-09-15T02:00:00Z", "2025-09-25T02:00:00Z"), now = s("Now", "2026-12-21T02:00:00Z", "2027-01-03T02:00:00Z"), side = s("Side", "2026-12-28T02:00:00Z", "2027-01-08T02:00:00Z");
  const read = (when, ...issues) => { const { sprint } = readSprint({ ok: true, site: SITE, lists: [{ issues }] }, at(when)); return [sprint.names, sprint.items.map((i) => i.key).sort()]; };
  const all = [t(1, old), t(2, old), t(3, old, now), t(4, now), t(5, side), t(6)];
  assert.deepEqual(read("2026-12-30T00:00:00Z", ...all), [["Now", "Side"], ["ABC-3", "ABC-4", "ABC-5"]]);
  assert.deepEqual(read("2027-01-20T00:00:00Z", ...all), [["Side"], ["ABC-5"]]); // late to be closed
  assert.deepEqual(read("2026-12-30T00:00:00Z", t(1, s("Bare", null, null)), t(2)), [["Bare"], ["ABC-1"]]);
});
test("without that field the tickets still come", async () => {
  const { answer, log } = await jira(["sprint", "summary,status", SPRINT], { say: "nofields" });
  assert.equal(log[2].a.fields, "summary,status");
  assert.deepEqual([readSprint(answer).sprint.names, readSprint(answer).sprint.items.length], [[], 5]);
  assert.deepEqual(readSprint({ ok: false, problem: "time" }), {});
  const failed = (await jira(["sprint", "summary", SPRINT], { say: "auth" })).answer;
  assert.match(jiraProblem(failed), /token/);
});
test("a sprint's name is short where it can be", () =>
  assert.deepEqual(["Web 2026 Q4 S7", "Q1S12", "Sprint 12", "Mango", ""].map(sprintLabel), ["Sprint Q4S7", "Sprint Q1S12", "Sprint 12", "Sprint Mango", "Current sprint"]));

const page = (options, ...args) => {
  const file = join(mkdtempSync(join(tmpdir(), "bento page ")), "r.md");
  writeFileSync(file, options?.text ?? "# Cause\n\nIt's `x`.");
  return jira(["page", ...(args.length ? args : ["DEV", "RCA: ABC-1"]), file], options);
};
const wiki = (url) => ({ env: { JIRA_URL: url, ...(url === SITE && { CONFLUENCE_URL: `${SITE}/wiki/` }) } });
test("a page is made with that one tool, from the file as it is", async () => {
  const { answer, log } = await page(wiki("https://team.atlassian.net"));
  assert.equal(answer.problem, undefined);
  assert.deepEqual([answer.ok, answer.url], [true, "https://team.atlassian.net/wiki/spaces/DEV/pages/7"]);
  assert.equal((await page(wiki(SITE))).answer.url, `${SITE}/wiki/spaces/DEV/pages/7`);
  const [start, asked] = log;
  assert.deepEqual([start.readOnly, start.tools, start.wiki], ["false", "confluence_create_page", "https://team.atlassian.net/wiki"]);
  assert.equal(log.length, 2);
  assert.deepEqual(asked, { name: "confluence_create_page", a: { space_key: "DEV", title: "RCA: ABC-1", content: "# Cause\n\nIt's `x`.", content_format: "markdown" } });
  assert.equal((await page({ ...wiki(SITE), say: "elsewhere" })).answer.url, null);
});
test("a page that cannot be made says why, and what is certain", async () => {
  const none = (await page()).answer;
  assert.deepEqual([none.ok, none.sure], [false, true]);
  assert.match(jiraProblem(none), /CONFLUENCE_URL/);
  for (const args of [["a b", "T"], ["DEV", " "]]) assert.equal((await page(wiki(SITE), ...args)).answer.sure, true);
  assert.equal((await page({ ...wiki(SITE), text: " " })).answer.sure, true);
  for (const say of ["die", "timeout", "odd"]) { const { answer } = await page({ ...wiki(SITE), say }); assert.ok(answer.ok || answer.sure === false, say); }
  assert.equal((await page({ ...wiki(SITE), say: "forbidden" })).answer.sure, true);
});


test("the person's own key file is used first, through uvx on PATH", async () => {
  const home = mkdtempSync(join(tmpdir(), "bento own ")), { bin, uvxLog } = standInUvx(home);
  const OWN = "https://own.example";
  const r = await jira(["search", "1", LIST_FIELDS, ...Object.values(TICKETS)], { home, uvx: bin, own: { url: OWN, username: "mia@own.example", token: TOKEN } });
  assert.equal(r.answer.ok, true);
  assert.equal(r.answer.site, OWN);
  assert.equal(readTickets(r.answer).assigned.items[0].url, `${OWN}/browse/ABC-1`);
  assert.equal(r.log[0].readOnly, "true");
  assert.equal(readFileSync(uvxLog, "utf8").trim(), "mcp-atlassian");
  assert.ok(!readFileSync(uvxLog, "utf8").includes(TOKEN));
});
test("a broken own file is named and does not fall back to OpenCode", async () => {
  const home = mkdtempSync(join(tmpdir(), "bento own ")), { bin } = standInUvx(home);
  const bad = await jira(["search", "1", LIST_FIELDS, TICKETS.assigned], { home, uvx: bin, own: "{ nope" });
  assert.match(jiraProblem(bad.answer), /key file cannot be read/);
  const noToken = await jira(["search", "1", LIST_FIELDS, TICKETS.assigned], { home, uvx: bin, own: { url: SITE, username: "mia" } });
  assert.match(jiraProblem(noToken.answer), /no token/);
  assert.deepEqual([bad.log.length, noToken.log.length], [0, 0]);
});
test("a key file with a line break at the end of its token is trimmed", async (t) => {
  const fake = await pretendJira();
  t.after(() => fake.close());
  const r = await jira(["test"], { opencode: false, own: { url: SITE, username: "mia@site.example", token: `${TOKEN}\n` }, env: { MEOWORC_JIRA: fake.url } });
  assert.deepEqual([r.answer.ok, r.answer.who], [true, "Mia R"]);
  assert.equal(fake.calls[0].auth, `Basic ${Buffer.from(`mia@site.example:${TOKEN}`).toString("base64")}`);
});
test("a missing uvx is its own sentence", async () => {
  const home = mkdtempSync(join(tmpdir(), "bento own "));
  const empty = join(home, "empty");
  mkdirSync(empty);
  const r = await jira(["search", "1", LIST_FIELDS, TICKETS.assigned], { home, opencode: false, own: { url: SITE, username: "mia", token: TOKEN }, path: empty });
  assert.match(jiraProblem(r.answer), /could not be started: uvx was not found/);
});
test("a timeout of the own source says the helper may still be downloading", async () => {
  const home = mkdtempSync(join(tmpdir(), "bento own ")), { bin } = standInUvx(home, { sleep: 10 });
  const before = Date.now();
  const r = await jira(["search", "1", LIST_FIELDS, TICKETS.assigned], { home, uvx: bin, own: { url: SITE, username: "mia", token: TOKEN }, limit: 1.5 });
  assert.ok(Date.now() - before < 6000);
  assert.deepEqual([r.answer.problem, r.answer.detail], ["time", "own"]);
  assert.equal(jiraProblem(r.answer), "Jira's helper may still be downloading. Try again in a minute.");
});

test("test asks the site for the account itself, directly and without following redirects", async (t) => {
  const home = mkdtempSync(join(tmpdir(), "bento own ")), { bin, uvxLog } = standInUvx(home);
  const fake = await pretendJira();
  t.after(() => fake.close());
  const r = await jira(["test"], { home, uvx: bin, own: { url: "https://team.atlassian.net", username: "mia@site.example", token: TOKEN }, env: { MEOWORC_JIRA: fake.url } });
  assert.deepEqual(r.answer, { ok: true, who: "Mia R" });
  assert.deepEqual(fake.calls.map((c) => [c.method, c.url]), [["GET", "/rest/api/3/myself"]]);
  assert.equal(fake.calls[0].auth, `Basic ${Buffer.from(`mia@site.example:${TOKEN}`).toString("base64")}`);
  assert.ok(!existsSync(uvxLog)); // uvx was not started
  const redirected = await pretendJira({ status: 302, headers: { location: "http://127.0.0.1:1/x" } });
  t.after(() => redirected.close());
  const before = redirected.calls.length;
  const no = await jira(["test"], { home, opencode: false, own: { url: SITE, username: "mia", token: TOKEN }, env: { MEOWORC_JIRA: redirected.url } });
  assert.deepEqual([no.answer.ok, redirected.calls.length - before], [false, 1]);
  assert.match(jiraProblem(no.answer), /redirect|answered 302/);
});
test("a refused key, no connection and a missing token each have their sentence", async (t) => {
  const home = mkdtempSync(join(tmpdir(), "bento own "));
  const own = { url: SITE, username: "mia", token: TOKEN };
  const refused = await pretendJira({ status: 401, text: `bad token ${TOKEN}` });
  t.after(() => refused.close());
  const r = await jira(["test"], { home, opencode: false, own, env: { MEOWORC_JIRA: refused.url } });
  assert.equal(r.answer.problem, "auth");
  assert.match(jiraProblem(r.answer), /refused the key saved in its own file/);
  assert.equal(jiraProblem(r.answer).includes(TOKEN), false);
  const offline = await jira(["test"], { home, opencode: false, own, env: { MEOWORC_JIRA: await closedPort() } });
  assert.equal(offline.answer.problem, "offline");
  assert.match(jiraProblem(offline.answer), /no connection/i);
  const none = await jira(["test"], { home, opencode: false, own: { url: SITE, username: "mia" } });
  assert.match(jiraProblem(none.answer), /no token/);
});
test("test reads a typed draft over the saved file, keeps the saved token when none is typed, and makes it private", async (t) => {
  const home = mkdtempSync(join(tmpdir(), "bento own ")), dir = join(home, "meoworc");
  const NEW = "tok-another-made-up-2";
  const saved = { url: "https://old.atlassian.net", username: "old", token: TOKEN };
  const writeDraft = (draft, m = 0o600) => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "jira.draft.json"), JSON.stringify(draft));
    chmodSync(join(dir, "jira.draft.json"), m);
  };
  const fake = await pretendJira();
  t.after(() => fake.close());
  // Typed a new token; the saved one sits beside it.
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "jira.json"), JSON.stringify(saved));
  chmodSync(join(dir, "jira.json"), 0o600);
  writeDraft({ url: "https://team.atlassian.net", username: "mia@site.example", token: NEW }, 0o644);
  const r = await jira(["test"], { home, opencode: false, env: { MEOWORC_JIRA: fake.url } });
  assert.deepEqual([r.answer.ok, r.answer.who], [true, "Mia R"]);
  assert.equal(fake.calls.at(-1).auth, `Basic ${Buffer.from(`mia@site.example:${NEW}`).toString("base64")}`);
  assert.equal((await import("node:fs")).statSync(join(dir, "jira.draft.json")).mode & 0o777, 0o600);
  // No new token typed: the saved one is used.
  writeDraft({ url: "https://team.atlassian.net", username: "mia@site.example" });
  const kept = await jira(["test"], { home, opencode: false, env: { MEOWORC_JIRA: fake.url } });
  assert.equal(kept.answer.ok, true);
  assert.equal(fake.calls.at(-1).auth, `Basic ${Buffer.from(`mia@site.example:${TOKEN}`).toString("base64")}`);
  // A draft that cannot be made private is removed and named.
  const link = join(dir, "jira.draft.json");
  removeFile(link);
  symlinkSync("/dev/null", link);
  const bad = await jira(["test"], { home, opencode: false, env: { MEOWORC_JIRA: "http://127.0.0.1:1" } });
  assert.equal(bad.answer.problem, "private");
  assert.match(jiraProblem(bad.answer), /kept private/);
  assert.ok(!existsSync(link));
});
test("test without an own file tests the OpenCode settings, without starting uvx", async (t) => {
  const fake = await pretendJira({ body: { emailAddress: "mia@site.example" } });
  t.after(() => fake.close());
  const r = await jira(["test"], { env: { MEOWORC_JIRA: fake.url } });
  assert.deepEqual(r.answer, { ok: true, who: "mia@site.example" });
  assert.equal(fake.calls[0].auth, `Basic ${Buffer.from(`mia@site.example:${TOKEN}`).toString("base64")}`);
  assert.deepEqual(r.log, []);
});

test("a complete typed draft replaces a broken own key file, and an incomplete one asks for the key again", async (t) => {
  const fake = await pretendJira();
  t.after(() => fake.close());
  const home = mkdtempSync(join(tmpdir(), "bento own ")), dir = join(home, "meoworc");
  const NEW = "tok-another-made-up-2";
  const draft = (value) => { writeFileSync(join(dir, "jira.draft.json"), JSON.stringify(value)); chmodSync(join(dir, "jira.draft.json"), 0o600); };
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "jira.json"), "{ nope");
  chmodSync(join(dir, "jira.json"), 0o600);
  draft({ url: "https://team.atlassian.net", username: "mia@site.example", token: NEW });
  const r = await jira(["test"], { home, opencode: false, env: { MEOWORC_JIRA: fake.url } });
  assert.equal(r.answer.ok, true);
  assert.equal(fake.calls.at(-1).auth, `Basic ${Buffer.from(`mia@site.example:${NEW}`).toString("base64")}`);
  draft({ url: "https://team.atlassian.net", username: "mia@site.example" });
  const stuck = await jira(["test"], { home, opencode: false, env: { MEOWORC_JIRA: fake.url } });
  assert.equal(stuck.answer.problem, "own-settings");
  assert.match(jiraProblem(stuck.answer), /Add the key again in Setup/);
  assert.equal(readFileSync(join(dir, "jira.json"), "utf8"), "{ nope");
});
