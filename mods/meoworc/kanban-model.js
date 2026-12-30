// Where all work stands, and what the worker panel says. No imports, so Node can test it.

const COLUMN = { working: "working", blocked: "needs" }; // every other status is a rest
const CARD = { plan: "queued", question: "needs", comment: "needs", reply: "needs", done: "done" };

/** Agents and open cards in four columns. Each agent is in exactly one. */
export function columns(cards, agents) {
  const out = { queued: [], working: [], needs: [], done: [] };
  for (const c of cards) {
    if (!c.broken && (c.answer !== null || c.started !== null)) continue;
    out[c.broken ? "needs" : CARD[c.kind]].push({ key: `card:${c.name}`, card: c });
  }
  for (const a of agents) out[COLUMN[a.status] ?? "done"].push({ key: `agent:${a.address}`, agent: a });

  const time = (e, unknown) => (e.agent ? e.agent.since : e.card.created) ?? unknown;
  const first = (a, b) => time(a, Infinity) - time(b, Infinity) || 0;
  out.queued.sort(first);
  out.needs.sort(first);
  out.working.sort((a, b) => time(b, 0) - time(a, 0));
  const rests = (e) => (e.agent && e.agent.status !== "done" ? 1 : 0);
  out.done.sort((a, b) => rests(a) - rests(b) || time(b, 0) - time(a, 0));
  return out;
}

/** From `git status --porcelain=v2 --branch`. `ahead` and `behind` are null without an upstream. */
export function gitFacts(text) {
  const head = /^# branch\.head (.+)$/m.exec(text)?.[1];
  if (!head) return null;
  const ab = /^# branch\.ab \+(\d+) -(\d+)$/m.exec(text);
  return {
    branch: head === "(detached)" ? (/^# branch\.oid (\w+)/m.exec(text)?.[1] ?? "").slice(0, 7) : head,
    ahead: ab ? Number(ab[1]) : null, behind: ab ? Number(ab[2]) : null,
    changed: text.split("\n").filter((l) => /^[12u?] /.test(l)).length,
  };
}

/** From `git rev-parse --path-format=absolute --show-toplevel --git-dir --git-common-dir` and the address of its remote:
 *  the repository's name, and the folder when it is a worktree. */
export function placeOf(text, remote) {
  const [top, git, common] = text.split("\n");
  if (!top || !common) return null;
  const named = /([^/:@\s]+\/[^/:\s]+?)(?:\.git)?\/?$/.exec(remote.trim())?.[1];
  const main = /^(.*)\/\.git$/.exec(common)?.[1] ?? top;
  return { repo: named ?? main.slice(main.lastIndexOf("/") + 1), worktree: git === common ? null : top };
}

/** What became of a message, from tell.sh's exit code. */
export function sent(code) {
  if (code === 0) return { ok: true, text: "Sent." };
  if (code === 1) return { ok: false, text: "Not sent: it ended, or it waits for you in its terminal." };
  if (code === 2) return { ok: false, text: "Not sent: write something first." };
  return { ok: false, text: "It may have arrived. Look at its terminal before you send it again." };
}

/** The agent itself, as another may take its place in the same terminal. */
export const who = (row) => `${row.address} ${row.icon ?? ""}`;
/** `to: "lead"` marks words about a worker, for the coordinator. */
const letterFor = (row) => `${who(row)}${row.to === "lead" ? " lead" : ""}`;

/** What the person writes to each worker, and what became of it. Nothing typed goes away unseen. */
export class Letters {
  constructor() { this.all = new Map(); }

  of(row) {
    const key = letterFor(row);
    if (!this.all.has(key)) this.all.set(key, { name: row.name, text: "", sending: null, result: null });
    return this.all.get(key);
  }

  /** Whether `text` may be sent now: one at a time to each worker. */
  begin(row, text) {
    const l = this.of(row);
    if (l.sending !== null) return false;
    l.sending = text;
    l.result = { ok: true, text: "Sending…" };
    return true;
  }

  /** Gives a sentence for the person if the agent is gone and the text did not arrive. */
  end(row, result) {
    const l = this.of(row), text = l.sending;
    l.sending = null;
    l.result = result;
    if (result.ok && l.text === text) l.text = "";
    if (!l.ended) return null;
    this.all.delete(letterFor(row));
    return result.ok ? null : `${l.name}: ${result.text} Your message: ${text}`;
  }

  /** Sentences with the unsent text of agents that are not among `rows` any more. */
  gone(rows) {
    const live = new Set(rows.filter((r) => r.status).map(who)), out = [];
    for (const [key, l] of this.all) {
      if (live.has(key.replace(/ lead$/, ""))) continue;
      if (l.text.trim() && l.text !== l.sending) out.push(`${l.name} ended. Your message was not sent: ${l.text.trim()}`);
      l.text = "";
      l.ended = true; // a text on its way is judged when it is known
      if (l.sending === null) this.all.delete(key);
    }
    return out;
  }
}
