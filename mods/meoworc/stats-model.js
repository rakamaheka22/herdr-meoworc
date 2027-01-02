// What the Statistics page shows, worked out from the rows usage.py counted. Nothing from Herdr, so Node can test it.
import { LEAD } from "./names.js";

export const AGENTS = { opencode: "OpenCode", codex: "Codex", "claude-code": "Claude Code" };
const ORDER = Object.keys(AGENTS), ROWS = 5, M = 1e6;
export const agentName = (agent) => (Object.hasOwn(AGENTS, agent) ? AGENTS[agent] : agent);

const two = (n) => String(n).padStart(2, "0");
const dayKey = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
/** The last `n` days, today last. Counted at noon, so a clock change does not skip one. */
export function lastDays(now, n) {
  const d = new Date(now);
  return Array.from({ length: n }, (_x, i) => dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - (n - 1 - i), 12)));
}

const isPrice = (x) => typeof x === "number" && x >= 0 && x < 100_000;
const FIELDS = ["input", "write5", "write1h", "cached", "output"];

function readPrice(p) {
  if (p === null || typeof p !== "object" || Array.isArray(p) || !isPrice(p.input) || !isPrice(p.output)) return null;
  const all = Object.fromEntries(FIELDS.map((f) => [f, p[f] ?? p.input]));
  const long = p.long === undefined ? undefined : readPrice(p.long);
  if (!FIELDS.every((f) => isPrice(all[f])) || long === null || !(p.fast === undefined || isPrice(p.fast))) return null;
  return { ...all, long, fast: p.fast };
}

/** The shipped prices, and over them the person's own (JSON text, or null when there are none). */
export function readPrices(shipped, ownText) {
  const models = new Map(Object.entries(shipped.models).map(([id, p]) => [id, readPrice(p)]));
  if (ownText === null) return { models, problem: null };
  const wrong = (what) => ({ models, problem: `Your meoworc-prices.json ${what}, so its prices are not used.` });
  let own;
  try { own = JSON.parse(ownText); } catch { return wrong("is not valid JSON"); }
  if (own === null || typeof own !== "object" || Array.isArray(own)) return wrong("is not a list of models");
  // What an own entry does not name stays as shipped. An own price without `fast` counts for fast requests too.
  const read = Object.entries(own).map(([id, p]) => [id, readPrice(p) && readPrice({ fast: 1, ...(Object.hasOwn(shipped.models, id) ? shipped.models[id] : null), ...p })]);
  const bad = read.find(([, p]) => !p);
  if (bad) return wrong(`needs numbers for "input" and "output" of ${oneLine(bad[0], 60)}`);
  return { models: new Map([...models, ...read]), problem: null };
}

/** What a row cost. Null dollars: there is no price for it. */
export function cost(row, models) {
  if (row.cost !== null) return { dollars: row.cost, estimated: false };
  let entry = models.get(row.model);
  if (!entry && row.model.length > 9) entry = models.get(row.model.replace(/-20\d{6}$/, ""));
  const price = row.long && entry?.long ? entry.long : entry;
  const times = row.fast ? entry?.fast : 1;
  if (!price) return { dollars: null, estimated: true, without: row.model || "an unnamed model" };
  if (times === undefined) return { dollars: null, estimated: true, without: `${row.model} in fast mode` };
  const sum = row.input * price.input + row.write5 * price.write5 + row.write1h * price.write1h + row.cached * price.cached + row.output * price.output;
  return { dollars: (sum / M) * times, estimated: true };
}

/** Text from an agent's records, as one plain line. */
export const oneLine = (text, most = 200) => String(text ?? "").slice(0, 2000).replace(/[\s\p{Cc}\p{Cf}]+/gu, " ").trim().slice(0, most);

const base = (path) => path.split("/").filter(Boolean).at(-1) ?? path;
const inside = (path, folder) => Boolean(folder) && (path.startsWith(folder) && (path.length === folder.length || path[folder.length] === "/"));
const by = (value, name) => (a, b) => value(b) - value(a) || (name(a) < name(b) ? -1 : name(a) > name(b) ? 1 : 0);

