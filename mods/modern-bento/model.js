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

const BUBBLE_ORDER = ["working", "idle", "needs"]; // left, right, below; later ones draw on top
const TOUCH = 0.94; // of the two radii: neighbours overlap a little
const SMALLEST = 0.4, LARGEST_PX = 96;

/** Touching circles whose area follows the counts, as large as the box allows. */
export function bubbles(count, width, height) {
  const kinds = BUBBLE_ORDER.filter((k) => count[k] > 0);
  if (!kinds.length || width <= 0 || height <= 0) return [];
  const max = Math.max(...kinds.map((k) => count[k]));
  const out = kinds.map((kind) => ({ kind, value: count[kind], x: 0, y: 0, r: Math.max(SMALLEST, Math.sqrt(count[kind] / max)) }));

  // Two side by side; the third where it touches both.
  const [a, b, c] = out;
  if (b) b.x = (a.r + b.r) * TOUCH;
  if (c) {
    const toA = (a.r + c.r) * TOUCH, toB = (b.r + c.r) * TOUCH;
    c.x = (toA ** 2 - toB ** 2 + b.x ** 2) / (2 * b.x);
    c.y = Math.sqrt(toA ** 2 - c.x ** 2);
  }

  const left = Math.min(...out.map((o) => o.x - o.r)), right = Math.max(...out.map((o) => o.x + o.r));
  const top = Math.min(...out.map((o) => o.y - o.r)), bottom = Math.max(...out.map((o) => o.y + o.r));
  const scale = Math.min(width / (right - left), height / (bottom - top), LARGEST_PX);
  return out.map((o) => ({
    ...o, r: o.r * scale,
    x: width / 2 + (o.x - (left + right) / 2) * scale,
    y: height / 2 + (o.y - (top + bottom) / 2) * scale,
  }));
}

const MAC_KEYS = { ctrl: "⌃", alt: "⌥", shift: "⇧", cmd: "⌘", super: "⌘", secondary: "⌘" };
const PC_KEYS = { ctrl: "Ctrl", alt: "Alt", shift: "Shift", cmd: "Super", super: "Super", secondary: "Ctrl" };

/** The first of a binding's keys ("shift-cmd-p") as people read it ("⇧⌘P"). */
export function shortcut(keys, mac) {
  const first = (keys ?? "").split(/\s+/)[0];
  if (!first) return "";
  const names = mac ? MAC_KEYS : PC_KEYS;
  const order = Object.keys(names); // the order platforms write modifiers in
  const rank = (k) => (k in names ? order.indexOf(k) : order.length);
  return first.split("-").sort((a, b) => rank(a) - rank(b)).map((k) => names[k] ?? (k.length === 1 ? k.toUpperCase() : k)).join(mac ? "" : "+");
}

export function shortFolder(cwd, home) {
  if (!cwd) return "";
  if (cwd === home) return "~";
  return cwd.startsWith(home + "/") ? "~" + cwd.slice(home.length) : cwd;
}

/** "dark" or "light": which text colour contrasts more with #rrggbb. */
export function inkOn(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const light = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return (light + 0.05) / 0.05 >= 1.05 / (light + 0.05) ? "dark" : "light";
}
