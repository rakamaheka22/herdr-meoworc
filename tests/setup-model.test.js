import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { VERSION } from "../mods/meoworc/version.js";
import { FEEDBACK_EMPTY, FEEDBACK_FAILED, FEEDBACK_TEXT_MAX, FEEDBACK_TOO_LONG, FEEDBACK_URL, FEEDBACK_URL_MAX, feedbackTitle, feedbackUrl } from "../mods/meoworc/setup-model.js";
import { agentsFile, agentsState, agentsText, applyFound, autoOpen, boardCardStep, switchState, chosenAgent, closePlan, closedChoices, closingAgent, defaultOn, draftButtonsOff, draftLine, editedTest, finishSwitches, initialSwitches, draftOf, EXAMPLES, endsWith, filterWhenOff, finishSteps, FIRST_START, folderChoice, folderToMake, harnessChange, INSTALL, isFirst, isOff, missingFor, offSentence, pageButtonsOff, removeStep, sendStart, sendingIn, serviceOn, setupMissing, setupStep, shownFor, siteAddress, sourceWhenOff, sprintStep, testFailed, testMissing, typedFields } from "../mods/meoworc/setup-model.js";

const KNOWN = [
  { key: "claude", name: "Claude Code", run: ["claude"], installed: true },
  { key: "codex", name: "Codex", run: ["codex", "--no-daemon"], installed: true },
  { key: "opencode", name: "OpenCode", run: ["opencode"], installed: true },
  { key: "amp", name: "Amp", run: ["amp"], installed: false },
];
const NONE = KNOWN.map((a) => ({ ...a, installed: false }));

test("a new user has both services off", () => {
  const found = { jira: null, slack: null, words: false };
  assert.deepEqual([serviceOn("jira", {}, found), serviceOn("slack", {}, found)], [false, false]);
});
test("a 1.0.0 user keeps the services they had", () => {
  const found = { jira: "opencode", slack: "watch", words: true };
  assert.deepEqual([serviceOn("jira", {}, found), serviceOn("slack", {}, found)], [true, true]);
  assert.deepEqual([serviceOn("jira", undefined, undefined), serviceOn("slack", undefined, undefined)], [null, null]);
});
test("a saved choice wins over what was found", () => {
  const found = { jira: "opencode", slack: "watch", words: true };
  assert.deepEqual([serviceOn("jira", { jira: false }, found), serviceOn("slack", { slack: false }, found)], [false, false]);
  assert.deepEqual([serviceOn("jira", { jira: true }, { jira: null }), serviceOn("slack", { slack: true }, { slack: null })], [true, true]);
});
test("the agents: Claude Code for C.A.T and OpenCode for workers when installed", () => {
  assert.deepEqual(chosenAgent("lead", {}, KNOWN), { key: "claude", name: "Claude Code", installed: true });
  assert.deepEqual(chosenAgent("worker", {}, KNOWN), { key: "opencode", name: "OpenCode", installed: true });
  assert.deepEqual([chosenAgent("lead", { lead: "codex" }, KNOWN).key, chosenAgent("worker", { worker: "codex" }, KNOWN).key], ["codex", "codex"]);
});
test("when the first is missing, the first installed; nobody installed is none", () => {
  const noClaude = KNOWN.map((a) => (a.key === "claude" ? { ...a, installed: false } : a));
  assert.equal(chosenAgent("lead", {}, noClaude).key, "codex");
  const noOpen = KNOWN.map((a) => (a.key === "opencode" ? { ...a, installed: false } : a));
  assert.equal(chosenAgent("worker", {}, noOpen).key, "claude");
  const onlyCodex = KNOWN.map((a) => ({ ...a, installed: a.key === "codex" }));
  assert.deepEqual([chosenAgent("lead", {}, onlyCodex), chosenAgent("worker", {}, onlyCodex)], [{ key: "codex", name: "Codex", installed: true }, { key: "codex", name: "Codex", installed: true }]);
  assert.deepEqual([chosenAgent("lead", {}, NONE), chosenAgent("worker", {}, NONE)], [null, null]);
});
test("a saved agent that is gone is still shown as chosen, and not installed", () => {
  assert.deepEqual(chosenAgent("lead", { lead: "amp" }, KNOWN), { key: "amp", name: "Amp", installed: false });
  assert.deepEqual(chosenAgent("lead", { lead: "ghost" }, KNOWN), { key: "ghost", name: "ghost", installed: false });
});
test("the setup opens by itself only without a folder, once", () => {
  assert.equal(isFirst(null, {}), true);
  assert.equal(isFirst({ folder: "/notes/Harness" }, {}), false);
  assert.equal(isFirst(null, { closed: true }), false);
  assert.equal(isFirst({ folder: "/notes/Harness" }, { closed: true }), false);
});
test("a site address is kept as its origin, and nonsense is refused", () => {
  assert.equal(siteAddress(" team.atlassian.net/jira/x "), "https://team.atlassian.net");
  assert.equal(siteAddress("https://team.atlassian.net/jira/software"), "https://team.atlassian.net");
  assert.equal(siteAddress("HTTPS://Team.Atlassian.net/"), "https://team.atlassian.net");
  for (const bad of ["http://team.atlassian.net", "https://a@team.atlassian.net", "https://a:b@team.atlassian.net", "ftp://team.atlassian.net", "", " ", "hello world", "x", "https://", "team atlassian net"]) {
    assert.equal(siteAddress(bad), null, bad);
  }
});
test("a draft trims, splits words at commas and leaves out an empty token", () => {
  assert.deepEqual(draftOf("jira", { url: " team.atlassian.net/jira/x ", username: " mia@site.example ", token: " tok-very-secret-1\n" }),
    { url: "https://team.atlassian.net", username: "mia@site.example", token: "tok-very-secret-1" });
  assert.deepEqual(draftOf("jira", { url: "team.atlassian.net", username: "mia", token: "  " }), { url: "https://team.atlassian.net", username: "mia" });
  assert.deepEqual(draftOf("slack", { token: " xoxp-made-up-for-tests\n", words: " ui, bug ,, order " }), { token: "xoxp-made-up-for-tests", watch: { keywords: ["ui", "bug", "order"] } });
  assert.deepEqual(draftOf("slack", { token: "", words: "" }), {});
  assert.deepEqual(draftOf("jira", { url: "", username: "", token: "" }), {});
});
test("what off hides", () => {
  const all = shownFor({ jira: true, slack: true, words: true, sending: false });
  assert.deepEqual(all, { filters: ["all", "plan", "question", "jira", "slack", "watched", "draft", "waiting", "done"], sources: ["github", "jira"], sprint: true, confluence: true });
  const noJira = shownFor({ jira: false, slack: true, words: true, sending: false });
  assert.deepEqual(noJira, { filters: ["all", "plan", "question", "slack", "watched", "draft", "waiting", "done"], sources: ["github"], sprint: false, confluence: false });
  const noSlack = shownFor({ jira: true, slack: false, words: true, sending: false });
  assert.deepEqual(noSlack, { filters: ["all", "plan", "question", "jira", "draft", "waiting", "done"], sources: ["github", "jira"], sprint: true, confluence: true });
  const neither = shownFor({ jira: false, slack: false, words: true, sending: false });
  assert.deepEqual(neither, { filters: ["all", "plan", "question", "waiting", "done"], sources: ["github"], sprint: false, confluence: false });
});
test("without words there is no Watched filter, and To send stays while a card is open or a service is on", () => {
  assert.deepEqual(shownFor({ jira: false, slack: true, words: false }).filters, ["all", "plan", "question", "slack", "draft", "waiting", "done"]);
  const neither = shownFor({ jira: false, slack: false, words: false, sending: false });
  assert.deepEqual(neither.filters, ["all", "plan", "question", "waiting", "done"]);
  assert.deepEqual(shownFor({ jira: false, slack: false, words: false, sending: true }).filters, ["all", "plan", "question", "draft", "waiting", "done"]);
});
test("a service not checked yet counts as on", () => {
  assert.deepEqual(shownFor({ jira: null, slack: null, words: null, sending: false }), shownFor({ jira: true, slack: true, words: true, sending: false }));
  assert.deepEqual(shownFor({}), shownFor({ jira: true, slack: true, words: true, sending: false }));
});


