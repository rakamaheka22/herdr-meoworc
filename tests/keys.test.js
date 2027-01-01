import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const helper = fileURLToPath(new URL("../mods/meoworc/keys.py", import.meta.url));
const PY = spawnSync("which", ["python3"], { encoding: "utf8" }).stdout.trim();
const TOKEN = "tok-very-secret-1", SLACK_TOKEN = "xoxp-made-up-for-tests";
const root = () => mkdtempSync(join(tmpdir(), "bento keys "));
const mode = (path) => statSync(path).mode & 0o777;

function keys(args, { home = root(), path = process.env.PATH } = {}) {
  const r = spawnSync(PY, [helper, ...args], { encoding: "utf8", env: { PATH: path, HOME: home, XDG_CONFIG_HOME: home } });
  assert.equal(r.stderr, "");
  for (const secret of [TOKEN, SLACK_TOKEN]) assert.ok(!r.stdout.includes(secret), "a token shows");
  return { home, ...JSON.parse(r.stdout) };
}
const folder = (home) => join(home, "meoworc");
const put = (home, name, text, m = 0o600) => {
  mkdirSync(folder(home), { recursive: true });
  writeFileSync(join(folder(home), name), typeof text === "string" ? text : JSON.stringify(text));
  chmodSync(join(folder(home), name), m);
};
const json = (home, name) => JSON.parse(readFileSync(join(folder(home), name), "utf8"));
function bin(home, name) {
  const dir = join(home, "bin");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, name), "#!/bin/sh\nexit 0\n");
  chmodSync(join(dir, name), 0o755);
  return dir;
}

test("status: a new user has nothing, and the tools are said", () => {
  const home = root(), empty = bin(home, "nothing");
  const a = keys(["status"], { home, path: empty });
  assert.deepEqual([a.ok, a.jira, a.slack, a.words, a.tools], [true, null, null, false, { uvx: false }]);
  const withUvx = keys(["status"], { home, path: `${bin(home, "uvx")}:${process.env.PATH}` });
  assert.equal(withUvx.tools.uvx, true);
});

test("status names malformed OpenCode settings, and a switched-off or absent Jira", () => {
  const home = root();
  mkdirSync(join(home, "opencode"));
  const write = (text) => writeFileSync(join(home, "opencode", "opencode.json"), text);
  write("{ nope");
  assert.equal(keys(["status"], { home }).jira, "opencode");
  write(JSON.stringify({ mcp: { other: { type: "remote" } } }));
  assert.equal(keys(["status"], { home }).jira, null);
  write(JSON.stringify({ mcp: { atlassian: { command: ["x"], environment: { JIRA_URL: "https://a.example" } } } }));
  assert.equal(keys(["status"], { home }).jira, "opencode");
  write(JSON.stringify({ mcp: { atlassian: { command: ["x"], enabled: false, environment: { JIRA_URL: "https://a.example" } } } }));
  assert.equal(keys(["status"], { home }).jira, null);
});

test("status names a slack-watch without a token, and its words", () => {
  const home = root();
  mkdirSync(join(home, "slack-watch"));
  assert.equal(keys(["status"], { home }).slack, null); // the folder alone is not a source
  writeFileSync(join(home, "slack-watch", "config.json"), JSON.stringify({ watch: { keywords: ["ui"] } }));
  const a = keys(["status"], { home });
  assert.deepEqual([a.slack, a.words], ["watch", true]);
  writeFileSync(join(home, "slack-watch", "config.json"), JSON.stringify({ watch: { keywords: [] } }));
  assert.deepEqual([keys(["status"], { home }).slack, keys(["status"], { home }).words], ["watch", false]);
  // a watcher that finds messages by group has words too
  writeFileSync(join(home, "slack-watch", "config.json"), JSON.stringify({ watch: { mentionGroups: ["fe"] } }));
  assert.deepEqual([keys(["status"], { home }).slack, keys(["status"], { home }).words], ["watch", true]);
  writeFileSync(join(home, "slack-watch", "config.json"), "{ nope");
  assert.equal(keys(["status"], { home }).slack, "watch"); // broken, but there: the page says why
});