class Sum {
  constructor() {
    this.fresh = this.cached = this.dollars = this.replies = 0;
    this.estimated = false;
    this.unpriced = new Set();
    this.recorded = new Map(); // model -> the cost its agent recorded
    this.agents = new Set();
  }
  add(row, { dollars, estimated, without }) {
    const fresh = row.input + row.write5 + row.write1h + row.output;
    this.fresh += fresh;
    this.cached += row.cached;
    this.replies += row.replies;
    this.agents.add(row.agent);
    if (dollars === null) { if (fresh + row.cached > 0) this.unpriced.add(without); return; }
    if (!estimated && fresh + row.cached > 0) this.recorded.set(row.model, (this.recorded.get(row.model) ?? 0) + dollars);
    this.dollars += dollars;
    if (estimated && dollars > 0) this.estimated = true;
  }
  read() {
    return { fresh: this.fresh, cached: this.cached, dollars: this.dollars, estimated: this.estimated, unpriced: [...this.unpriced].sort(), zero: [...this.recorded].filter(([, n]) => n === 0).map(([m]) => m || "an unnamed model").sort(), agents: inOrder(this.agents) };
  }
}
const inOrder = (agents) => [...agents].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
const get = (map, key, make) => map.get(key) ?? map.set(key, make()).get(key);

/** The sessions with a title, by agent and folder: [[key, title]]. */
function placesOf(sessions, rows) {
  const places = new Map(), seen = new Set();
  for (const r of rows) {
    const id = r.session + r.cwd;
    if (seen.has(id)) continue;
    seen.add(id);
    const key = `${r.agent}:${r.session}`, s = Object.hasOwn(sessions, key) ? sessions[key] : null;
    if (s && !s.parent && s.title) get(places, `${r.agent}\n${r.cwd}`, () => []).push([key, oneLine(s.title)]);
  }
  return places;
}

/** The session a terminal shows, or null when that is not certain. `live`: {agent, cwd, title}. */
export const sessionOf = (live, sessions, rows) => find(live, placesOf(sessions, rows));