test("while the services were not checked yet, nothing is hidden or changed (a 1.0.0 user's first start)", () => {
  const found = undefined, saved = {};
  const svc = { jira: serviceOn("jira", saved, found), slack: serviceOn("slack", saved, found), words: found?.words };
  assert.deepEqual([svc.jira, svc.slack, svc.words], [null, null, undefined]);
  const show = shownFor({ ...svc, sending: false });
  assert.deepEqual(show, shownFor({ jira: true, slack: true, words: true, sending: false }));
  for (const filter of ["jira", "slack", "watched", "draft"]) assert.equal(filterWhenOff(filter, show.filters), filter, filter);
  assert.equal(sourceWhenOff("jira", show.sources), "jira");
  assert.deepEqual(sprintStep(svc.jira, undefined), { apply: false });
  assert.deepEqual(sprintStep(svc.jira, null), { apply: false }); // as Herdr's shared() returns for a missing key
  assert.equal(serviceOn("jira", {}, null), null);
  assert.equal(isOff(svc, "jira"), false);
  assert.equal(isOff(svc, "slack"), false);
});

test("an active filter or Issues source that disappears falls back", () => {
  const noJira = shownFor({ jira: false, slack: true, words: false, sending: false });
  assert.equal(filterWhenOff("jira", noJira.filters), "all");
  assert.equal(filterWhenOff("slack", noJira.filters), "slack");
  assert.equal(filterWhenOff("all", noJira.filters), "all");
  assert.equal(sourceWhenOff("jira", noJira.sources), "github");
  const noWords = shownFor({ jira: true, slack: true, words: false, sending: false });
  assert.equal(filterWhenOff("watched", noWords.filters), "all");
  assert.equal(sourceWhenOff("jira", noWords.sources), "jira");
  assert.equal(filterWhenOff("draft", shownFor({ jira: false, slack: false, sending: false }).filters), "all");
  assert.equal(filterWhenOff("draft", shownFor({ jira: false, slack: false, sending: true }).filters), "draft");
});

test("the sprint card is shown or hidden only when the Jira value changes", () => {
  // Herdr's shared() gives null for a key that is missing: null and undefined both mean "on"
  for (const missing of [null, undefined]) {
    assert.deepEqual(sprintStep(false, missing), { apply: true, on: false }, String(missing)); // Jira off hides it on a fresh state
    assert.deepEqual(sprintStep(true, missing), { apply: false }, String(missing)); // Jira on does not show/rewrite on a first start
  }
  assert.deepEqual(sprintStep(false, true), { apply: true, on: false });
  assert.deepEqual(sprintStep(true, false), { apply: true, on: true });
  assert.deepEqual(sprintStep(false, false), { apply: false });
  assert.deepEqual(sprintStep(true, true), { apply: false });
  for (const unknown of [null, undefined]) {
    assert.deepEqual(sprintStep(unknown, null), { apply: false });
    assert.deepEqual(sprintStep(unknown, undefined), { apply: false });
    assert.deepEqual(sprintStep(unknown, false), { apply: false });
    assert.deepEqual(sprintStep(unknown, true), { apply: false });
  }
});

test("the sentence of a service that is off, and when a service counts as off", () => {
  assert.equal(offSentence("jira"), "Jira is off. Turn it on in Setup to send this.");
  assert.equal(offSentence("slack"), "Slack is off. Turn it on in Setup to send this.");
  assert.equal(isOff({ jira: false }, "jira"), true);
  for (const services of [{ jira: true }, { jira: null }, {}, undefined]) assert.equal(isOff(services, "jira"), false);
});


