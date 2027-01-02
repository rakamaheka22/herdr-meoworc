import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { homeEnv, linkLoop, privateRights, pythonSpawn, removeFile } from "./helpers.mjs";
import { NEEDS_PYTHON } from "../mods/meoworc/platform-model.js";
import { plain, readSlack, replyWay, slackProblem, threadEntries, threadText, threadUrl } from "../mods/meoworc/slack-model.js";
import { pretendSlack } from "./stand-ins/slack.mjs";

const helper = fileURLToPath(new URL("../mods/meoworc/slack.py", import.meta.url));
const TOKEN = "xoxp-made-up-for-tests", ME = "U0000ME", SITE = "https://team.slack.com";
const NOW = Date.now(), HOUR = 3_600_000;
const ts = (hoursAgo, n = 100) => `${Math.floor((NOW - hoursAgo * HOUR) / 1000)}.${String(n).padStart(6, "0")}`;
const CONFIG = {
  user: { id: ME }, channelSource: "config", channels: [{ id: "C00000WEB", name: "web" }],
  watch: { keywords: ["ui", "bug "], mentionUserId: ME, mentionGroups: ["fe"] },
  routing: [{ keywords: ["checkout"], repo: "~/shop" }], defaultRepo: "~/web", delivery: { onlyChannelId: "D00000MIA" },
};
const hello = { "auth.test": () => ({ ok: true, url: `${SITE}/`, user_id: ME }) };

async function slack(args, { answers = {}, config = CONFIG, env = `SLACK_USER_TOKEN=${TOKEN}\n`, limit, address } = {}) {
  const home = mkdtempSync(join(tmpdir(), "bento slack ")), dir = join(home, "slack-watch"), fake = await pretendSlack({ ...hello, ...answers });
  mkdirSync(dir);
  if (config !== null) writeFileSync(join(dir, "config.json"), typeof config === "string" ? config : JSON.stringify(config));
  if (env !== null) writeFileSync(join(dir, ".env"), env);
  const child = pythonSpawn([helper, ...args], { env: { ...homeEnv(home), XDG_CONFIG_HOME: home, MEOWORC_SLACK: address ?? fake.url, ...(limit && { MEOWORC_LIMIT: String(limit) }) } });
  let out = "", err = "";
  child.stdout.on("data", (d) => { out += d; }); child.stderr.on("data", (d) => { err += d; });
  await new Promise((done) => child.on("close", done));
  fake.close();
  assert.ok(!(out + err).includes(TOKEN), "the token shows");
  assert.equal(err, "");
  return { answer: JSON.parse(out), calls: fake.calls, home };
}
const OWN_TOKEN = "xoxp-own-made-up-3", NEW_TOKEN = "xoxp-new-made-up-4";

/** Runs slack.py with the person's own slack.json (and maybe a draft) instead of slack-watch. */
async function slackOwn(args, { home: given, own, draft, draftMode = 0o600, answers = {}, limit, config: watch } = {}) {
  const home = given ?? mkdtempSync(join(tmpdir(), "bento own slack ")), dir = join(home, "meoworc"), fake = await pretendSlack({ ...hello, ...answers });
  if (watch) {
    mkdirSync(join(home, "slack-watch"), { recursive: true });
    writeFileSync(join(home, "slack-watch", "config.json"), JSON.stringify(watch));
    writeFileSync(join(home, "slack-watch", ".env"), `SLACK_USER_TOKEN=${TOKEN}\n`);
  }
  mkdirSync(dir, { recursive: true });
  if (own !== undefined) {
    writeFileSync(join(dir, "slack.json"), typeof own === "string" ? own : JSON.stringify(own));
    chmodSync(join(dir, "slack.json"), 0o600);
  }
  if (draft !== undefined) {
    writeFileSync(join(dir, "slack.draft.json"), JSON.stringify(draft));
    chmodSync(join(dir, "slack.draft.json"), draftMode);
  }
  try {
    const child = pythonSpawn([helper, ...args], { env: { ...homeEnv(home), XDG_CONFIG_HOME: home, MEOWORC_SLACK: fake.url, ...(limit && { MEOWORC_LIMIT: String(limit) }) } });
    let out = "", err = "";
    child.stdout.on("data", (d) => { out += d; }); child.stderr.on("data", (d) => { err += d; });
    await new Promise((done) => child.on("close", done));
    for (const secret of [TOKEN, OWN_TOKEN, NEW_TOKEN, own?.token, draft?.token].filter((t) => typeof t === "string" && t.trim())) assert.ok(!(out + err).includes(secret.trim()), "the token shows");
    assert.equal(err, "");
    return { answer: JSON.parse(out), calls: fake.calls, home, dir };
  } finally { fake.close(); }
}

