import { test } from "node:test";
import assert from "node:assert/strict";
import { chosenAgent, draftButtonsOff, draftOf, filterWhenOff, isFirst, isOff, offSentence, pageButtonsOff, sendingIn, serviceOn, shownFor, siteAddress, sourceWhenOff, sprintStep } from "../mods/meoworc/setup-model.js";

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
  assert.deepEqual(draftOf("slack", { token: "", words: "" }), { watch: { keywords: [] } });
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
  assert.deepEqual(sprintStep(false, undefined), { apply: true, on: false }); // a missing value counts as on
  assert.deepEqual(sprintStep(true, undefined), { apply: false });
  assert.deepEqual(sprintStep(false, true), { apply: true, on: false });
  assert.deepEqual(sprintStep(true, false), { apply: true, on: true });
  assert.deepEqual(sprintStep(false, false), { apply: false });
  assert.deepEqual(sprintStep(true, true), { apply: false });
  for (const unknown of [null, undefined]) {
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