test("the To send filter stays while any unanswered comment or reply card is in the Inbox", () => {
  assert.equal(sendingIn([{ kind: "question" }, { kind: "comment", key: "b" }]), true);
  assert.equal(sendingIn([{ kind: "reply" }]), true);
  assert.equal(sendingIn([{ kind: "question" }, { kind: "done" }]), false);
  assert.deepEqual([sendingIn([]), sendingIn(undefined)], [false, false]);
});

test("the buttons of a text or page that is off: never Send again; It arrived stays while sending is unclear", () => {
  assert.deepEqual(draftButtonsOff({ sending: 5000 }), ["arrived"]);
  assert.deepEqual(draftButtonsOff({ sending: null }), ["dismiss"]);
  assert.deepEqual(draftButtonsOff({}), ["dismiss"]);
  assert.deepEqual(pageButtonsOff({ sending: 5000 }), ["arrived"]);
  assert.deepEqual(pageButtonsOff({ sending: null }), []);
  assert.deepEqual(pageButtonsOff({}), []);
});


const JIRA_FIELDS = { url: " team.atlassian.net/jira/x ", username: " mia@site.example ", token: "tok-very-secret-1\n" };
const SLACK_FIELDS = { token: " xoxp-made-up-for-tests\n", words: " ui, bug " };
const JIRA_TOKEN = "tok-very-secret-1", SLACK_TOKEN = "xoxp-made-up-for-tests";
const setup = (more = {}) => ({
  folder: { vault: "/home/mia", name: "Meoworc" }, agents: { lead: "claude", worker: "opencode" },
  jira: { on: true, fields: JIRA_FIELDS }, slack: { on: true, fields: SLACK_FIELDS }, ...more,
});

function finishIo(over = {}) {
  const log = [];
  const io = {
    log,
    draft: async (s) => { log.push(`draft ${s}`); return { ok: true, path: `/keys/${s}.draft.json` }; },
    write: async (path, text) => { log.push(`write ${path}`); (io.files ??= {})[path] = text; },
    keep: async (s) => { log.push(`keep ${s}`); return { ok: true }; },
    drop: async () => { log.push("drop"); return { ok: true }; },
    makeFolder: async (vault, name) => { log.push(`folder ${vault} ${name}`); return { ok: true, folder: `${vault}/${name}` }; },
    saveChoices: async (c) => { log.push("save"); io.saved = c; },
    noteAgents: async (f) => { log.push(`agents ${f}`); },
    ...over,
  };
  return io;
}

test("finishSteps saves the services first, then makes the folder, then saves the choices", async () => {
  const io = finishIo();
  assert.deepEqual(await finishSteps(setup(), io), { problem: null, at: null });
  assert.deepEqual(io.log, ["draft jira", "write /keys/jira.draft.json", "keep jira", "draft slack", "write /keys/slack.draft.json", "keep slack", "folder /home/mia Meoworc", "save", "agents /home/mia/Meoworc"]);
  assert.deepEqual(JSON.parse(io.files["/keys/jira.draft.json"]), { url: "https://team.atlassian.net", username: "mia@site.example", token: JIRA_TOKEN });
  assert.deepEqual(JSON.parse(io.files["/keys/slack.draft.json"]), { token: SLACK_TOKEN, watch: { keywords: ["ui", "bug"] } });
  assert.deepEqual(io.saved, { lead: "claude", worker: "opencode", jira: true, slack: true, closed: true });
  assert.ok(!io.log.join(" ").includes(JIRA_TOKEN) && !io.log.join(" ").includes(SLACK_TOKEN), "a token is in the log");
});

test("finishSteps writes the fields as they are now, whether Test ran or not, and after an edit", async () => {
  // never tested: the draft is written from the fields
  const never = finishIo();
  await finishSteps(setup({ slack: { on: true, fields: { token: "xoxp-made-up-for-tests", words: "" } } }), never);
  assert.deepEqual(JSON.parse(never.files["/keys/slack.draft.json"]), { token: SLACK_TOKEN });
  // edited after Test: the draft is written again from the fields as they are now
  const edited = finishIo();
  edited.log.push("test jira");
  await finishSteps(setup({ jira: { on: true, fields: { url: "team.atlassian.net", username: "mia@site.example", token: "tok-very-secret-1" } } }), edited);
  assert.ok(edited.log.indexOf("test jira") < edited.log.indexOf("draft jira"));
  assert.deepEqual(JSON.parse(edited.files["/keys/jira.draft.json"]), { url: "https://team.atlassian.net", username: "mia@site.example", token: JIRA_TOKEN });
});

test("a service on No drops its draft, even after Test, and writes no key", async () => {
  const io = finishIo();
  io.log.push("test slack");
  await finishSteps(setup({ jira: { on: true, fields: JIRA_FIELDS }, slack: { on: false, fields: SLACK_FIELDS } }), io);
  assert.deepEqual(io.log, ["test slack", "draft jira", "write /keys/jira.draft.json", "keep jira", "drop", "folder /home/mia Meoworc", "save", "agents /home/mia/Meoworc"]);
  assert.ok(!io.log.some((l) => l.startsWith("draft slack") || l === "keep slack"));
  assert.deepEqual(io.saved, { lead: "claude", worker: "opencode", jira: true, slack: false, closed: true });
});

test("a Yes service with nothing typed saves no key and leaves no draft, and both off drops both drafts", async () => {
  const none = finishIo();
  none.log.push("test jira", "test slack"); // a Test may have left its draft on disk
  await finishSteps(setup({ jira: { on: true, fields: {} }, slack: { on: true, fields: {} } }), none);
  assert.deepEqual(none.log, ["test jira", "test slack", "drop", "drop", "folder /home/mia Meoworc", "save", "agents /home/mia/Meoworc"]);
  assert.deepEqual(none.saved, { lead: "claude", worker: "opencode", jira: true, slack: true, closed: true });
  const both = finishIo();
  await finishSteps(setup({ jira: { on: false, fields: JIRA_FIELDS }, slack: { on: false, fields: {} } }), both);
  assert.deepEqual(both.log, ["drop", "drop", "folder /home/mia Meoworc", "save", "agents /home/mia/Meoworc"]);
  assert.deepEqual(both.saved, { lead: "claude", worker: "opencode", jira: false, slack: false, closed: true });
});

