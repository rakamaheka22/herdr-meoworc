import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { homeEnv, pythonSpawn } from "./helpers.mjs";
import { person } from "./stand-ins/records.mjs";
import { conversation, talkProblem } from "../mods/meoworc/talk-model.js";
import { NEEDS_PYTHON } from "../mods/meoworc/platform-model.js";

const helper = fileURLToPath(new URL("../mods/meoworc/talk.py", import.meta.url));
const A = "aaaaaaaa-0000-4000-8000-000000000001", T0 = Date.parse("2026-12-01T10:00:00Z");
const iso = (n) => new Date(T0 + n * 1000).toISOString();

async function talk(p, ...args) {
  const child = pythonSpawn([helper, ...args], { env: homeEnv(p.home) });
  let out = "", err = "";
  child.stdout.on("data", (d) => { out += d; }); child.stderr.on("data", (d) => { err += d; });
  await new Promise((done) => child.on("close", done));
  assert.equal(err, "");
  return JSON.parse(out);
}
const said = (a) => a.messages.map((m) => `${m.who}: ${m.text}`);
const user = (n, content, more = {}) => ({ type: "user", timestamp: iso(n), message: { role: "user", content }, ...more });
const agent = (n, id, ...content) => ({ type: "assistant", timestamp: iso(n), message: { id, content } });
const text = (t) => ({ type: "text", text: t });