function find(live, places) {
  const title = oneLine(live.title).replace(/^OC \| /, "").replace(/^[^\p{L}\p{N}/~"'([#@]+/u, "").trim();
  const cut = title.match(/^(.*?)\s*(?:…|\.\.\.)$/u)?.[1];
  if (cut === undefined ? !title : cut.length < 4) return null;
  const found = new Set((places.get(`${live.agent}\n${live.cwd}`) ?? []).filter(([, own]) => own === title || (cut !== undefined && own.startsWith(cut))).map(([key]) => key));
  return found.size === 1 ? [...found][0] : null;
}

/** The session a helper works for, however deep. */
function rootOf(key, sessions) {
  const agent = key.slice(0, key.indexOf(":")), been = new Set([key]);
  for (;;) {
    const parent = Object.hasOwn(sessions, key) ? sessions[key].parent : null, next = `${agent}:${parent}`;
    if (!parent) return key;
    if (been.has(next)) return [...been].sort()[0]; // a circle
    been.add(next);
    key = next;
  }
}

function workersOf(rows, d, { harness, live }) {
  const groups = new Map(), roots = new Map(), names = new Map(), places = live.length ? placesOf(d.sessions, d.rows) : null;
  for (const l of live) {
    const key = find(l, places);
    if (key) names.set(key, names.has(key) ? null : l); // two terminals of one session: neither
  }
  for (const [row, paid] of rows) {
    const key = `${row.agent}:${row.session}`;
    let root = roots.get(key);
    if (root === undefined) roots.set(key, root = rootOf(key, d.sessions));
    const group = inside(row.cwd, harness) ? "coordinator" : root;
    let g = groups.get(group);
    if (!g) groups.set(group, g = { key: group, cwd: row.cwd, sum: new Sum() });
    if (key === root) g.cwd = row.cwd;
    g.sum.add(row, paid);
  }
  const all = [...groups.values()].map((g) => {
    const own = names.get(g.key), title = Object.hasOwn(d.sessions, g.key) ? oneLine(d.sessions[g.key].title) : "";
    return { key: g.key, name: g.key === "coordinator" ? LEAD : oneLine(own?.name) || title || base(g.cwd) || "A session", address: own?.address ?? null, ...g.sum.read() };
  }).filter((w) => w.fresh + w.cached > 0 || w.dollars > 0).sort(by((w) => w.fresh, (w) => `${w.name}\n${w.key}`));
  return all.filter((w, i) => i < ROWS || w.key === "coordinator");
}

function reposOf(d, days) {
  const groups = new Map();
  for (const r of d.rows) if (days.has(r.day) && r.repo) get(groups, r.repo, () => ({ path: r.repo, sum: new Sum() })).sum.add(r, { dollars: 0 });
  const top = [...groups.values()].filter((g) => g.sum.replies > 0).sort(by((g) => g.sum.replies, (g) => g.path)).slice(0, ROWS);
  const twice = (name) => top.filter((g) => base(g.path) === name).length > 1;
  return top.map((g) => ({ path: g.path, name: oneLine(twice(base(g.path)) ? g.path.split("/").filter(Boolean).slice(-2).join("/") : base(g.path)), replies: g.sum.replies, agents: inOrder(g.sum.agents) }));
}

function skillsOf(d, days) {
  const groups = new Map();
  for (const s of d.skills) {
    if (!days.has(s.day)) continue;
    const g = get(groups, s.name, () => ({ name: oneLine(s.name), count: 0, agents: new Set() }));
    g.count += s.count;
    g.agents.add(s.agent);
  }
  return [...groups.values()].sort(by((g) => g.count, (g) => g.name)).slice(0, ROWS).map((g) => ({ ...g, agents: inOrder(g.agents) }));
}

function tasksOf({ plans, done, cards }, arrivals, list) {
  const outside = new Map();
  for (const day of Object.values(arrivals)) outside.set(day, (outside.get(day) ?? 0) + 1);
  return list.map((day) => ({ day, plans: plans[day] ?? 0, done: done[day] ?? 0, items: (cards[day] ?? 0) + (outside.get(day) ?? 0) }));
}

const span = (minutes) => (minutes % 1440 === 0 ? `${minutes / 1440} ${minutes === 1440 ? "day" : "days"}` : minutes % 60 === 0 ? `${minutes / 60} ${minutes === 60 ? "hour" : "hours"}` : `${minutes} minutes`);

const some = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function notesOf(d, live) {
  const others = new Map(live.filter((l) => !Object.hasOwn(AGENTS, l.agent)).map((l) => [l.agent, oneLine(l.label ?? l.agent, 40)]));
  return [
    d.partial && "Still reading older sessions. The numbers grow at the next load.",
    d.skipped > 0 && `${some(d.skipped, "session", "sessions")} could not be read, or only in part.`,
    ...ORDER.filter((a) => d.agents[a] === "unreadable").map((a) => `${agentName(a)}'s records could not be read.`),
    ...[...others.values()].sort().map((name) => `${name} keeps no usage records that can be read here.`),
  ].filter(Boolean);
}

/** Everything on the page. `range`: "today", "7" or "30". `live`: the agents that run now. */
export function summary(d, models, { range, now, harness = null, live = [], arrivals = {} }) {
  const list = lastDays(now, range === "30" ? 30 : 7), week = new Set(lastDays(now, 7)), shown = new Set(range === "today" ? list.slice(-1) : list);
  const all = d.rows.map((r) => [r, cost(r, models)]), rows = all.filter(([r]) => shown.has(r.day));
  const agents = new Map(ORDER.map((a) => [a, new Sum()])), total = new Sum(), days = new Map(list.map((day) => [day, { day, byAgent: {}, dollars: 0, estimated: [], sums: new Map() }]));
  for (const [r, paid] of all) {
    const day = days.get(r.day);
    if (day) get(day.sums, r.agent, () => new Sum()).add(r, paid);
    if (day && paid.dollars > 0) {
      day.byAgent[r.agent] = (day.byAgent[r.agent] ?? 0) + paid.dollars;
      day.dollars += paid.dollars;
      if (paid.estimated && !day.estimated.includes(r.agent)) day.estimated.push(r.agent);
    }
  }
  for (const [r, paid] of rows) {
    get(agents, r.agent, () => new Sum()).add(r, paid);
    total.add(r, paid);
  }
  const t = total.read();
  return {
    range, total: { ...t, unpriced: t.unpriced.length, text: amount(t).replace(/ est\.$/, ""), leftOut: leftOut(t) },
    days: [...days.values()].map(({ sums, ...day }) => ({ ...day, says: Object.fromEntries([...sums].map(([a, s]) => [a, s.read()]).filter(([, s]) => s.fresh + s.cached > 0 || s.dollars > 0).map(([a, s]) => [a, priceText(s)])) })),
    agents: [...agents].map(([agent, s]) => ({ ...s.read(), agent, name: agentName(agent), state: d.agents[agent] ?? "ok", kept: d.rows.some((r) => r.agent === agent) })),
    workers: workersOf(rows, d, { harness, live }), repos: reposOf(d, week), skills: skillsOf(d, shown),
    tasks: tasksOf(d.tasks, arrivals, list),
    limits: d.limits.map((l) => {
      const over = l.resets !== null && l.resets <= now;
      return { ...l, name: agentName(l.agent), label: span(l.minutes), over, percent: over ? 0 : Math.min(100, Math.round(l.percent)) };
    }),
    notes: notesOf(d, live),
  };
}

export function money(n) {
  if (n === null) return "no price";
  if (n > 0 && n < 0.005) return "<$0.01";
  return n < 999.995 ? `$${n.toFixed(2)}` : `$${String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, ",")}`;
}

export function tokens(n) {
  for (const [size, unit] of [[1e12, "T"], [1e9, "B"], [1e6, "M"], [1e3, "K"]]) {
    if (n < size * 0.9995) continue;
    const x = n / size;
    return `${unit !== "K" && x < 9.95 ? x.toFixed(1).replace(/\.0$/, "") : Math.round(x)}${unit}`;
  }
  return String(Math.round(n));
}

/** What a sum cost, in words. Nothing that has a price is not the same as nothing spent. */
/** The dollars alone. */
export const amount = ({ dollars, estimated, unpriced, zero }) => (dollars > 0 ? `${money(dollars)}${estimated ? " est." : ""}` : unpriced.length ? money(null) : zero.length ? "$0 recorded" : money(0));
/** What the dollars leave out, or "". */
const leftOut = ({ dollars, unpriced, zero }) => (dollars > 0 ? [unpriced.length && `${some(unpriced.length, "model", "models")} without a price`, zero.length && `${some(zero.length, "model", "models")} recorded as $0`].filter(Boolean).join(" + ") : "");
export const priceText = (s) => [amount(s), leftOut(s)].filter(Boolean).join(" + ");

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** A day under a bar of `n`, or in full. */
export function dayLabel(day, n) {
  const [y, m, d] = day.split("-").map(Number), name = WEEKDAYS[new Date(y, m - 1, d, 12).getDay()];
  return n === undefined ? `${name} ${d} ${MONTHS[m - 1]}` : n > 7 ? String(d) : name;
}

/** A time of today, or the date of another day. Written out here, as Herdr has no locales. */
export function moment(at, now) {
  const d = new Date(at);
  return dayKey(d) === dayKey(new Date(now)) ? `${two(d.getHours())}:${two(d.getMinutes())}` : `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

const LEAST = 2; // px, so that a small amount can be seen

/** The parts of each day's bar, lowest first: [[{agent, h}]]. The highest day fills `height`. */
export function barHeights(days, height) {
  const most = Math.max(0, ...days.map((d) => d.dollars));
  return days.map((d) => {
    const parts = inOrder(Object.keys(d.byAgent).filter((a) => d.byAgent[a] > 0)).map((agent) => ({ agent, h: Math.max(LEAST, Math.round((d.byAgent[agent] / most) * height)) }));
    const over = parts.reduce((n, p) => n + p.h, 0) - Math.max(LEAST * parts.length, Math.round((d.dollars / most) * height));
    if (parts.length) parts.reduce((a, b) => (b.h > a.h ? b : a)).h -= over;
    return parts;
  });
}

/** Why there are no numbers, or null. `answer`: what usage.py printed, or the error of running it. */
export function usageProblem(answer) {
  if (answer.ok) return null;
  if (answer.problem === "time" || (answer instanceof Error && /tim(ed|e) ?out/i.test(answer.message))) return "Counting took too long. It goes on at the next load.";
  if (answer instanceof Error && /Python 3 is not installed/.test(answer.message)) return "The records could not be counted. This needs Python 3, which is not installed. Get it from https://www.python.org/downloads/windows/.";
  if (answer instanceof Error) return "The records could not be counted. This needs python3: run python3 --version in a terminal to see whether it is there.";
  return `The records could not be counted (${oneLine(answer.detail || answer.problem, 80)}).`;
}

export const workerWords = (w) => `${tokens(w.fresh)} new · ${tokens(w.cached)} cached · ${priceText(w)}`;
export const repoWords = (r) => `${some(r.replies, "reply", "replies")} · ${r.agents.length === 1 ? agentName(r.agents[0]) : `${r.agents.length} agents`}`;
export const skillWords = (s) => s.agents.map(agentName).join(", ");

/** Today's cost for the Board, or null when there is nothing certain to say. */
export function todayLine(d, models, now) {
  const day = dayKey(new Date(now)), sum = new Sum();
  for (const r of d.rows) if (r.day === day) sum.add(r, cost(r, models));
  const s = sum.read(), states = ORDER.map((a) => d.agents[a] ?? "none");
  if (s.fresh + s.cached === 0 && s.dollars === 0 && (states.includes("unreadable") || !states.includes("ok"))) return null;
  return [`${amount(s)} today`, leftOut(s), ...ORDER.filter((a) => d.agents[a] === "unreadable").map((a) => `${agentName(a)} not read`)].filter(Boolean).join(" + ");
}

/** The session in a terminal, as "agent:id", or null when it is not certain which it is. */
export function sessionAt(d, address, live) {
  const places = placesOf(d.sessions, d.rows), found = live.map((l) => [l.address, find(l, places)]);
  const key = found.find(([a]) => a === address)?.[1];
  return key && found.filter(([, k]) => k === key).length === 1 ? key : null;
}

/** What the session in a terminal used, its helpers included, or null when it is not certain which it is.
 *  The whole session in the loaded records, every day it has there: one function for the sidebar's token
 *  number and the worker panel's line. Statistics' "Agents and workers" board is a different number: what
 *  was used in the chosen time (Today, 7 days or 30 days), and for C.A.T all its sessions together. */
export function sessionUsage(d, models, address, live) {
  const key = sessionAt(d, address, live);
  if (!key) return null;
  const sum = new Sum();
  for (const r of d.rows) if (rootOf(`${r.agent}:${r.session}`, d.sessions) === key) sum.add(r, cost(r, models));
  return sum.read();
}

/** What the session in a terminal used (the whole session in the loaded records), its helpers included, or
 *  null when it is not certain which it is. */
export function workerLine(d, models, address, live) {
  const s = sessionUsage(d, models, address, live);
  return s && s.fresh + s.cached > 0 ? workerWords(s) : null;
}

/** The sidebar's number: the whole session's new tokens (`fresh`) in the records loaded, its helpers
 *  included; null when it is not certain which session it is or nothing new was used (then it shows nothing). */
export function sessionTokens(d, models, address, live) {
  const s = sessionUsage(d, models, address, live);
  return s && s.fresh > 0 ? { fresh: s.fresh, cached: s.cached } : null;
}

/** The same numbers in words, for the tooltip and the screen reader. */
export const sessionWords = (s) => `${tokens(s.fresh)} new tokens, ${tokens(s.cached)} cached in this session`;

/** What each agent cost on a day, as `summary` gives it. */
export function dayTip(day, agents) {
  const said = agents.filter((a) => Object.hasOwn(day.says, a.agent)).map((a) => `${a.name} ${day.says[a.agent]}`);
  return [dayLabel(day.day), ...(said.length ? said : ["nothing"])].join(" · ");
}
