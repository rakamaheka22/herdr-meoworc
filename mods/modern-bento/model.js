// Counts, recorded history, ordering and geometry. No imports, so Node can test it.

const DAYS_KEPT = 14;
const BUCKETS = 12; // two hours each
const MAX_DOTS = 7;

/** A finished agent nobody looked at yet ("done") counts as idle. */
export function counts(agents) {
  const out = { total: agents.length, working: 0, needs: 0, idle: 0 };
  for (const { status } of agents) out[status === "working" ? "working" : status === "blocked" ? "needs" : "idle"]++;
  return out;
}

/** The blocked agent that has waited longest; unknown times come last. */
export function longestWaiting(agents) {
  const waiting = agents.filter((a) => a.status === "blocked");
  waiting.sort((a, b) => (a.since ?? Infinity) - (b.since ?? Infinity) || 0);
  return waiting[0]?.address ?? null;
}

export function snapshot(agents) {
  return Object.fromEntries(agents.map((a) => [a.address, a.status]));
}

function dayKey(ms) {
  const d = new Date(ms);
  const two = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

const isCount = (n) => Number.isInteger(n) && n >= 0;

function readDay(history, key) {
  const day = history?.[key];
  const ok = isCount(day?.finished) && Array.isArray(day.buckets) && day.buckets.length === BUCKETS && day.buckets.every(isCount);
  return ok ? day : { finished: 0, buckets: Array(BUCKETS).fill(0) };
}

/** Adds status changes between two snapshots. Returns the same object when there are none. */
export function record(history, before, after, now) {
  let changed = 0, finished = 0;
  for (const [address, status] of Object.entries(after)) {
    const was = before[address];
    // done -> idle only means the person looked at it.
    if (was === undefined || was === status || (was === "done" && status === "idle")) continue;
    changed++;
    if (was === "working" && (status === "done" || status === "idle")) finished++;
  }
  if (!changed) return history;

  const key = dayKey(now);
  const day = readDay(history, key);
  const buckets = [...day.buckets];
  buckets[Math.floor(new Date(now).getHours() / 2)] += changed;
  const kept = history && typeof history === "object" && !Array.isArray(history) ? history : {};
  const days = Object.entries({ ...kept, [key]: { finished: day.finished + finished, buckets } });
  return Object.fromEntries(days.sort(([a], [b]) => (a < b ? -1 : 1)).slice(-DAYS_KEPT));
}

export function today(history, now) {
  const { finished, buckets } = readDay(history, dayKey(now));
  return { finished, buckets: [...buckets] };
}

/** Column heights for the dot matrix: exact while they fit, then scaled to the busiest. */
export function dots(buckets) {
  const max = Math.max(...buckets);
  return buckets.map((n) => (max <= MAX_DOTS ? n : Math.ceil((n / max) * MAX_DOTS)));
}

/** What to call a pane: its given name, its program's title, else the program. */
export function paneName(pane) {
  if (!pane) return null;
  const title = pane.title === pane.terminal ? "" : pane.title;
  return pane.name || title || pane.program?.name || null;
}

/** The sidebar: machines (only if several), their spaces, and every tab. */
export function workerRows(spaces, panes, machines) {
  const rows = [];
  let machine;
  for (const s of spaces) {
    if (machines.length > 1 && s.machine !== machine) {
      machine = s.machine;
      rows.push({ kind: "machine", name: machine ?? "This computer" });
    }
    rows.push({ kind: "space", id: s.id, name: s.name });
    for (const t of s.tabs) {
      const own = panes.filter((p) => p.tab === t.id);
      const pane = own.find((p) => t.status && p.status === t.status) ?? own[0];
      rows.push({
        kind: "tab", id: t.id, space: s.id, status: t.status, active: s.active === true && t.active,
        name: t.named ? t.name : paneName(pane) ?? t.name,
        icon: pane?.program?.icon ?? null, tint: pane?.program?.tint ?? true,
      });
    }
  }
  return rows;
}

export function agentOrder(rows, agents) {
  return rows.filter((r) => r.kind === "tab")
    .flatMap((r) => agents.filter((a) => a.tab === r.id).map((a) => a.address));
}

/** Decides when a tab change should open the Work page.
 *  Arriving on the Board, Herdr itself moves to the agent shown there: `settle` is
 *  the tab it may move to, once, without that counting as the person's choice. */
export function pageStep(state, { page, tab, agentTab }) {
  if (page !== "board") return { state: { page, tab, settle: null }, open: null };
  if (state?.page !== "board") {
    return { state: { page, tab, settle: tab === agentTab ? null : agentTab }, open: null };
  }
  if (tab === state.tab) return { state, open: null };
  const open = tab && tab !== state.settle ? tab : null;
  return { state: { page, tab, settle: null }, open };
}

// Bubble centres in a 1 x 0.76 box, arranged as in the design: two on top, one below.
const SLOTS = { working: [0.28, 0.28], idle: [0.72, 0.28], needs: [0.5, 0.48] };
const BOX_HEIGHT = 0.76, SLOT_RADIUS = 0.27, MIN_RADIUS = 28;

/** Circles whose area follows the counts. Later items draw over earlier ones. */
export function bubbles(count, width, height) {
  const kinds = Object.keys(SLOTS).filter((k) => count[k] > 0);
  if (!kinds.length) return [];
  const scale = Math.min(width, height / BOX_HEIGHT);
  const left = (width - scale) / 2, top = (height - scale * BOX_HEIGHT) / 2;
  const full = SLOT_RADIUS * scale;
  const max = Math.max(...kinds.map((k) => count[k]));
  return kinds.map((kind) => {
    const [x, y] = kinds.length === 1 ? [0.5, BOX_HEIGHT / 2] : SLOTS[kind];
    const r = Math.max(full * Math.sqrt(count[kind] / max), Math.min(MIN_RADIUS, full / 2));
    return { kind, value: count[kind], x: left + x * scale, y: top + y * scale, r };
  });
}
