// How far workers say they are. No imports, so Node can test it.

const OLD = 7 * 86400; // seconds: a terminal's address may come again some day

/** "3/7 · 43%". One step in all says nothing more than the percentage. */
export const progressWords = (p) => (p.total > 1 ? `${p.done}/${p.total} · ${p.percent}%` : `${p.percent}%`);

/** From the text of .progress: address -> { done, total, percent }. The newest line of an address counts. */
export function readProgress(text, now) {
  const out = new Map();
  for (const line of (text ?? "").split("\n")) {
    const m = /^(\d{9,11}) ([A-Za-z0-9]+) (\d{1,3}) (\d{1,3})$/.exec(line);
    if (!m) continue;
    const [at, done, total] = [m[1], m[3], m[4]].map(Number);
    if (!total || done > total || now / 1000 - at > OLD) continue;
    out.set(m[2], { done, total, percent: done === total ? 100 : Math.min(99, Math.round((done / total) * 100)) });
  }
  return out;
}