test("status: the person's own files come first, even when they are broken", () => {
  const home = root();
  mkdirSync(join(home, "opencode", ".."), { recursive: true });
  mkdirSync(join(home, "opencode"), { recursive: true });
  writeFileSync(join(home, "opencode", "opencode.json"), JSON.stringify({ mcp: { atlassian: { command: ["x"], environment: { JIRA_URL: "https://a.example" } } } }));
  mkdirSync(join(home, "slack-watch"));
  writeFileSync(join(home, "slack-watch", "config.json"), JSON.stringify({ watch: { keywords: ["ui"] } }));
  put(home, "jira.json", "{ nope", 0o600);
  put(home, "slack.json", JSON.stringify({ watch: { keywords: ["bug"] } }), 0o600);
  const a = keys(["status"], { home });
  assert.deepEqual([a.jira, a.slack, a.words], ["own", "own", true]);
  put(home, "slack.json", JSON.stringify({ watch: { keywords: [], mentionGroups: ["fe"] } }), 0o600);
  assert.equal(keys(["status"], { home }).words, true);
});

test("draft makes a private folder and an empty draft, replacing an old one", () => {
  const home = root();
  const r = keys(["draft", "jira"], { home });
  assert.equal(r.ok, true);
  assert.equal(r.path, join(folder(home), "jira.draft.json"));
  assert.deepEqual([mode(folder(home)), mode(r.path), readFileSync(r.path, "utf8")], [0o700, 0o600, ""]);
  put(home, "jira.draft.json", "old words", 0o644);
  const again = keys(["draft", "jira"], { home });
  assert.deepEqual([mode(again.path), readFileSync(again.path, "utf8")], [0o600, ""]);
  assert.equal(keys(["draft", "slack"], { home }).path, join(folder(home), "slack.draft.json"));
});

test("keep writes the saved file privately, merges the draft and deletes it", () => {
  const home = root();
  keys(["draft", "jira"], { home });
  put(home, "jira.draft.json", { url: "https://team.atlassian.net", username: "mia@site.example", token: `${TOKEN}\n` });
  assert.equal(keys(["keep", "jira"], { home }).ok, true);
  assert.deepEqual([mode(folder(home)), mode(join(folder(home), "jira.json"))], [0o700, 0o600]);
  assert.deepEqual(json(home, "jira.json"), { url: "https://team.atlassian.net", username: "mia@site.example", token: TOKEN });
  assert.ok(!existsSync(join(folder(home), "jira.draft.json")));
  keys(["draft", "slack"], { home });
  put(home, "slack.draft.json", { token: SLACK_TOKEN, watch: { keywords: ["ui"] } }, 0o644);
  assert.equal(keys(["keep", "slack"], { home }).ok, true);
  assert.equal(mode(join(folder(home), "slack.json")), 0o600);
  assert.deepEqual(json(home, "slack.json"), { token: SLACK_TOKEN, watch: { keywords: ["ui"] } });
});

test("keep without a new token keeps the saved token", () => {
  const home = root();
  put(home, "jira.json", { url: "https://old.atlassian.net", username: "mia", token: TOKEN });
  keys(["draft", "jira"], { home });
  put(home, "jira.draft.json", { url: "https://team.atlassian.net", username: "mia@site.example" });
  assert.equal(keys(["keep", "jira"], { home }).ok, true);
  assert.deepEqual(json(home, "jira.json"), { url: "https://team.atlassian.net", username: "mia@site.example", token: TOKEN });
});

test("keep fails without a token and leaves the saved file as it was", () => {
  const home = root();
  const before = { url: "https://old.atlassian.net", username: "mia" };
  put(home, "jira.json", before);
  keys(["draft", "jira"], { home });
  put(home, "jira.draft.json", { url: "https://team.atlassian.net", username: "mia" });
  const r = keys(["keep", "jira"], { home });
  assert.deepEqual([r.ok, r.problem], [false, "token"]);
  assert.deepEqual(json(home, "jira.json"), before);
  assert.ok(existsSync(join(folder(home), "jira.draft.json")));
  assert.deepEqual([keys(["keep", "slack"], { home }).problem], ["draft"]); // nothing was typed
});

