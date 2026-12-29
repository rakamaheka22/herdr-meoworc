// Where all work stands, and what the worker panel says. No imports, so Node can test it.

const COLUMN = { working: "working", blocked: "needs" }; // every other status is a rest
const CARD = { plan: "queued", question: "needs", done: "done" };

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

/** The end of a terminal, without empty lines and those that only draw. */
export const lastLines = (text, n) =>
  text.split("\n").map((l) => l.trimEnd()).filter((l) => /[^\s\u2500-\u259f]/.test(l)).slice(-n);

/** What became of a message, from tell.sh's exit code. */
export function sent(code) {
  if (code === 0) return { ok: true, text: "Sent." };
  if (code === 1) return { ok: false, text: "Not sent: it ended, or it waits for you in its terminal." };
  if (code === 2) return { ok: false, text: "Not sent: write something first." };
  return { ok: false, text: "It may have arrived. Look at its terminal before you send it again." };
}