test("each failure stops at its step, names it, and nothing is saved after it", async () => {
  const run = async (over, input = setup()) => { const io = finishIo(over); const r = await finishSteps(input, io); return { r, io }; };
  let t = await run({ draft: async () => ({ ok: false, problem: "private" }) });
  assert.deepEqual(t.r, { problem: "Jira's key file could not be kept private, so it was removed. Add the key again in Setup.", at: "jira" });
  assert.deepEqual([t.io.saved, t.io.log.length], [undefined, 0]);
  t = await run({ write: async () => { throw new Error("wrote tok-very-secret-1 somewhere"); } });
  assert.deepEqual(t.r, { problem: "Jira's key could not be saved. Try again.", at: "jira" }); // never the raw error: it may hold the key
  assert.equal(t.r.problem.includes("tok-very-secret-1"), false);
  assert.equal(t.io.saved, undefined);
  t = await run({ keep: async (s) => (s === "jira" ? { ok: false, problem: "token" } : { ok: true }) });
  assert.deepEqual(t.r, { problem: "Jira's key file has no token. Add one in Setup.", at: "jira" });
  assert.deepEqual(t.io.log, ["draft jira", "write /keys/jira.draft.json"]);
  assert.ok(!t.io.log.includes("folder /home/mia Meoworc") && !t.io.log.includes("save"));
  t = await run({ keep: async (s) => (s === "slack" ? { ok: false, problem: "token", detail: "own" } : { ok: true }) });
  assert.deepEqual(t.r, { problem: "Slack's saved key has no token. Add one in Setup.", at: "slack" });
  assert.equal(t.io.saved, undefined);
  assert.ok(!t.io.log.includes("folder /home/mia Meoworc") && !t.io.log.includes("save"));
  t = await run({ makeFolder: async () => ({ ok: false, problem: "Meoworc already exists in this vault and was not made by Meoworc." }) });
  assert.deepEqual(t.r, { problem: "Meoworc already exists in this vault and was not made by Meoworc.", at: "folder" });
  assert.equal(t.io.saved, undefined);
  t = await run({ saveChoices: async () => { throw new Error("no shared state"); } });
  assert.deepEqual(t.r, { problem: "The choices could not be saved.", at: "agents" });
  t = await run({ makeFolder: async () => { throw new Error("disk full"); } });
  assert.deepEqual(t.r, { problem: "The folder could not be made.", at: "folder" });
  t = await run({ drop: async () => ({ ok: false, problem: "private" }) }, setup({ jira: { on: false, fields: {} }, slack: { on: false, fields: {} } }));
  assert.deepEqual(t.r, { problem: "Jira's key file could not be kept private, so it was removed. Add the key again in Setup.", at: "jira" });
});

test("a Yes service with no source and missing fields names what is missing", () => {
  assert.equal(missingFor("jira", {}), "Jira needs the site address, the email and the API token.");
  assert.equal(missingFor("jira", { url: "team.atlassian.net", username: "mia", token: "tok-very-secret-1" }), null);
  assert.equal(missingFor("jira", { url: "http://team.atlassian.net", username: "mia", token: "t" }), "Jira needs the site address.");
  assert.equal(missingFor("slack", {}), "Slack needs its user token.");
  assert.equal(missingFor("slack", { token: "xoxp-made-up-for-tests" }), null);
  assert.deepEqual([typedFields("jira", {}), typedFields("jira", { username: "mia" }), typedFields("slack", { words: "ui" })], [false, true, true]);
  const no = setupMissing({ jira: { on: true, fields: {}, source: null }, slack: { on: false, fields: {}, source: null } });
  assert.deepEqual(no, { at: "jira", problem: "Jira needs the site address, the email and the API token." });
  assert.equal(setupMissing({ jira: { on: true, fields: {}, source: "opencode" }, slack: { on: false, fields: {}, source: null } }), null);
  assert.equal(setupMissing({ jira: { on: true, fields: { url: "team.atlassian.net", username: "mia", token: "t" }, source: null }, slack: { on: true, fields: {}, source: "watch" } }), null);
  assert.deepEqual(setupMissing({ jira: { on: false, fields: {}, source: null }, slack: { on: true, fields: {}, source: null } }), { at: "slack", problem: "Slack needs its user token." });
});

test("the folder is locked only while it is still there", () => {
  assert.deepEqual(folderChoice("/v/Harness", true), { folder: "/v/Harness", locked: true });
  assert.deepEqual(folderChoice("/v/Harness", false), { folder: "/v/Harness", locked: false });
  assert.deepEqual(folderChoice(null, false), { folder: null, locked: false });
});


test("after Finish: the starting screen comes after the first setup only; no agent means install", () => {
  assert.equal(endsWith(false, "claude"), "start");
  assert.equal(endsWith(false, "codex"), "start");
  assert.equal(endsWith(true, "claude"), "close"); // a later change just saves and closes
  assert.equal(endsWith(true, null), "close");
  assert.equal(endsWith(false, null), "install");
  assert.equal(endsWith(false, ""), "install");
});

test("the examples only fill the box, and nothing is sent until the person sends it", async () => {
  assert.deepEqual(EXAMPLES, [
    ["Get to know a project", "Get to know my project in ~/code/shop: how to run and test it"],
    ["Fix a bug", "Fix this bug in ~/code/shop: "],
    ["Build something", "Build this in ~/code/shop: "],
  ]);
  assert.equal(FIRST_START, "The first time, your agent may ask in its terminal whether to trust this folder, or to sign in. Answer it there.");
  assert.equal(INSTALL, "Install an agent first, such as Claude Code, then open C.A.T from the top bar.");
  const asked = [];
  const io = { ask: async (t) => { asked.push(t); } };
  // an empty box only opens C.A.T: nothing is asked
  assert.deepEqual(await sendStart("", io), { sent: true, problem: null });
  assert.deepEqual(await sendStart("   ", io), { sent: true, problem: null });
  assert.deepEqual(asked, []);
  // what the person wrote goes as one message
  assert.deepEqual(await sendStart(`${EXAMPLES[1][1]}fails on Safari`, io), { sent: true, problem: null });
  assert.deepEqual(asked, [`${EXAMPLES[1][1]}fails on Safari`]);
  // a message that cannot be saved is not opened, and says why
  const bad = { ask: async () => { throw new Error("The notes folder is not where it was."); } };
  assert.deepEqual(await sendStart("Do this", bad), { sent: false, problem: "The notes folder is not where it was." });
});