const match = (channel, at, text, more = {}) => ({ channel: { id: channel, name: "web" }, user: "U0000MIA", username: "mia", ts: at, text, permalink: `${SITE}/archives/${channel}/p${at.replace(".", "")}`, ...more });
const found = (...matches) => ({ "search.messages": () => ({ ok: true, messages: { total: matches.length, matches } }) });

describe("Slack", { concurrency: 4 }, () => { // they mostly wait for the helper
test("a mention leaves when answered", async () => {
  const at = ts(5), old = ts(9), ask = `<@${ME}> can you look?`;
  const mentions = async (answers, m = match("C00000WEB", at, ask)) => readSlack((await slack(["load"], { config: { ...CONFIG, channels: [] }, answers: { ...found(m), ...answers } })).answer, NOW).lists.mentions.items;
  const replies = (...messages) => ({ "conversations.replies": () => ({ ok: true, messages }) });
  const msg = (user, when, more) => ({ user, ts: when, text: "x", ...more });
  const [open, wrote, before, reacted, others, dm, dmQuiet] = await Promise.all([
    mentions(replies(msg("U0000MIA", at))),
    mentions(replies(msg("U0000MIA", at), msg(ME, ts(4)))),
    mentions(replies(msg("U0000MIA", old), msg(ME, ts(8)), msg("U0000MIA", at)), match("C00000WEB", at, ask, { permalink: `${SITE}/archives/C00000WEB/p${at.replace(".", "")}?thread_ts=${old}&cid=C00000WEB` })),
    mentions(replies(msg("U0000MIA", at, { reactions: [{ name: "eyes", users: [ME], count: 1 }] }))),
    mentions(replies(msg("U0000MIA", at, { reactions: [{ name: "eyes", users: ["U0000BOB"], count: 1 }] }), msg("U0000BOB", ts(3)))),
    mentions({ ...replies(msg("U0000MIA", at)), "conversations.history": () => ({ ok: true, messages: [msg(ME, ts(1)), msg("U0000MIA", at)] }) }, match("D00000MIA", at, ask)),
    mentions({ ...replies(msg("U0000MIA", at)), "conversations.history": () => ({ ok: true, messages: [msg("U0000MIA", at)] }) }, match("D00000MIA", at, ask)),
  ]);
  assert.deepEqual([open, wrote, before, reacted, others, dm, dmQuiet].map((l) => l.length), [1, 0, 1, 0, 1, 0, 1]);
  assert.deepEqual(open[0], { kind: "slack", key: `C00000WEB/${at}`, channel: "#web", who: "mia", text: "@you can you look?", at: Math.floor(Number(at) * 1000), url: `${SITE}/archives/C00000WEB/p${at.replace(".", "")}`, folder: open[0].folder, sendable: false });
  assert.match(open[0].folder, /^(?:[A-Za-z]:)?\/.*\/web$/);
  assert.equal(before[0].key, `C00000WEB/${old}`);
  assert.deepEqual([dmQuiet[0].channel, dmQuiet[0].sendable], ["a direct message", true]);
});
test("one thread is one entry, the person's own words and old ones are none", async () => {
  const a = ts(5), b = ts(4), link = (at) => `${SITE}/archives/C00000WEB/p${at.replace(".", "")}?thread_ts=${a}`;
  const { answer, calls } = await slack(["load"], { config: { ...CONFIG, channels: [] }, answers: found(match("C00000WEB", a, `<@${ME}> one`), match("C00000WEB", b, `<@${ME}> two checkout`, { permalink: link(b) }), match("C00000WEB", ts(3), `<@${ME}>`, { user: ME }), match("C00000WEB", ts(300), `<@${ME}> old`), match("C00000WEB", ts(2), "nobody")) });
  const { items } = readSlack(answer, NOW).lists.mentions;
  assert.deepEqual(items.map((i) => [i.key, i.text]), [[`C00000WEB/${a}`, "@you two checkout"]]);
  assert.match(items[0].folder, /\/shop$/);
  assert.ok(calls.every((c) => c.token === `Bearer ${TOKEN}` && c.http === "GET"));
  assert.ok(calls.find((c) => c.method === "search.messages").params.query.startsWith(`<@${ME}>`));
});
test("watched needs a keyword or group, an hour and no reply", async () => {
  const m = (hours, text, more) => ({ user: "U0000MIA", ts: ts(hours), text, ...more });
  const messages = [m(2, "The UI is broken"), m(3, "build failed"), m(4, "a bug, please look"), m(0.5, "new ui"), m(5, "ui?", { reply_count: 2 }), m(6, "ui by me", { user: ME }), m(7, "see <!subteam^S01|@fe>"), m(8, "see <!subteam^S02>"), m(9, "ui bot", { bot_id: "B1" }), m(10, "ui", { subtype: "channel_join" }), m(11, `<@${ME}> ui`), m(12, "ui", { reactions: [{ name: "ok", users: [ME] }] }), m(13, "https://x.example/ui/a")];
  const { answer } = await slack(["load"], { answers: { ...found(), "conversations.history": () => ({ ok: true, messages }), "usergroups.list": () => ({ ok: true, usergroups: [{ id: "S01", handle: "fe" }, { id: "S02", handle: "be" }] }) } });
  assert.deepEqual(readSlack(answer, NOW).lists.watched.items.map((i) => i.text), ["see @fe", "a bug, please look", "The UI is broken"]);
});
test("an answer that could not be checked stays a mention, and the reason is said", async () => {
  const { answer } = await slack(["load"], { answers: { ...found(match("C00000WEB", ts(5), `<@${ME}> hi`)), "conversations.replies": () => ({ status: 429, headers: { "retry-after": "30" } }), "conversations.history": () => ({ ok: true, messages: [] }) } });
  assert.equal(readSlack(answer, NOW).lists.mentions.items.length, 1);
  assert.match(slackProblem(answer), /limit/);
});
test("at most 20 channels and 20 threads, and the rest is counted", async () => {
  const many = Array.from({ length: 25 }, (_x, i) => match("C00000WEB", ts(5 + i), `<@${ME}> ${i}`));
  const channels = Array.from({ length: 23 }, (_x, i) => ({ id: `C0000000${i}`, name: `c${i}` }));
  const { answer, calls } = await slack(["load"], { config: { ...CONFIG, channels }, answers: { ...found(...many), "conversations.history": () => ({ ok: true, messages: [] }) } });
  const count = (m) => calls.filter((c) => c.method === m).length;
  assert.deepEqual([count("conversations.replies"), count("conversations.history")], [20, 20]);
  const read = readSlack(answer, NOW);
  assert.deepEqual([read.lists.mentions.items.length, read.leftOut], [25, "5 mentions could not be checked for an answer, and 3 channels were left out."]);
});
test("Slack's marks become words", () => {
  const names = { U0000MIA: "Mia" };
  assert.equal(plain("<@U0000MIA> <@U0000BOB> <@U0000BOB|bob> <#C1|web> <#C1> <!here> <!subteam^S1|@fe> <!subteam^S1> <https://x.example/a|this> <https://x.example/b> &lt;b&gt; &amp;amp;", names),
    "@Mia @someone @bob #web #channel @here @fe @group this (https://x.example/a) https://x.example/b <b> &amp;");
  for (const part of ["<", "<@", "<https://x|", "&lt;", "<!subteam^", "<#C1|"]) {
    const from = process.cpuUsage(); plain(part.repeat(100_000 / part.length), names);
    assert.ok(process.cpuUsage(from).user < 100_000, part);
  }
});
test("every problem has a sentence, without the token", async () => {
  const cases = [
    [{ config: null }, /not connected/], [{ config: "{ nope" }, /cannot be read/], [{ config: "[]" }, /cannot be read/], [{ config: { ...CONFIG, user: {}, watch: {} } }, /cannot be read/], [{ config: { user: { id: ME }, watch: 3, channels: 4, routing: "x", delivery: [] } }, null],
    [{ env: null }, /no token/], [{ env: "SLACK_USER_TOKEN=\n" }, /no token/], [{ env: "OTHER=1\n" }, /no token/],
    [{ answers: { "auth.test": () => ({ ok: false, error: "token_revoked" }) } }, /refused the token/],
    [{ answers: { "search.messages": () => ({ ok: false, error: "missing_scope", needed: "search:read" }) } }, /search:read/],
    [{ answers: { "auth.test": () => "drop" } }, /no connection/], [{ answers: { "auth.test": () => "silent" }, limit: 1 }, /in time/], [{ answers: { "auth.test": () => ({ status: 500, text: TOKEN }) } }, /could not be read/],
    [{ answers: { "auth.test": () => ({ status: 302, headers: { location: "http://127.0.0.1:1/" } }) } }, /could not be read/],
  ];
  await Promise.all(cases.map(async ([options, says], i) => {
    const { answer } = await slack(["load"], { ...options, answers: { ...found(), ...options.answers } });
    if (says) assert.match(slackProblem(answer) ?? "", says, String(i)); else assert.equal(slackProblem(answer), null);
  }));
  assert.match(slackProblem(new Error("No such file")), /python3/);
  assert.match(slackProblem(new Error(NEEDS_PYTHON)), /Slack needs Python 3 for Windows/);
});
test("a list that failed is left out, so the last one stays", async () => {
  const { answer } = await slack(["load"], { answers: { "search.messages": () => ({ ok: false, error: "internal_error" }), "conversations.history": () => ({ ok: true, messages: [] }) } });
  assert.deepEqual(Object.keys(readSlack(answer, NOW).lists), ["watched"]);
  assert.deepEqual(readSlack({ ok: false }, NOW).lists, {});
});
test("names are shown when Slack gives them, and asked once when it does not", async () => {
  const from = found(match("C00000WEB", ts(5), `<@${ME}> ask <@U0000BOB>`));
  const config = { ...CONFIG, channels: [] };
  const good = await slack(["load"], { config, answers: { ...from, "users.info": ({ user }) => ({ ok: true, user: { profile: { display_name: user === "U0000BOB" ? "Bob" : "Mia R" } } }) } });
  const [item] = readSlack(good.answer, NOW).lists.mentions.items;
  assert.deepEqual([item.who, item.text], ["Mia R", "@you ask @Bob"]);
  const bad = await slack(["load"], { config, answers: { ...from, "users.info": () => ({ ok: false, error: "missing_scope", needed: "users:read" }) } });
  assert.equal(bad.calls.filter((c) => c.method === "users.info").length, 1);
  assert.equal(slackProblem(bad.answer), null);
});

test("a thread is read whole, with the person's style", async () => {
  const at = ts(5), home = mkdtempSync(join(tmpdir(), "bento style ")), persona = join(home, "style.md");
  writeFileSync(persona, "Short and warm.");
  const { answer } = await slack(["thread", "C00000WEB", at], { config: { ...CONFIG, persona }, answers: { "conversations.replies": () => ({ ok: true, messages: [{ user: "U0000MIA", ts: at, text: "Is &lt;b&gt; red?" }, { user: ME, ts: ts(4), text: "yes" }] }) } });
  assert.equal(answer.style, "Short and warm.");
  const text = threadText(answer, { channel: "#web", url: `${SITE}/archives/x` });
  assert.match(text, /#web[\s\S]*Someone, .*:\nIs <b> red\?[\s\S]*The person, .*:\nyes/);
});
test("send refuses every channel but the allowed one", async () => {
  const at = ts(5), posted = (r) => r.calls.filter((c) => c.method === "chat.postMessage");
  const good = await slack(["send", "D00000MIA", at, "Hi <@U0000MIA> & \"you\"\n$5"]);
  assert.deepEqual(good.answer, { ok: true });
  assert.deepEqual(posted(good).map((c) => [c.http, c.params.channel, c.params.thread_ts, c.params.text]), [["POST", "D00000MIA", at, "Hi <@U0000MIA> & \"you\"\n$5"]]);
  for (const [args, config] of [[["C00000WEB", at]], [["D00000MIA", at], { ...CONFIG, delivery: {} }], [["D00000MIA", at], { ...CONFIG, delivery: undefined }], [["D00000MIA", "1"]], [["", at], { ...CONFIG, delivery: { onlyChannelId: "" } }]]) {
    const r = await slack(["send", ...args, "Hi"], { config: config ?? CONFIG });
    assert.deepEqual([r.answer.ok, r.answer.sure, posted(r).length], [false, true, 0], JSON.stringify(args));
  }
});
test("a message that failed says whether that is certain", async () => {
  const sure = async (reply, limit) => (await slack(["send", "D00000MIA", ts(5), "Hi"], { limit, answers: { "chat.postMessage": () => reply } })).answer.sure;
  assert.deepEqual(await Promise.all([sure({ ok: false, error: "is_archived" }), sure({ status: 429 }), sure({ ok: false, error: "internal_error" }), sure({ status: 500 }), sure("drop"), sure("silent", 1.5)]), [true, true, false, false, false, false]);
});
test("the token goes to Slack only", async () => {
  for (const address of ["http://evil.example", "https://127.0.0.1:1", "http://127.0.0.1.evil.example:80", "http://127.0.0.1:1@evil.example"]) {
    const r = await slack(["load"], { address });
    assert.equal(r.answer.ok, false, address);
    assert.match(slackProblem(r.answer), /address/);
  }
});
test("a reply card for another channel offers only to copy", () => {
  assert.equal(replyWay("D00000MIA/1700000000.000100", "D00000MIA"), "send");
  for (const allowed of ["C00000WEB", null, undefined, "", "D00000MI", "D"]) assert.equal(replyWay("D00000MIA/1700000000.000100", allowed), "copy", String(allowed));
  assert.equal(threadUrl("D00000MIA/1700000000.000100", SITE), `${SITE}/archives/D00000MIA/p1700000000000100`);
  assert.equal(threadUrl("D00000MIA/1700000000.000100", null), null); // before the first load
});
test("a direct message is read with what was said around it, itself always included", async () => {
  const at = ts(5), one = { user: "U0000MIA", ts: at, text: "asked" }, around = Array.from({ length: 40 }, (_x, i) => ({ user: "U0000MIA", ts: ts(4 - i / 20), text: `later ${i}` })).reverse();
  const { answer } = await slack(["thread", "D00000MIA", at], { answers: { "conversations.replies": () => ({ ok: true, messages: [one] }), "conversations.history": () => ({ ok: true, messages: around }) } });
  assert.equal(answer.messages[0].text, "asked");
  assert.equal(answer.messages.length, 31);
  assert.deepEqual(answer.messages.map((m) => m.ts), answer.messages.map((m) => m.ts).sort());
});
test("odd marks and names do not take the list away", async () => {
  assert.equal(plain("<!subteam^constructor> <@constructor> <!subteam^__proto__>", {}, ME, {}), "@group @someone @group");
  const { answer } = await slack(["load"], { config: { ...CONFIG, channels: [] }, answers: found(match("C00000WEB", ts(5), `<@${ME}> <!subteam^constructor>`), match("C00000WEB", ts(4), `<@${ME}> fine`, { user: "constructor", username: undefined })) });
  assert.deepEqual(readSlack(answer, NOW).lists.mentions.items.map((i) => i.who), ["mia", "Someone"]);
  const broken = { ...answer, mentions: [...answer.mentions, { channel: "C00000WEB" }, null] };
  assert.equal(readSlack(broken, NOW).lists.mentions.items.length, 2);
});
test("a slow Slack gives what arrived in time, and says what did not", async () => {
  const wait = (x) => () => new Promise((done) => setTimeout(() => done(x), 230));
  const many = Array.from({ length: 20 }, (_x, i) => match(`D0000000${String.fromCharCode(65 + i)}`, ts(5 + i), `<@${ME}> ${i}`, { user: `U00000${i}` }));
  const channels = Array.from({ length: 20 }, (_x, i) => ({ id: `C0000000${String.fromCharCode(65 + i)}`, name: `c${i}` }));
  const { answer } = await slack(["load"], { limit: 2.5, config: { ...CONFIG, channels }, answers: { ...found(...many), "conversations.replies": wait({ ok: true, messages: [] }), "conversations.history": wait({ ok: true, messages: [] }), "users.info": wait({ ok: true, user: { name: "x" } }) } });
  assert.equal(answer.ok, true, JSON.stringify(answer));
  const read = readSlack(answer, NOW);
  assert.equal(read.lists.mentions.items.length, 20);
  assert.match(read.leftOut, /could not be checked|left out/);
});
test("a busy load runs side by side", async () => {
  let now = 0, most = 0;
  const count = (x) => async () => { most = Math.max(most, ++now); await new Promise((d) => setTimeout(d, 50)); now--; return x; };
  const many = Array.from({ length: 12 }, (_x, i) => match("C00000WEB", ts(5 + i), `<@${ME}> ${i}`));
  await slack(["load"], { answers: { ...found(...many), "conversations.replies": count({ ok: true, messages: [] }), "conversations.history": () => ({ ok: true, messages: [] }) } });
  assert.ok(most >= 3 && most <= 5, String(most));
});
test("what Slack did not send is said", async () => {
  const hello = { "search.messages": () => ({ ok: true, messages: { total: 340, matches: [match("C00000WEB", ts(5), `<@${ME}> a`)] } }), "conversations.replies": () => ({ ok: true, messages: [] }), "conversations.history": () => ({ ok: true, has_more: true, messages: [] }) };
  const { answer } = await slack(["load"], { answers: hello });
  const { leftOut } = readSlack(answer, NOW);
  assert.match(leftOut, /more mentions/); assert.match(leftOut, /1 channel has more messages/);
  const long = await slack(["thread", "C00000WEB", ts(5)], { answers: { "conversations.replies": () => ({ ok: true, has_more: true, messages: [{ user: "U1", ts: ts(5), text: "x" }] }) } });
  assert.match(threadText(long.answer, { channel: "#web", url: "" }), /longer than this/);
});
});
test("a thread as entries: the newest 30, the person as You", () => {
  const a = { me: "U1", names: { U2: "Mia" }, messages: [...Array.from({ length: 31 }, (_x, i) => ({ ts: `${1700000000 + i}.000100`, user: "U2", text: `m${i}` })), { ts: "1700000099.000100", user: "U1", mine: true, text: "On it <@U2>" }] };
  const list = threadEntries(a);
  assert.deepEqual([list.length, list[0], list.at(-1)], [30, { who: "Mia", at: 1700000002000, text: "m2" }, { who: "You", at: 1700000099000, text: "On it @Mia" }]);
});


const own = (more = {}) => ({
  token: OWN_TOKEN, channelSource: "config", channels: [{ id: "C00000WEB", name: "web" }],
  watch: { keywords: ["ui", "bug "] }, defaultRepo: "~/web", delivery: { onlyChannelId: "D00000MIA" }, ...more,
});

test("the person's own slack.json comes first, and without user.id asks auth.test", async () => {
  const WHO = { "auth.test": () => ({ ok: true, url: `${SITE}/`, user_id: ME, user: "Mia R" }) };
  const r = await slackOwn(["load"], { own: own(), config: CONFIG, answers: { ...found(match("C00000WEB", ts(5), `<@${ME}> hi`)), ...WHO } });
  assert.equal(r.answer.ok, true, JSON.stringify(r.answer));
  assert.equal(r.answer.me, ME);
  assert.ok(r.calls.filter((c) => c.method === "auth.test").length >= 1);
  assert.ok(r.calls.every((c) => c.token === `Bearer ${OWN_TOKEN}`), "the slack-watch token was used");
  assert.deepEqual(readSlack(r.answer, NOW).lists.mentions.items.map((i) => i.text), ["@you hi"]);
});

test("test says who the key belongs to, and only asks auth.test", async () => {
  const r = await slackOwn(["test"], { own: own(), answers: { "auth.test": () => ({ ok: true, url: `${SITE}/`, user_id: ME, user: "Mia R" }) } });
  assert.deepEqual(r.answer, { ok: true, who: "Mia R" });
  assert.deepEqual(r.calls.map((c) => [c.method, c.http, c.token]), [["auth.test", "GET", `Bearer ${OWN_TOKEN}`]]);
});

test("test reads the draft over the saved file, keeps the saved token, and makes the draft private", async () => {
  const WHO = { "auth.test": () => ({ ok: true, url: `${SITE}/`, user_id: ME, user: "Mia R" }) };
  // A saved file with an id, and a draft that changes the words only: the saved token is used.
  const r = await slackOwn(["test"], { own: own({ user: { id: ME } }), draft: { watch: { keywords: ["new"] } }, answers: WHO });
  assert.equal(r.answer.ok, true);
  assert.equal(r.calls.at(-1).token, `Bearer ${OWN_TOKEN}`);
  // A typed new token wins, and its draft is made private.
  const t = await slackOwn(["test"], { home: r.home, draft: { token: NEW_TOKEN }, draftMode: 0o644, answers: WHO });
  assert.equal(t.answer.ok, true);
  assert.equal(t.calls.at(-1).token, `Bearer ${NEW_TOKEN}`);
  assert.ok(privateRights(join(r.dir, "slack.draft.json"), 0o600), "the draft is private");
  // A draft that cannot be made private is removed and named.
  const link = join(r.dir, "slack.draft.json");
  removeFile(link);
  linkLoop(link);
  const bad = await slackOwn(["test"], { home: r.home, answers: WHO });
  assert.equal(bad.answer.problem, "private");
  assert.match(slackProblem(bad.answer), /kept private/);
  assert.ok(!existsSync(link));
});

test("a draft alone is enough to test, and a key with a line break at its end is trimmed", async () => {
  const WHO = { "auth.test": () => ({ ok: true, url: `${SITE}/`, user_id: ME, user: "Mia R" }) };
  const r = await slackOwn(["test"], { draft: { token: `${NEW_TOKEN}\n` }, answers: WHO });
  assert.equal(r.answer.ok, true);
  assert.equal(r.calls.at(-1).token, `Bearer ${NEW_TOKEN}`);
  const saved = await slackOwn(["test"], { own: own({ token: `${OWN_TOKEN}\n` }), answers: WHO });
  assert.equal(saved.answer.ok, true);
  assert.equal(saved.calls.at(-1).token, `Bearer ${OWN_TOKEN}`);
});

test("a broken own file, a missing token and a refused token each have their sentence", async () => {
  const malformed = await slackOwn(["test"], { own: "{ nope" });
  assert.equal(malformed.answer.problem, "own-settings");
  assert.match(slackProblem(malformed.answer), /saved settings cannot be read/);
  const none = await slackOwn(["test"], { own: own({ token: "" }) });
  assert.equal(none.answer.problem, "token");
  assert.match(slackProblem(none.answer), /saved key has no token/);
  const refused = await slackOwn(["test"], { own: own(), answers: { "auth.test": () => ({ ok: false, error: "token_revoked" }) } });
  assert.equal(refused.answer.problem, "auth");
  assert.match(slackProblem(refused.answer), /refused the saved token/);
  assert.equal(slackProblem(refused.answer).includes(OWN_TOKEN), false);
});

test("a complete typed draft replaces a broken own key file, and an incomplete one asks for the key again", async () => {
  const WHO = { "auth.test": () => ({ ok: true, url: `${SITE}/`, user_id: ME, user: "Mia R" }) };
  const first = await slackOwn(["test"], { own: "{ nope", draft: { token: NEW_TOKEN }, answers: WHO });
  assert.equal(first.answer.ok, true);
  assert.equal(first.calls.at(-1).token, `Bearer ${NEW_TOKEN}`);
  const stuck = await slackOwn(["test"], { home: first.home, draft: { watch: { keywords: ["ui"] } }, answers: WHO });
  assert.equal(stuck.answer.problem, "own-settings");
  assert.match(slackProblem(stuck.answer), /Add the key again in Setup/);
  assert.equal((await import("node:fs")).readFileSync(join(first.dir, "slack.json"), "utf8"), "{ nope");
});