describe("talk", { concurrency: 4 }, () => {
  test("Claude Code: what both said, and nothing else", async () => {
    const p = person();
    p.claude(A, [
      user(1, "Add a login", { origin: { kind: "human" } }), agent(2, "m1", { type: "thinking", thinking: "SECRET" }), agent(3, "m1", text("I look first.")),
      agent(4, "m1", { type: "tool_use", name: "Bash", input: { command: "SECRET" } }), user(5, [{ type: "tool_result", content: "SECRET" }]),
      user(6, "SECRET", { isMeta: true }), user(7, "SECRET", { origin: { kind: "task-notification" } }), user(8, "SECRET", { isCompactSummary: true }), user(9, "SECRET", { isSidechain: true }),
      user(10, "<local-command-stdout>SECRET</local-command-stdout>"), user(11, "<system-reminder>SECRET</system-reminder>"), user(12, "[Request interrupted by user]"),
      user(13, "<command-message>review</command-message>\n<command-name>/review</command-name>\n<command-args>the login</command-args>"),
      user(14, [text("Use <b>bold</b><system-reminder>SECRET</system-reminder>"), { type: "image", source: { data: "SECRET" } }]), agent(15, "m2", text("Done.")), agent(16, "m2", text("Tests pass.")), "{broken",
    ]);
    p.claude(A, [user(20, "SECRET")], "helper");
    const a = await talk(p, "claude-code", A);
    assert.deepEqual(said(a), ["you: Add a login", "agent: I look first.", "you: /review the login", "you: Use <b>bold</b>", "agent: Done.\n\nTests pass."]);
    assert.deepEqual([a.messages[0].at, a.messages[4].at], [T0 + 1000, T0 + 16000]);
    assert.ok(!JSON.stringify(a).includes("SECRET"));
  });
  test("Codex: without its instructions, tools and thinking", async () => {
    const p = person(), item = (n, role, t, more = {}) => ({ timestamp: iso(n), type: "response_item", payload: { type: "message", role, content: [{ type: role === "user" ? "input_text" : "output_text", text: t }], ...more } });
    p.codex(A, [item(1, "user", "# AGENTS.md instructions SECRET"), item(1, "user", "<environment_context>SECRET"), item(1, "user", "<skill>SECRET"), item(1, "developer", "SECRET"),
      item(2, "user", "Fix it"), { timestamp: iso(3), type: "event_msg", payload: { type: "user_message", message: "SECRET" } }, { timestamp: iso(3), type: "response_item", payload: { type: "reasoning", summary: "SECRET" } },
      item(4, "assistant", "I look.", { phase: "commentary" }), { timestamp: iso(5), type: "response_item", payload: { type: "function_call_output", output: "SECRET" } }, item(6, "assistant", "Fixed.", { phase: "final_answer" })]);
    const a = await talk(p, "codex", A);
    assert.deepEqual(said(a), ["you: Fix it", "agent: I look.", "agent: Fixed."]);
  });
  test("OpenCode: from its newer and its older tables", async () => {
    const p = person(), at = (n) => ({ time_created: T0 + n, time_updated: T0 + n }), part = (m, n, type, data) => ({ message_id: m, session_id: "s1", ordinal: n, type, ...at(n), data });
    p.opencode({ sessions: [{ id: "s1", directory: "/x", title: "t", ...at(1) }],
      messages: [{ id: "m1", session_id: "s1", type: "user", seq: 1, ...at(1), data: { text: "Hello" } }, { id: "m2", session_id: "s1", type: "assistant", seq: 2, ...at(2), data: {} }, { id: "m3", session_id: "s2", type: "user", seq: 3, ...at(3), data: { text: "SECRET" } }, { id: "m4", session_id: "s1", type: "compaction", seq: 4, ...at(4), data: { text: "SECRET" } }],
      parts: [part("m2", 1, "text", { text: "Hi." }), part("m2", 0, "reasoning", { text: "SECRET" }), part("m2", 2, "text", { text: "What next?" })],
      old: { sessions: [{ id: "o1", directory: "/x", title: "t", ...at(1) }], messages: [{ id: "n1", session_id: "o1", ...at(1), data: { role: "user" } }, { id: "n2", session_id: "o1", ...at(2), data: { role: "assistant" } }],
        parts: [{ id: "a", message_id: "n1", session_id: "o1", ...at(1), data: { type: "text", text: "Old" } }, { id: "b", message_id: "n1", session_id: "o1", ...at(1), data: { type: "text", text: "SECRET", synthetic: true } }, { id: "c", message_id: "n2", session_id: "o1", ...at(2), data: { type: "text", text: "Yes" } }] } });
    assert.deepEqual(said(await talk(p, "opencode", "s1")), ["you: Hello", "agent: Hi.\n\nWhat next?"]);
    assert.deepEqual(said(await talk(p, "opencode", "o1")), ["you: Old", "agent: Yes"]);
  });
  test("the newest 20, whole; a line being written waits; the same is not sent twice", async () => {
    const p = person(), path = p.claude(A, Array.from({ length: 30 }, (_x, i) => (i % 2 ? agent(i, `m${i}`, text(`n${i} ${"é".repeat(50_000)}`)) : user(i, `n${i}`))));
    const a = await talk(p, "claude-code", A);
    assert.equal(a.messages.length, 20);
    assert.equal(a.messages[0].text, "n10");
    assert.ok(a.messages[1].text.startsWith("n11 é") && a.messages[1].cut === true && a.messages[1].text.length <= 4100);
    assert.deepEqual(await talk(p, "claude-code", A, a.seen), { ok: true, same: true });
    const line = JSON.stringify(user(40, "Later"));
    appendFileSync(path, line.slice(0, 40));
    assert.equal((await talk(p, "claude-code", A, a.seen)).messages.at(-1).text, a.messages.at(-1).text);
    appendFileSync(path, `${line.slice(40)}\n`);
    assert.equal((await talk(p, "claude-code", A, a.seen)).messages.at(-1).text, "Later");
  });
  test("a very large file takes no time", async () => {
    const p = person(), path = p.claude(A, [user(1, "First")]), blob = `${JSON.stringify(user(2, [{ type: "tool_result", content: "x".repeat(1_000_000) }]))}\n`;
    for (let i = 0; i < 120; i++) appendFileSync(path, blob);
    appendFileSync(path, `${JSON.stringify(user(3, "Last"))}\n`);
    assert.ok(statSync(path).size > 120e6);
    const from = performance.now(), a = await talk(p, "claude-code", A);
    assert.deepEqual(said(a), ["you: Last"]); // it looks back 16 MB, not to the start
    assert.ok(performance.now() - from < 3000, `${performance.now() - from}`);
  });
  test("odd names and missing sessions", async () => {
    const p = person();
    mkdirSync(join(p.home, ".claude"), { recursive: true }); writeFileSync(join(p.home, ".claude/x.jsonl"), JSON.stringify(user(1, "SECRET")));
    for (const args of [["claude-code", "../../x"], ["claude-code", "*"], ["codex", "a/b"], ["amp", A], ["claude-code"], ["opencode", "x' or 1=1"]]) { const a = await talk(p, ...args); assert.deepEqual([a.ok, a.problem], [false, "said"], args.join()); }
    for (const agentName of ["claude-code", "codex", "opencode"]) { const a = await talk(p, agentName, A); assert.deepEqual([a.ok, a.problem], [false, "none"]); }
  });
});
test("what went wrong, for the person", () => {
  assert.equal(talkProblem({ ok: true }), null);
  assert.match(talkProblem({ ok: false, problem: "none" }), /no record/i);
  assert.match(talkProblem({ ok: false, problem: "odd", detail: "OSError" }), /could not be read \(OSError\)/);
  assert.match(talkProblem(new Error("python3 not found")), /python3/);
  assert.match(talkProblem(new Error(NEEDS_PYTHON)), /This needs Python 3, which is not installed/);
  assert.doesNotMatch(talkProblem(new Error(NEEDS_PYTHON)), /python3/);
});
test("a conversation shows only while its session is certain", () => {
  const said = { key: "codex:a", messages: [] };
  assert.deepEqual([conversation(said, "codex:a"), conversation(said, "codex:b"), conversation(said, null), conversation(null, null)], [said, null, null, null]);
});