test("a key of its own instead of OpenCode or slack-watch needs every field, for Finish and for Test", () => {
  // "Use a key of its own instead": a source being replaced cannot fill the gaps
  assert.deepEqual(setupMissing({ jira: { on: true, fields: { token: "tok-very-secret-1" }, source: "opencode", own: true } }),
    { at: "jira", problem: "Jira needs the site address and the email." });
  assert.equal(setupMissing({ jira: { on: true, fields: { url: "team.atlassian.net", username: "mia", token: "tok-very-secret-1" }, source: "opencode", own: true } }), null);
  // a saved own key being kept (no typing) or replaced with only a new token may lean on the saved rest
  assert.equal(setupMissing({ jira: { on: true, fields: {}, source: "own", own: false } }), null);
  assert.equal(setupMissing({ jira: { on: true, fields: { token: "tok-very-secret-1" }, source: "own", own: false } }), null);
  // Test: the same rule
  assert.equal(testMissing("jira", { fields: { token: "tok-very-secret-1" }, source: "opencode", own: true }), "Jira needs the site address and the email.");
  assert.equal(testMissing("jira", { fields: { token: "tok-very-secret-1" }, source: "own", own: false }), null);
  assert.equal(testMissing("jira", { fields: { url: "http://bad", token: "t" }, source: "own", own: false }), "Jira needs the site address.");
  assert.equal(testMissing("slack", { fields: {}, source: "watch", own: true }), "Slack needs its user token.");
  assert.equal(testMissing("slack", { fields: { token: "t" }, source: "watch", own: true }), null);
});

test("the setup runs one thing at a time, and closing waits for it or is refused", () => {
  const idle = setupStep({}, "finish");
  assert.deepEqual(idle, { activity: "finish", closed: false, finished: false });
  assert.equal(setupStep(idle, "finish"), null); // a second Finish is refused
  assert.equal(setupStep(idle, "test"), null); // Test and Finish never run together
  assert.equal(setupStep(idle, "cancel"), null); // Cancel is refused while Finish runs
  const closing = setupStep(idle, "close");
  assert.deepEqual(closing, { activity: "finish", closed: true, finished: false }); // Escape waits for Finish
  assert.equal(setupStep(idle, "end").activity, null);
  const done = setupStep(idle, "done");
  assert.deepEqual(done, { activity: null, closed: false, finished: true });
  assert.equal(setupStep(done, "test"), null);
  const testing = setupStep({}, "test");
  assert.deepEqual(testing, { activity: "test", closed: false, finished: false });
  assert.equal(setupStep(testing, "test"), null);
  assert.equal(setupStep(testing, "finish"), null);
  assert.equal(setupStep(testing, "cancel").closed, true); // Cancel waits for Test to end, then drops
  assert.equal(setupStep(setupStep(testing, "end"), "finish").activity, "finish");
  const closed = setupStep({}, "cancel");
  assert.equal(setupStep(closed, "test"), null); // after closing nothing starts again
});

test("closing keeps the choices it has now, and a finished setup is not written again", () => {
  assert.deepEqual(closedChoices({ lead: "codex", worker: "opencode", jira: true, slack: false }), { lead: "codex", worker: "opencode", jira: true, slack: false, closed: true });
  assert.deepEqual(closedChoices(null), { closed: true });
});

test("a locked folder is made again as itself, never as a new folder, and keeps its harness state", () => {
  assert.deepEqual(folderToMake({ folderLocked: true, currentFolder: "/v/AI Harness", vault: "/home/mia", name: "Meoworc" }), { vault: "/v", name: "AI Harness" });
  assert.deepEqual(folderToMake({ folderLocked: false, currentFolder: "/v/AI Harness", vault: "/home/mia", name: " Meoworc " }), { vault: "/home/mia", name: "Meoworc" });
  assert.deepEqual(folderToMake({ folderLocked: false, currentFolder: null, vault: "/home/mia", name: "  " }), { vault: "/home/mia", name: "Meoworc" });
  assert.deepEqual(folderToMake({ folderLocked: false, currentFolder: null, vault: "/v", name: "Notes" }), { vault: "/v", name: "Notes" });
  // createHarness saves nothing when the folder is the one already set up: its coordinator and workers stay
  const current = { folder: "/v/AI Harness", coordinator: "t1", workers: [{ terminal: "t1", at: 1 }], talked: true, met: true };
  assert.equal(harnessChange(current, "/v/AI Harness"), null);
  assert.deepEqual(harnessChange(current, "/home/mia/Meoworc"), { folder: "/home/mia/Meoworc", workers: [{ terminal: "t1", at: 1 }] });
  assert.deepEqual(harnessChange(undefined, "/x"), { folder: "/x", workers: [] });
});

test("Remove turns the service off only when no other source is left", () => {
  assert.deepEqual(removeStep({ jira: null, slack: null }, "jira"), { sources: { jira: null, slack: null }, on: false });
  assert.deepEqual(removeStep({ jira: "opencode", slack: null }, "jira"), { sources: { jira: "opencode", slack: null }, on: true });
  assert.deepEqual(removeStep({ jira: null, slack: "own" }, "jira"), { sources: { jira: null, slack: "own" }, on: false });
});

test("sentences for failures that gave no answer never show a raw error text", () => {
  assert.equal(testFailed("jira"), "Jira could not be checked. Try again.");
  assert.equal(testFailed("slack"), "Slack could not be checked. Try again.");
  assert.equal(testFailed("jira").includes("tok-very-secret-1"), false);
});