test("slack keep merges over the saved settings, and a token file that cannot be made private is refused", () => {
  const home = root();
  const saved = {
    token: SLACK_TOKEN, channelSource: "config", channels: [{ id: "C00000WEB", name: "web" }],
    watch: { keywords: ["old"], mentionUserId: "U00000ME" }, routing: [{ keywords: ["checkout"], repo: "~/shop" }], delivery: { onlyChannelId: "D00000MIA" },
  };
  put(home, "slack.json", saved);
  keys(["draft", "slack"], { home });
  put(home, "slack.draft.json", { watch: { keywords: ["ui", "bug"] } });
  assert.equal(keys(["keep", "slack"], { home }).ok, true);
  assert.deepEqual(json(home, "slack.json"), { ...saved, watch: { keywords: ["ui", "bug"], mentionUserId: "U00000ME" } });
  // A draft that is a link to a file of someone else cannot be made private: it is removed and refused.
  const other = join(home, "other.json");
  writeFileSync(other, "{}");
  keys(["draft", "jira"], { home });
  const link = join(folder(home), "jira.draft.json");
  spawnSync("rm", ["-f", link]);
  symlinkSync("/dev/null", link);
  const r = keys(["keep", "jira"], { home });
  assert.deepEqual([r.ok, r.problem], [false, "private"]);
  assert.ok(!existsSync(link));
});

test("drop of one service deletes only that draft, and touches no saved key", () => {
  const home = root();
  put(home, "jira.json", { url: "https://team.atlassian.net", username: "mia", token: TOKEN });
  put(home, "slack.json", { token: SLACK_TOKEN, watch: { keywords: [] } });
  keys(["draft", "jira"], { home });
  keys(["draft", "slack"], { home });
  assert.equal(keys(["drop", "jira"], { home }).ok, true);
  assert.ok(!existsSync(join(folder(home), "jira.draft.json")));
  assert.ok(existsSync(join(folder(home), "slack.draft.json")), "the other service's draft stays");
  assert.ok(existsSync(join(folder(home), "jira.json")) && existsSync(join(folder(home), "slack.json")), "saved keys stay");
  assert.equal(keys(["drop", "slack"], { home }).ok, true);
  assert.ok(!existsSync(join(folder(home), "slack.draft.json")));
  assert.ok(existsSync(join(folder(home), "jira.json")) && existsSync(join(folder(home), "slack.json")));
  assert.notEqual(keys(["drop", "other"], { home }).ok, true);
});

test("drop deletes both drafts and leaves the saved files", () => {
  const home = root();
  put(home, "jira.json", { url: "https://team.atlassian.net", username: "mia", token: TOKEN });
  keys(["draft", "jira"], { home });
  keys(["draft", "slack"], { home });
  put(home, "jira.draft.json", { url: "x" });
  assert.equal(keys(["drop"], { home }).ok, true);
  assert.deepEqual(readdirSync(folder(home)).sort(), ["jira.json"]);
});

test("remove deletes one service's file and draft", () => {
  const home = root();
  put(home, "jira.json", { url: "https://team.atlassian.net", username: "mia", token: TOKEN });
  put(home, "slack.json", { token: SLACK_TOKEN, watch: { keywords: [] } });
  keys(["draft", "jira"], { home });
  assert.equal(keys(["remove", "slack"], { home }).ok, true);
  assert.deepEqual(readdirSync(folder(home)).sort(), ["jira.draft.json", "jira.json"]);
  assert.equal(keys(["remove", "jira"], { home }).ok, true);
  assert.deepEqual(readdirSync(folder(home)), []);
  assert.equal(keys(["remove", "jira"], { home }).ok, true); // already gone: nothing to do
});

test("an unknown command or service is an error, and writes nothing", () => {
  const home = root();
  for (const args of [["nope"], ["draft"], ["draft", "other"], ["keep", "other"], ["remove", "other"], []]) {
    const r = keys(args, { home });
    assert.deepEqual([r.ok, r.problem], [false, "said"], JSON.stringify(args));
  }
  assert.ok(!existsSync(folder(home)));
});

