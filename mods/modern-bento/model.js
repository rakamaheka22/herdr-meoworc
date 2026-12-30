// Counts, recorded history, ordering and geometry. Imports nothing from Herdr, so Node can test it.

import { LEAD } from "./names.js";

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

/** What an agent says it is doing: its terminal's title, without the spinner in front.
 *  Null when the title only repeats a name, a folder or a shell prompt. */
export function taskText(title, names) {
  const text = (title ?? "").replace(/^[^\p{L}\p{N}/~"'([#@]+/u, "").trim();
  if (!text || /^[~/]/.test(text) || /^\S+@\S+:/.test(text)) return null;
  return names.some((n) => n?.toLowerCase() === text.toLowerCase()) ? null : text;
}

/** Time since `ms`, as short as it gets. */
export function ago(ms, now) {
  if (ms == null) return "";
  const min = Math.floor((now - ms) / 60e3);
  return min < 1 ? "now" : min < 60 ? `${min}m` : min < 48 * 60 ? `${Math.floor(min / 60)}h` : `${Math.floor(min / 1440)}d`;
}

const look = (program) => ({ icon: program?.icon ?? null, tint: program?.tint ?? true });

/** Every agent that has a pane, with what the lists show about it. `lead`: the coordinator's address. */
export function workers(agents, panes, spaces, lead = null) {
  const tabs = new Map(spaces.flatMap((s) => s.tabs.map((t) => [t.id, { ...t, machine: s.machine, place: s.name }])));
  return agents.map((a) => {
    const tab = tabs.get(a.tab);
    const name = a.address === lead ? LEAD : a.pane_name || (tab?.named ? tab.name : null) || a.program.name;
    return {
      address: a.address, tab: a.tab, status: a.status, since: a.since, name, place: a.address === lead ? "" : tab?.place ?? "",
      task: taskText(a.title, [a.address, name, a.program.name]),
      cwd: panes.find((p) => p.pane === a.pane)?.cwd ?? null, machine: tab?.machine ?? null, ...look(a.program),
    };
  });
}

/** Live terminals without a pane: what an agent started, under that agent's tab, and
 *  agents sent to the background (`tab` null). Plain terminals there are left out. */
export function helpers(terminals, panes) {
  const byAddress = new Map(terminals.map((k) => [k.address, k]));
  const tabs = new Map(panes.map((p) => [p.terminal, p.tab]));
  const out = [];
  for (const k of terminals) {
    if (k.state !== "live" || tabs.has(k.address)) continue;
    let depth = 0, up = k;
    const seen = new Set();
    while (up?.parent && !tabs.has(up.address) && !seen.has(up.address)) {
      seen.add(up.address);
      up = byAddress.get(up.parent) ?? { address: up.parent };
      depth++;
    }
    const tab = tabs.get(up.address) ?? null;
    const status = { error: "blocked", done: "idle" }[k.status] ?? k.status ?? null;
    if (!tab && !status) continue;
    const name = k.name || k.template || k.program?.name || k.address;
    const slash = k.address.lastIndexOf("/"); // "machine/t1" on another machine
    out.push({
      address: k.address, tab, depth: tab ? depth : 0, status, since: k.status_ms ?? k.created_ms ?? null, name, place: "",
      task: taskText(k.title, [k.address, name, k.program?.name]),
      cwd: k.cwd ?? null, machine: slash > 0 ? k.address.slice(0, slash) : null, ...look(k.program),
    });
  }
  return out;
}

/** The sidebar: machines (only if several), their spaces, every tab, and under a tab
 *  its other agents and its helpers. `crew` is workers(), `extra` is helpers(). */
export function workerRows(spaces, panes, machines, extra = [], crew = []) {
  const rows = [];
  let machine;
  for (const s of spaces) {
    if (machines.length > 1 && s.machine !== machine) {
      machine = s.machine;
      rows.push({ kind: "machine", name: machine ?? "This computer" });
    }
    rows.push({ kind: "space", id: s.id, name: s.name });
    for (const t of s.tabs) {
      const mine = crew.filter((w) => w.tab === t.id);
      const lead = mine.find((w) => w.status === t.status) ?? mine[0];
      const own = panes.filter((p) => p.tab === t.id);
      const pane = own.find((p) => t.status && p.status === t.status) ?? own[0];
      rows.push({
        address: null, task: null, since: null, cwd: null, machine: s.machine, ...look(pane?.program), ...lead,
        kind: "tab", id: t.id, space: s.id, place: lead?.place ?? s.name, status: t.status, active: s.active === true && t.active,
        name: lead?.name ?? (t.named ? t.name : paneName(pane) ?? t.name),
      });
      for (const w of mine) if (w !== lead) rows.push({ ...w, kind: "agent", depth: 1 });
      for (const h of extra) if (h.tab === t.id) rows.push({ ...h, kind: "helper", place: s.name });
    }
  }
  const loose = extra.filter((h) => !h.tab);
  if (loose.length) rows.push({ kind: "machine", name: "In the background" }, ...loose.map((h) => ({ ...h, kind: "helper" })));
  return rows;
}

const URGENCY = ["blocked", "done", "working", "idle"];

/** The rows that are workers, most urgent first; plain terminals last. */
export function byUrgency(rows) {
  const rank = (r) => (URGENCY.includes(r.status) ? URGENCY.indexOf(r.status) : URGENCY.length);
  return rows.filter((r) => ["tab", "agent", "helper"].includes(r.kind)).sort((a, b) => rank(a) - rank(b));
}

export function agentOrder(rows, agents) {
  return rows.filter((r) => r.kind === "tab")
    .flatMap((r) => agents.filter((a) => a.tab === r.id).map((a) => a.address));
}

/** Decides when a tab change should open the Work page.
 *  On the Board and the Inbox, Herdr itself moves to the agent shown there: on arrival, when the first
 *  agent starts, and when the shown one ends. `settle` is the tab it may move to, once,
 *  without that counting as the person's choice.
 *  `tabs` are all open tabs, `agentTabs` those with an agent. */
export function pageStep(state, { page, tab, agentTab, agentTabs, tabs }) {
  const next = (settle) => ({ page, tab, agentTabs, settle: settle === tab ? null : settle });
  if (!ownPage(page)) return { state: next(null), open: null };
  if (state?.page !== page) return { state: next(agentTab), open: null };

  const was = state.tab;
  const ended = was && (!tabs.includes(was) || (state.agentTabs.includes(was) && !agentTabs.includes(was)));
  const first = state.agentTabs.length === 0 && agentTabs.length > 0;
  if (tab === was) return { state: next(ended || first ? agentTab : state.settle), open: null };

  const moved = !tab || ended || tab === state.settle || (first && tab === agentTab);
  return { state: next(null), open: moved ? null : tab };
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

const NUDGE_AFTER = 15_000, NUDGE_AGAIN = 300_000; // ms

/** Whether to tell the coordinator to read its messages. Whoever left one tried first, so this
 *  waits a little; it is for a coordinator that was waiting for the person at that moment. */
export function mailStep(state, { now, files, status }) {
  if (!files.length) return { state: null, nudge: false };
  const key = files.join("\n");
  const s = state?.key === key ? state : { key, since: now, told: null };
  const nudge = (status === "idle" || status === "done") && now - s.since >= NUDGE_AFTER && (s.told === null || now - s.told >= NUDGE_AGAIN);
  return { state: nudge ? { ...s, told: now } : s, nudge };
}

/** The space for a new tab: folders in plans are on this computer, spaces may not be. */
export const localSpace = (spaces) => {
  const here = spaces.filter((s) => s.machine === null);
  return (here.find((s) => s.active) ?? here[0])?.id ?? null;
};

/** `h` is what is saved about the coordinator, `program` what its terminal runs, or null without one.
 *  `--continue` ends at once without an earlier conversation, so that start must have been seen alive. */
export const coordinatorPlan = (h, program) => ({ show: Boolean(program && !program.shell), again: Boolean(h.talked && h.seen) });

/** The rows below the menu: the coordinator has its own place above, and its space may hold nothing else. */
export function withoutLead(rows, address) {
  const at = address ? rows.findIndex((r) => r.address === address) : -1;
  if (at < 0) return rows;
  const alone = rows[at - 1]?.kind === "space" && [undefined, "space", "machine"].includes(rows[at + 1]?.kind);
  return rows.filter((_r, i) => i !== at && !(alone && i === at - 1));
}

/** Pages this mod draws, without a terminal at full size. */
export const ownPage = (page) => ["board", "inbox", "pr", "issue", "kanban", "stats"].includes(page);

/** Whether the person types in a text box. A box that is no longer drawn goes without a blur event. */
export class Typing {
  constructor() { this.focused = this.there = false; }
  begin() { this.there = false; } // at the start of each render
  drawn() { this.there = true; }
  take() { this.focused = this.there = true; }
  leave() { this.focused = false; }
  on() {
    if (!this.there) this.focused = false;
    return this.focused;
  }
}

/** Whether something that takes the keyboard is open, from `herdr-app status`. */
export const covered = ({ overlays, floats }) => overlays.some((o) => o !== "toast") || Object.keys(floats ?? {}).length > 0;