test("Finish writes the folder's .agents inside the folder, never at /.agents, with the real harness.sh", async () => {
  const base = mkdtempSync(join(tmpdir(), "bento finish ")), vault = join(base, "My Vault");
  mkdirSync(vault);
  const script = fileURLToPath(new URL("../mods/meoworc/harness.sh", import.meta.url));
  const io = finishIo({
    makeFolder: async (v, n) => {
      const r = spawnSync("sh", [script, "init", v, n], { encoding: "utf8" });
      assert.equal(r.status, 0, r.stderr);
      return { ok: true, folder: r.stdout.trim() }; // as createHarness returns it
    },
    noteAgents: async (folder) => {
      io.noted = folder;
      writeFileSync(agentsFile(folder), agentsText("opencode", [
        { key: "claude", name: "Claude Code", installed: true },
        { key: "amp", name: "Amp", installed: false },
      ]));
    },
  });
  const r = await finishSteps({ folder: { vault, name: "Meoworc" }, agents: { lead: "claude", worker: "opencode" }, jira: { on: false }, slack: { on: false } }, io);
  assert.deepEqual(r, { problem: null, at: null });
  const folder = join(vault, "Meoworc");
  assert.equal(io.noted, folder); // the folder from makeFolder, not ""
  assert.equal(readFileSync(join(folder, ".agents"), "utf8"), "Default for workers: opencode\nAgents a plan can use, by name:\n- claude (Claude Code)\n");
  // an empty or relative folder is refused: never "/.agents"
  for (const bad of ["", undefined, "/", "relative/notes", "notes"]) assert.throws(() => agentsFile(bad), /not known/, String(bad));
  assert.equal(agentsFile("/v/My Notes"), "/v/My Notes/.agents");
});


test("the setup opens by itself once: opening it by itself is remembered as closed right then", () => {
  assert.deepEqual(autoOpen(null, {}), { open: true, choices: { closed: true } });
  const saved = { lead: "codex", worker: "opencode", jira: true, slack: false };
  assert.deepEqual(autoOpen(null, saved), { open: true, choices: { ...saved, closed: true } });
  assert.equal(autoOpen(null, closedChoices(saved)), null); // the next start does not open it again
  assert.equal(autoOpen({ folder: "/v/notes" }, {}), null); // a folder exists: it never opens by itself
  // a person who closed the first dialog and sets up later still sees the closing screen after Finish
  const first = autoOpen(null, {});
  assert.equal(isFirst(null, first.choices), false);
  assert.equal(endsWith(false, "claude"), "start"); // Setup was opened later with no folder: hadFolder was false
  assert.equal(endsWith(true, "claude"), "close"); // changing an existing setup just saves and closes
});


test("the Jira and Slack switches: unknown is No, then the saved choice or the source, never a touch", () => {
  assert.equal(defaultOn("jira", {}, undefined), false); // not read yet, or python3 missing
  assert.equal(defaultOn("slack", {}, undefined), false);
  assert.equal(defaultOn("jira", { jira: true }, undefined), true); // a saved Yes stands even when unknown
  assert.equal(defaultOn("jira", {}, { jira: "opencode", slack: null }), true); // answered with a source: a 1.0.0 user sees Yes
  assert.equal(defaultOn("jira", {}, { jira: null, slack: null }), false); // answered without one: a new user starts off
  assert.equal(defaultOn("slack", {}, { jira: "opencode", slack: "watch" }), true);
  assert.equal(defaultOn("jira", { jira: false }, { jira: "opencode" }), false); // a saved No wins over a source
  const start = { jira: { value: false, touched: false }, slack: { value: false, touched: false } };
  assert.deepEqual(applyFound(start, {}, { jira: "opencode", slack: "watch" }), { jira: { value: true, touched: false }, slack: { value: true, touched: false } });
  assert.deepEqual(applyFound(start, {}, { jira: null, slack: null }), start);
  const touched = { jira: { value: false, touched: true }, slack: { value: false, touched: false } };
  assert.deepEqual(applyFound(touched, {}, { jira: "opencode", slack: "watch" }), { jira: { value: false, touched: true }, slack: { value: true, touched: false } });
  assert.deepEqual(applyFound(start, {}, undefined), start); // python3 missing: unknown stays No
  assert.deepEqual(applyFound(start, { jira: true }, undefined), { jira: { value: true, touched: false }, slack: { value: false, touched: false } });
});


test("closing drops drafts at once, and again after a Test that ends later", () => {
  assert.deepEqual(closePlan({ activity: null }), { wait: null, dropNow: true, dropAgain: false });
  assert.deepEqual(closePlan({ activity: "test" }), { wait: "test", dropNow: true, dropAgain: true }); // never waits for the Test before dropping
  assert.deepEqual(closePlan({ activity: "finish" }), { wait: "finish", dropNow: false, dropAgain: false }); // Finish sets its own drafts right
  assert.deepEqual(closePlan(undefined), { wait: null, dropNow: true, dropAgain: false });
});

test("a Test's answer no longer stands once its fields are edited", () => {
  const tested = { jira: { ok: true, sentence: "Connected as Mia." }, slack: { ok: true, sentence: "Connected as mia." } };
  assert.deepEqual(editedTest(tested, "jira"), { jira: null, slack: tested.slack });
  assert.deepEqual(editedTest(tested, "slack"), { jira: tested.jira, slack: null });
});

test("agents that could not be read are not said to be none installed, on the step or the closing screen", () => {
  assert.equal(agentsState(null, true), "error");
  assert.equal(agentsState(null, false), "loading");
  assert.deepEqual([agentsState([], false), agentsState([{ key: "amp", installed: false }], false)], ["none", "none"]);
  assert.equal(agentsState([{ key: "claude", installed: true }], false), "ready");
  // closing screen: only a true "none installed" offers install; a failed read still offers a start
  assert.equal(closingAgent([], false, "claude"), null);
  assert.equal(endsWith(false, closingAgent([], false, "claude")), "install");
  assert.equal(closingAgent(null, true, "claude"), "unknown");
  assert.equal(endsWith(false, closingAgent(null, true, "claude")), "start");
  assert.equal(closingAgent(null, false, "claude"), "unknown"); // still loading is not "none installed" either
  assert.equal(endsWith(false, closingAgent(null, false, "claude")), "start");
  assert.equal(closingAgent([{ key: "claude", installed: true }], false, "claude"), "claude");
  assert.equal(closingAgent([{ key: "claude", installed: true }], false, null), "agent");
});