test("a complete draft replaces a broken saved file", () => {
  const home = root();
  put(home, "jira.json", "{ nope", 0o600);
  keys(["draft", "jira"], { home });
  put(home, "jira.draft.json", { url: "https://team.atlassian.net", username: "mia@site.example", token: TOKEN });
  assert.equal(keys(["keep", "jira"], { home }).ok, true);
  assert.deepEqual(json(home, "jira.json"), { url: "https://team.atlassian.net", username: "mia@site.example", token: TOKEN });
  put(home, "slack.json", "[1, 2]", 0o600);
  keys(["draft", "slack"], { home });
  put(home, "slack.draft.json", { token: SLACK_TOKEN, watch: { keywords: ["ui"] } });
  assert.equal(keys(["keep", "slack"], { home }).ok, true);
  assert.deepEqual(json(home, "slack.json"), { token: SLACK_TOKEN, watch: { keywords: ["ui"] } });
});

test("an incomplete draft over a broken saved file still asks for the key, and changes nothing", () => {
  const home = root();
  put(home, "jira.json", "{ nope", 0o600);
  keys(["draft", "jira"], { home });
  put(home, "jira.draft.json", { url: "https://team.atlassian.net", username: "mia@site.example" });
  const r = keys(["keep", "jira"], { home });
  assert.deepEqual([r.ok, r.problem], [false, "own-settings"]);
  assert.equal(readFileSync(join(folder(home), "jira.json"), "utf8"), "{ nope");
  assert.ok(existsSync(join(folder(home), "jira.draft.json")));
  put(home, "slack.json", "{ nope", 0o600);
  keys(["draft", "slack"], { home });
  put(home, "slack.draft.json", { watch: { keywords: ["ui"] } });
  const s = keys(["keep", "slack"], { home });
  assert.deepEqual([s.ok, s.problem], [false, "own-settings"]);
  assert.equal(readFileSync(join(folder(home), "slack.json"), "utf8"), "{ nope");
});

test("a saved file that cannot be read at all is not replaced by a draft", () => {
  const home = root();
  mkdirSync(folder(home), { recursive: true });
  mkdirSync(join(folder(home), "jira.json")); // a folder in its place: reading it fails with an OSError
  keys(["draft", "jira"], { home });
  put(home, "jira.draft.json", { url: "https://team.atlassian.net", username: "mia", token: TOKEN });
  const r = keys(["keep", "jira"], { home });
  assert.deepEqual([r.ok, r.problem], [false, "unreadable"]);
  assert.ok(statSync(join(folder(home), "jira.json")).isDirectory());
  assert.ok(existsSync(join(folder(home), "jira.draft.json")));
});

test("sweep removes only drafts older than the given age, never a fresh draft and never a saved key", () => {
  const home = root();
  const old = new Date(Date.now() - 10 * 60 * 1000);
  keys(["draft", "jira"], { home }); put(home, "jira.draft.json", { token: "old" });
  keys(["draft", "slack"], { home }); // fresh: just written
  put(home, "jira.json", { token: TOKEN });
  put(home, "slack.json", { token: SLACK_TOKEN });
  utimesSync(join(folder(home), "jira.draft.json"), old, old);
  utimesSync(join(folder(home), "jira.json"), old, old);
  utimesSync(join(folder(home), "slack.json"), old, old);
  const r = keys(["sweep", "300"], { home });
  assert.equal(r.ok, true);
  assert.ok(!existsSync(join(folder(home), "jira.draft.json")), "the old draft is removed");
  assert.ok(existsSync(join(folder(home), "slack.draft.json")), "the fresh draft stays (a Setup may be open in another copy)");
  assert.deepEqual(json(home, "jira.json"), { token: TOKEN }, "a saved key is never touched");
  assert.deepEqual(json(home, "slack.json"), { token: SLACK_TOKEN }, "a saved key is never touched");
  // Default age is 300 s; a bad age is refused quietly.
  assert.equal(keys(["sweep"], { home }).ok, true);
  assert.equal(keys(["sweep", "nope"], { home }).problem, "said");
});
