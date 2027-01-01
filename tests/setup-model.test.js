import { test } from "node:test";
import assert from "node:assert/strict";
import { chosenAgent, draftOf, isFirst, serviceOn, shownFor, siteAddress } from "../mods/meoworc/setup-model.js";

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
