// Summaries of tickets and threads: one Markdown file each in Inbox/Summaries. No imports, so Node can test it.

const WAIT = 600_000; // ms after which a summary that did not come may be asked for again
const LONGEST = 200; // characters of a decision

/** The file for an item, or null for one that has no summary. */
export function summaryName(item) {
  const ticket = /^[A-Z][A-Z0-9_]{0,30}-\d{1,9}$/.exec(item.ticket?.key ?? ""), thread = /^([CDG][A-Z0-9]{5,20})\/(\d{9,11})\.(\d{6})$/.exec(item.slack?.key ?? "");
  return ticket ? `${ticket[0]}.md` : thread ? `slack-${thread[1]}-${thread[2]}-${thread[3]}.md` : null;
}

/** When the newest thing about an item was said. `entries`: its history, if it is loaded. */
export const newest = (item, entries = []) => Math.max(item.ticket?.updated ?? 0, item.slack?.at ?? 0, ...entries.map((e) => e.at ?? 0));

function readDecisions(header) {
  const m = /^decisions:[ \t]*(.*)((?:\r?\n[ \t]*-[ \t]+.*)*)/m.exec(header);
  if (!m) return [];
  let list = m[2].split(/\r?\n/).map((l) => l.replace(/^[ \t]*-[ \t]+/, "").trim());
  if (m[1].trim()) try { list = JSON.parse(m[1]); } catch { return []; }
  const plain = (d) => typeof d === "string" && d.trim() !== "" && d.length <= LONGEST && !/[\r\n]/.test(d);
  return Array.isArray(list) ? list.filter(plain).slice(0, 3) : [];
}

/** `{ for, upTo, decisions, body }`, or null when it is no summary. */
export function readSummary(text) {
  const m = /^\uFEFF?---\r?\n([\s\S]*?\r?\n)---[ \t]*(?:\r?\n|$)([\s\S]*)$/.exec(text ?? "");
  const about = m && /^for:[ \t]*"?([^"\r\n]+?)"?[ \t]*$/m.exec(m[1]), body = m?.[2].trim();
  if (!about || !body) return null;
  const upTo = /^upTo:[ \t]*(\d{1,16})[ \t]*$/m.exec(m[1]);
  return { for: about[1], upTo: upTo ? Number(upTo[1]) : null, decisions: readDecisions(m[1]), body };
}

/** none | asked | late | ready | old | broken. `asked`: when it was asked for here, or null. `text`: what the file holds. */
export function summaryState(item, summary, asked, now, entries, text) {
  const mine = summary && summary.for === (item.ticket?.key ?? item.slack?.key) ? summary : null;
  if (mine && (mine.upTo === null || mine.upTo >= newest(item, entries))) return "ready";
  if (asked !== null && now - asked <= WAIT) return "asked";
  if (!summary && text?.trim()) return "broken";
  if (asked !== null) return "late";
  return mine ? "old" : "none";
}