test("the line above a text to send never says Slack has to load when Slack is off", () => {
  assert.equal(draftLine({ kind: "reply", off: true, early: true }), "Slack reply");
  assert.equal(draftLine({ kind: "reply", off: false, early: true }), "Slack has to load once before this can go out.");
  assert.equal(draftLine({ kind: "reply", off: false, early: false, canSend: true }), "Slack reply, in your name");
  assert.equal(draftLine({ kind: "reply", off: false, early: false, canSend: false }), "Slack reply, for you to paste and send");
  assert.equal(draftLine({ kind: "comment", ticket: "ABC-1", off: true, early: true }), "Comment on ABC-1, in your name");
});


test("the switches are seeded at once, and Finish never saves a guess before the lookup answers", () => {
  // at once: a saved Yes, or a source already found
  assert.deepEqual(initialSwitches({ jira: true }, undefined), { jira: { value: true, touched: false }, slack: { value: false, touched: false } });
  const found = { jira: "opencode", slack: "watch" };
  assert.deepEqual(initialSwitches({}, found), { jira: { value: true, touched: false }, slack: { value: true, touched: false } });
  // Finish before the answer: an untouched switch is still unknown, never saved as No
  const early = initialSwitches({}, undefined);
  assert.deepEqual(finishSwitches(early, {}, undefined), { jira: null, slack: null });
  // after the lookup answers, it is applied to the untouched switches, then what is saved is right
  const answered = applyFound(early, {}, found);
  assert.deepEqual(finishSwitches(answered, {}, found), { jira: true, slack: true });
  // lookup failed and untouched: not saved at all, so it stays unknown instead of becoming No
  assert.deepEqual(finishSwitches(early, {}, undefined), { jira: null, slack: null });
  // lookup failed and touched: only what the person pressed is saved; a saved choice still stands
  const touched = { jira: { value: true, touched: true }, slack: { value: false, touched: false } };
  assert.deepEqual(finishSwitches(touched, {}, undefined), { jira: true, slack: null });
  assert.deepEqual(finishSwitches(early, { slack: true }, undefined), { jira: null, slack: true });
  // the persons own press wins over a saved choice and over the source
  assert.deepEqual(finishSwitches(touched, { jira: false, slack: true }, found), { jira: true, slack: true });
  // a lookup that failed after an earlier check still knows what that check found
  assert.deepEqual(finishSwitches(early, {}, found), { jira: true, slack: true });
});

test("finishSteps leaves an unknown service unknown: not dropped, and not saved as No", async () => {
  const io = finishIo();
  const r = await finishSteps({ folder: { vault: "/home/mia", name: "Meoworc" }, agents: { lead: "claude", worker: "opencode" }, jira: { on: null, fields: {} }, slack: { on: null, fields: {} } }, io);
  assert.deepEqual(r, { problem: null, at: null });
  assert.deepEqual(io.log, ["folder /home/mia Meoworc", "save", "agents /home/mia/Meoworc"]);
  assert.deepEqual(io.saved, { lead: "claude", worker: "opencode", closed: true }); // no jira/slack keys at all
  // one touched Yes and one unknown: only the touched one is saved
  const two = finishIo();
  await finishSteps({ folder: { vault: "/home/mia", name: "Meoworc" }, agents: { lead: "claude", worker: "opencode" }, jira: { on: true, fields: {} }, slack: { on: null, fields: {} } }, two);
  assert.deepEqual(two.saved, { lead: "claude", worker: "opencode", jira: true, closed: true });
});

test("feedback for a service someone does not use opens a new GitHub issue, with nothing else in it", () => {
  assert.equal(VERSION, JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version); // the mod and package agree
  assert.equal(FEEDBACK_URL, "https://github.com/rakamaheka22/herdr-meoworc/issues/new");
  assert.deepEqual([feedbackTitle("jira"), feedbackTitle("slack")], ["Feedback: another service than Jira", "Feedback: another service than Slack"]);
  const text = 'Linear & Trello #1 100% "quoted" and \'single\' é 語\nsecond line &body=evil&title=x';
  const { url } = feedbackUrl({ service: "jira", text, version: "1.1.0", system: "macos", folder: "/Users/mia/code/shop", name: "mia", agent: "claude", account: "me@example.com" });
  assert.ok(url.startsWith(`${FEEDBACK_URL}?`));
  // Exactly two parameters, whatever the text holds: it cannot add or change one.
  assert.equal(url.split("&").length, 2);
  assert.ok(!url.includes("#"));
  assert.deepEqual([...new URL(url).searchParams.keys()], ["title", "body"]);
  const parsed = new URL(url);
  assert.equal(parsed.searchParams.get("title"), "Feedback: another service than Jira");
  assert.equal(parsed.searchParams.get("body"), `${text}\n\nMeoworc 1.1.0 on macos`);
  // The special signs are encoded, so they arrive as written.
  for (const enc of ["%26", "%23", "%25", "%22", "%27", "%C3%A9", "%E8%AA%9E", "%0A"]) assert.ok(url.includes(enc), enc);
  // No folder, name, agent, account or key goes along, even when handed in.
  for (const extra of ["/Users/mia", "www.example.com", "claude", "shop"]) assert.ok(!url.includes(extra), extra);
  assert.equal(new URL(feedbackUrl({ service: "slack", text: "Teams", version: "1.1.0", system: "windows" }).url).searchParams.get("title"), "Feedback: another service than Slack");
  assert.match(new URL(feedbackUrl({ service: "slack", text: "Teams", version: "1.1.0", system: "windows" }).url).searchParams.get("body"), /Meoworc 1\.1\.0 on windows$/);
  assert.match(new URL(feedbackUrl({ service: "jira", text: "x", version: "1.1.0", system: "linux" }).url).searchParams.get("body"), /on linux$/);
  assert.match(new URL(feedbackUrl({ service: "jira", text: "x", version: "1.1.0", system: "beos" }).url).searchParams.get("body"), /on unknown$/);
});

