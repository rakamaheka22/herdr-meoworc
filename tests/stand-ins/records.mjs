// Writes made-up records as Claude Code, Codex and OpenCode keep them, in a home folder of its own.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";

export const SECRET = "SECRET-TEXT";
const iso = (t) => new Date(t).toISOString();
const lines = (list) => list.map((l) => (typeof l === "string" ? l : JSON.stringify(l))).join("\n") + "\n";

export function person() {
  const home = mkdtempSync(join(tmpdir(), "bento usage "));
  const put = (path, text) => { mkdirSync(dirname(join(home, path)), { recursive: true }); writeFileSync(join(home, path), text); return join(home, path); };
  return {
    home, put,
    claude: (session, list, helper) => put(`.claude/projects/-x/${session}${helper ? `/subagents/agent-${helper}` : ""}.jsonl`, lines(list)),
    codex: (session, list, folder = "sessions/2026/12/01") => put(`.codex/${folder}/rollout-2026-12-01T00-00-00-${session}.jsonl`, lines(list)),
    /** `spec`: {sessions, messages, parts, old: {sessions, messages, parts}}; `closed` leaves no -wal behind. */
    opencode(spec) {
      const path = put(".local/share/opencode/.keep", "") && join(home, ".local/share/opencode/opencode.db");
      const r = spawnSync("python3", ["-c", MAKE, path], { input: JSON.stringify(spec), encoding: "utf8" });
      if (r.status) throw new Error(r.stderr);
      return path;
    },
  };
}

const MAKE = `
import json,sqlite3,sys,os
s=json.load(sys.stdin); p=sys.argv[1]; c=sqlite3.connect(p); c.execute("pragma journal_mode=wal")
def table(name,cols,rows):
    c.execute("create table if not exists %s (%s)"%(name,",".join(cols)))
    for r in rows:
        c.execute("insert or replace into %s (%s) values (%s)"%(name,",".join(r),",".join("?"*len(r))),[json.dumps(v) if isinstance(v,(dict,list)) else v for v in r.values()])
S=["id text primary key","parent_id","directory","title","cost real","time_created int","time_updated int"]
M=["id text primary key","session_id","time_created int","time_updated int","data"]
if not s.get("onlyOld"):
    table("session_v2",S+["fork_session_id"],s.get("sessions",[]))
    table("session_message",M+["type","seq int"],s.get("messages",[]))
    table("session_part",["message_id","session_id","ordinal int","type","time_created int","time_updated int","data"],s.get("parts",[]))
o=s.get("old",{})
table("session",S,o.get("sessions",[])); table("message",M,o.get("messages",[])); table("part",["id text primary key"]+["message_id","session_id","time_created int","time_updated int","data"],o.get("parts",[]))
table("credential",["id","value"],[{"id":"c","value":"SECRET-TEXT"}])
c.commit(); c.close()
for x in ("-wal","-shm"):
    if os.path.exists(p+x): os.remove(p+x)
`;

/** One line of a Claude reply. `u`: [input, output, cached, 5-minute writes, 1-hour writes]. */
export const reply = (id, at, u = [10, 20, 300, 0, 40], more = {}) => ({
  type: "assistant", timestamp: iso(at), cwd: more.cwd ?? "/none/shop", sessionId: "x", ...(more.line ?? {}),
  message: { id, model: more.model ?? "claude-opus-5-6", content: more.content ?? [{ type: "text", text: SECRET }],
    usage: { input_tokens: u[0], output_tokens: u[1], cache_read_input_tokens: u[2], cache_creation_input_tokens: u[3] + u[4],
      cache_creation: { ephemeral_5m_input_tokens: u[3], ephemeral_1h_input_tokens: u[4] }, speed: more.speed ?? "standard" } },
});
export const claudeTitle = (title) => ({ type: "ai-title", aiTitle: title, sessionId: "x" });

const usage = ([input, cached, output]) => ({ input_tokens: input, cached_input_tokens: cached, cache_write_input_tokens: 0, output_tokens: output, reasoning_output_tokens: 1, total_tokens: input + output });
export const codexMeta = (id, at, more = {}) => ({ timestamp: iso(at), type: "session_meta", payload: { id, cwd: "/none/web", source: "vscode", base_instructions: SECRET, ...more } });
export const codexTurn = (at, model = "gpt-6.2-sol", cwd = "/none/web") => ({ timestamp: iso(at), type: "turn_context", payload: { model, cwd } });
/** `u`: [input with cached, cached, output] of one request; `total`: the running total after it. */
export const codexCount = (at, u, total, limits = null) => ({ timestamp: iso(at), type: "event_msg", payload: { type: "token_count", info: u && { total_token_usage: usage(total), last_token_usage: usage(u) }, rate_limits: limits } });
export const codexRecord = (at, thread, id, u, model = "gpt-6.2-sol") => ({ timestamp: iso(at), type: "token_usage_record", payload: { thread_id: thread, response_id: id, model, usage: usage(u) } });
export const codexTier = (at, tier) => ({ timestamp: iso(at), type: "event_msg", payload: { type: "thread_settings_applied", thread_settings: { model: "x", service_tier: tier } } });
export const codexSkill = (at, name) => ({ timestamp: iso(at), type: "response_item", payload: { type: "message", role: "user", content: [{ type: "input_text", text: `<skill>\n<name>${name}</name>\n${SECRET}</skill>` }] } });

/** `t`: [input, output, reasoning, cache read, cache write]. */
export const ocReply = (id, session, at, t, cost, more = {}) => ({ id, session_id: session, type: "assistant", seq: 1, time_created: at, time_updated: at,
  data: { model: { id: "kimi-k3", providerID: "alibaba" }, content: [SECRET], cost, tokens: { input: t[0], output: t[1], reasoning: t[2], cache: { read: t[3], write: t[4] } } }, ...more });