test("feedback is refused when empty or too long, and never cut to fit", () => {
  for (const none of ["", "   ", "\n\t", null, undefined]) {
    const r = feedbackUrl({ service: "jira", text: none, version: "1.1.0", system: "macos" });
    assert.deepEqual(r, { problem: FEEDBACK_EMPTY });
    assert.equal(FEEDBACK_EMPTY, "Write what you use first.");
  }
  // 1000 characters fit; 1001 do not, and no address with a silently cut text comes back.
  const most = "a".repeat(FEEDBACK_TEXT_MAX);
  const ok = feedbackUrl({ service: "jira", text: most, version: "1.1.0", system: "macos" });
  assert.ok(ok.url.length <= FEEDBACK_URL_MAX, `${ok.url.length}`);
  assert.equal(new URL(ok.url).searchParams.get("body"), `${most}\n\nMeoworc 1.1.0 on macos`);
  const over = feedbackUrl({ service: "jira", text: "a".repeat(FEEDBACK_TEXT_MAX + 1), version: "1.1.0", system: "macos" });
  assert.deepEqual(over, { problem: FEEDBACK_TOO_LONG });
  // Letters that grow when encoded can push the whole address past 6000 before the text box's limit.
  const wide = "語".repeat(700);
  assert.ok(wide.length < FEEDBACK_TEXT_MAX);
  assert.equal(encodeURIComponent(wide).length > FEEDBACK_URL_MAX, true);
  assert.deepEqual(feedbackUrl({ service: "slack", text: wide, version: "1.1.0", system: "linux" }), { problem: FEEDBACK_TOO_LONG });
  assert.match(FEEDBACK_TOO_LONG, /too long/);
  assert.match(FEEDBACK_FAILED, /could not be opened/);
});

test("feedback counts characters, not UTF-16 units, and never throws on a lone surrogate", () => {
  // 999 ASCII letters and one emoji: 1000 characters (1001 UTF-16 units) — accepted whole, not cut in half.
  const emoji = "😀", exact = "a".repeat(FEEDBACK_TEXT_MAX - 1) + emoji;
  const r = feedbackUrl({ service: "jira", text: exact, version: "1.1.0", system: "macos" });
  assert.ok(r.url, JSON.stringify(r));
  assert.equal(new URL(r.url).searchParams.get("body"), `${exact}\n\nMeoworc 1.1.0 on macos`);
  assert.ok(exact.length > FEEDBACK_TEXT_MAX, "it is over 1000 UTF-16 units and still fits");
  // 1001 characters do not fit.
  assert.deepEqual(feedbackUrl({ service: "jira", text: `${exact}x`, version: "1.1.0", system: "macos" }), { problem: FEEDBACK_TOO_LONG });
  // A stored value with half an emoji does not crash the button: it is made whole for the address.
  const broken = feedbackUrl({ service: "slack", text: `Teams\ud83d`, version: "1.1.0", system: "windows" });
  assert.ok(broken.url, JSON.stringify(broken));
  assert.ok(new URL(broken.url).searchParams.get("body").startsWith("Teams\uFFFD"), "the lone half becomes a replacement character");
});

test("the switch, the step and Finish share one three-way rule: on, off, not known", () => {
  assert.equal(switchState({}, {}, undefined, "jira"), null); // lookup failed or never answered, untouched: not known
  assert.equal(switchState({ jira: { value: false, touched: false } }, {}, undefined, "jira"), null); // untouched false is not off
  assert.equal(switchState({}, { jira: true }, undefined, "jira"), "on"); // a saved choice stands
  assert.equal(switchState({}, { jira: false }, undefined, "jira"), "off");
  assert.equal(switchState({}, {}, { jira: "opencode", slack: null }, "jira"), "on"); // found
  assert.equal(switchState({}, {}, { jira: null, slack: null }, "jira"), "off");
  assert.equal(switchState({ jira: { value: true, touched: true } }, {}, undefined, "jira"), "on"); // the person pressed it
  assert.equal(switchState({ jira: { value: false, touched: true } }, { jira: true }, { jira: "own" }, "jira"), "off");
  // Finish saves the same answer: true for on, false for off, null for not known (never saved as No).
  assert.deepEqual(finishSwitches({}, {}, undefined), { jira: null, slack: null });
  assert.deepEqual(finishSwitches({}, { jira: true }, undefined), { jira: true, slack: null });
  assert.deepEqual(finishSwitches({ jira: { value: true, touched: true } }, {}, undefined), { jira: true, slack: null });
  assert.deepEqual(finishSwitches({ jira: { value: false, touched: true } }, {}, { jira: "opencode", slack: null }), { jira: false, slack: false });
});

test("the Board card is placed once for a 1.1.0 user whose Jira was already off, then only when Jira changes", () => {
  // 1.1.0 saved only meoworc.sprint = false for Jira off; the new card was never shown: place both once.
  assert.deepEqual(boardCardStep(false, false, undefined), { apply: true, on: false });
  assert.equal(boardCardStep(true, true, undefined).apply, true);
  // Unknown Jira: never touch the cards.
  for (const unknown of [null, undefined]) assert.deepEqual(boardCardStep(unknown, false, undefined), { apply: false });
  assert.deepEqual(boardCardStep(null, false, true), { apply: false });
  // After the card was placed: only a change of Jira applies.
  assert.deepEqual(boardCardStep(false, false, true), { apply: false });
  assert.deepEqual(boardCardStep(true, true, true), { apply: false });
  assert.deepEqual(boardCardStep(false, true, true), { apply: true, on: false });
  assert.deepEqual(boardCardStep(true, false, true), { apply: true, on: true });
});
