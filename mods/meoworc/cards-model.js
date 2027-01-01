// Inbox cards: Markdown files with a short header. Imports no Herdr module, so Node can test it.
import { isFull } from "./platform-model.js";
// Header values are JSON; plain text is accepted for simple ones, as people and agents write it.

const KINDS = ["plan", "question", "done", "comment", "reply"];
export const TICKET = /^[A-Z][A-Z0-9_]{0,30}-\d{1,9}$/, THREAD = /^[CDG][A-Z0-9]{5,20}\/\d{9,11}\.\d{6}$/;
export const DEFAULT_AGENT = "opencode"; // for workers whose plan names none
export const MAX_WORKERS = 6;

const isText = (v) => typeof v === "string" && v.trim() !== "";

/** Splits a card into its header lines and the untouched rest, or null. */
function split(text) {
  const m = /^\uFEFF?---\r?\n([\s\S]*?\r?\n)---[ \t]*(?:\r?\n|$)/.exec(text);
  return m && { header: m[1], at: m[0].lastIndexOf("---"), body: text.slice(m[0].length) };
}

function readText(raw, field) {
  if (raw === undefined) return "";
  if (!raw.startsWith('"')) return raw;
  try { return String(JSON.parse(raw)); } catch { throw new Error(`Its ${field} is not closed properly.`); }
}

function readList(raw, field, ok) {
  if (raw === undefined || raw === "") return [];
  let list;
  try { list = JSON.parse(raw); } catch { /* reported below */ }
  if (!Array.isArray(list) || !list.every(ok)) throw new Error(`Its ${field} cannot be read.`);
  return list;
}

function readTime(raw) {
  if (!raw) return null;
  const text = readText(raw, "time");
  const ms = /^\d+$/.test(text) ? Number(text) : Date.parse(text);
  return Number.isFinite(ms) && ms > 0 ? ms : null;
}

/** An answer someone gave: a field left empty is none. */
function readAnswer(raw) {
  if (raw === undefined || raw === "null" || raw === "~") return null;
  return readText(raw, "answer") || null;
}

/** Lines a card can do without: a mistake in one must not hide the card. */
function readExtras(h) {
  let summary = "", link = "";
  try { summary = readText(h.summary, "summary").trim(); } catch { /* it is left out */ }
  try { link = readText(h.link, "link"); } catch { /* it is left out */ }
  return { summary, link: /^https:\/\/[^\s@"<>]+$/.test(link) ? link : null };
}

/** Where a text to send goes: one place, in the only form it can have. */
function readTarget(h, kind) {
  const [field, form, what] = kind === "comment" ? ["ticket", TICKET, "one Jira ticket, such as ABC-123"] : ["thread", THREAD, "one Slack thread"];
  const value = readText(h[field], field);
  if (!form.test(value)) throw new Error(`Its ${field} must be ${what}.`);
  return { [field]: value, sending: readTime(h.sending) };
}

/** The header's fields. A list over several lines, as Obsidian writes them, becomes one line of JSON. */
function fields(header) {
  const h = {}, lists = {};
  let last = null;
  for (const line of header.split(/\r?\n/)) {
    const m = /^([a-z]+):[ \t]*(.*?)[ \t]*$/.exec(line), item = /^[ \t]*-[ \t]+(.*?)[ \t]*$/.exec(line);
    if (m) { h[m[1]] = m[2]; last = m[2] === "" ? m[1] : null; delete lists[m[1]]; }
    else if (item && last) (lists[last] ??= []).push(readText(item[1], last));
  }
  for (const [key, list] of Object.entries(lists)) h[key] = JSON.stringify(list);
  return h;
}

export function parseCard(name, text, agent = DEFAULT_AGENT) {
  try {
    if (!text?.trim()) throw new Error("The file is empty.");
    const parts = split(text);
    if (!parts) throw new Error("It has no complete header between --- lines.");
    const h = fields(parts.header);
    const kind = readText(h.kind, "kind");
    if (!KINDS.includes(kind)) throw new Error(`Its kind is not one of ${KINDS.join(", ")}.`);
    const title = readText(h.title, "title");
    if (!isText(title)) throw new Error("It has no title.");
    const workers = readList(h.workers, "workers", (w) => isText(w?.name) && isText(w.folder) && isText(w.task))
      .map((w) => ({ name: w.name, folder: String(w.folder).replaceAll("\\", "/"), agent: isText(w.agent) ? w.agent : agent, task: w.task }));
    const sends = kind === "comment" || kind === "reply";
    if (sends && !parts.body.trim()) throw new Error("It has no text to send.");
    return {
      name, kind, title, from: readText(h.from, "sender"), created: readTime(h.created), replies: readList(h.replies, "replies", isText),
      workers, body: parts.body, answer: readAnswer(h.answer), started: readTime(h.started),
      ...readExtras(h), ...(/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/.test(h.investigation ?? "") && { investigation: h.investigation }),
      ...(sends && readTarget(h, kind)),
      ...(kind === "done" && h.investigation && { sending: readTime(h.sending) }), // its page
    };
  } catch (e) {
    return { name, broken: true, reason: e.message };
  }
}

export function formatCard(card) {
  const lines = [`kind: ${card.kind}`, `title: ${JSON.stringify(card.title)}`, `from: ${JSON.stringify(card.from ?? "")}`];
  if (card.created != null) lines.push(`created: ${card.created}`);
  if (card.replies?.length) lines.push(`replies: ${JSON.stringify(card.replies)}`);
  if (card.workers?.length) lines.push(`workers: ${JSON.stringify(card.workers)}`);
  return `---\n${lines.join("\n")}\n---\n${card.body ?? ""}`;
}

/** Adds header lines to a card nobody has answered or started. Everything else stays as it is. */
function close(text, lines) {
  const card = parseCard("", text);
  if (card.broken) throw new Error(card.reason);
  if (card.answer !== null || card.started !== null) throw new Error("This card was already answered.");
  const { at } = split(text);
  return `${text.slice(0, at)}${lines.join("\n")}\n${text.slice(at)}`;
}

export const withAnswer = (text, answer, now) => close(text, [`answer: ${JSON.stringify(answer)}`, `answered: ${now}`]);
export const withStarted = (text, now) => close(text, [`started: ${now}`]);


/** A pressed reply, with what the person had typed beside it. */
export const withWords = (reply, words) => (words.trim() ? `${reply}. In their words: ${words.trim()}` : reply);

/** The text of a comment or reply, as it is sent and shown. */
export const sendText = (card) => card.body.trim();
/** Marks a card before its text is sent. It stays listed: only an answer closes it. */
export function withSending(text, now) {
  if (parseCard("", text).sending) throw new Error("This card was already sent, or is being sent.");
  return close(text, [`sending: ${now}`]);
}
/** Takes the mark off when it is certain that nothing arrived. */
export function withoutSending(text) {
  const { header } = split(text), at = text.indexOf(header);
  return text.slice(0, at) + header.replace(/^sending:.*\r?\n/gm, "") + text.slice(at + header.length);
}

/** Everything that waits for the person. `agents` are all agents; blocked ones become items. */
export function inboxItems(cards, agents) {
  const open = cards.filter((c) => c.broken || (c.answer === null && c.started === null));
  const items = [
    ...open.map((c) => ({ ...c, key: `card:${c.name}` })),
    ...agents.filter((a) => a.status === "blocked").map((a) => ({ kind: "waiting", key: `agent:${a.address}`, created: a.since ?? null, agent: a })),
  ];
  return items.sort(byAge);
}
const rank = (i) => (i.broken ? 2 : i.created == null ? 1 : 0);
/** Oldest first; those without a time and those that cannot be read come last. */
export const byAge = (a, b) => rank(a) - rank(b) || (a.created ?? 0) - (b.created ?? 0);

export function canStart(card, running, limit = MAX_WORKERS) {
  const no = (reason) => ({ ok: false, reason });
  if (card.kind !== "plan") return no("Only a plan can be started.");
  const { workers } = card;
  if (!workers.length) return no("This plan has no workers.");
  // Names become a tab, a note's file name and part of a command the worker runs.
  if (!workers.every((w) => /^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,39}$/u.test(w.name))) return no("A worker's name may only have letters, digits, spaces, dots and dashes.");
  if (new Set(workers.map((w) => w.name)).size < workers.length) return no("Two workers have the same name.");
  const share = workers.find((w) => w.folder.startsWith("//"));
  if (share) return no(`The folder for ${share.name} is on a network share, which is not supported yet.`);
  const lost = workers.find((w) => !isFull(w.folder, "macos") && !isFull(w.folder, "windows"));
  if (lost) return no(`The folder for ${lost.name} is not a full path.`);
  if (running + workers.length > limit) return no(`That would be ${running + workers.length} workers from plans; the limit is ${limit}.`);
  return { ok: true };
}

/** A link shows its address, so that nobody is led elsewhere by its name. What is no web address becomes code.
 *  Every part has a limit: anyone can write an issue, and an open-ended pattern would freeze the page on hostile text. */
const plainLinks = (text) => text.replace(
  /(```[\s\S]*?(?:```|$)|`[^`\n]*`)|!?\[((?:[^[\]\n]|\[[^[\]\n]{0,100}\]){0,500})\]\([ \t]{0,9}<?([^)\s>]{1,2000})(?:[>\s][^)\n]{0,500})?\)|<?(https?:\/\/[^\s<>()`]{0,2000}[^\s<>()`.,;:!?])>?/gi,
  (all, code, name, target, bare) => {
    if (code || bare) return code ?? `<${bare}>`;
    const to = /^https?:\/\/[^\s<>`]+$/i.test(target) ? `<${target}>` : `\`${target}\``;
    return name === target ? to : `${name} (${to})`;
  });

/** Links the regular expression above does not know stay links. Only these may open. */
export const openable = (url, sites = ["https://github.com"]) => sites.some((s) => String(url).startsWith(`${s}/`));

/** A card's Markdown, at most about `max` characters. Pictures become links: showing one could tell its server. */
export function preview(body, max) {
  const all = (body ?? "").trim(); // cut first: the rest must cost no time
  const cut = all.slice(0, max), space = /\s/.test(all[max] ?? " ") ? -1 : Math.max(cut.lastIndexOf(" "), cut.lastIndexOf("\n"));
  const text = plainLinks(all.length <= max ? all : `${(space < 0 ? cut : cut.slice(0, space)).trimEnd()}…`).replaceAll("![", "[");
  return all.length <= max || text.split("```").length % 2 ? text : `${text}\n\`\`\``; // an open code block would swallow the rest
}

/** Where the links stand in what preview() wrote, outside of code: [from, to] each. */
export function addresses(text) {
  const known = new Set([...text.matchAll(/^ {0,3}\[([^[\]\n]{1,100})\]:/gm)].map((m) => m[1].toLowerCase()));
  return [...text.matchAll(/```[\s\S]*?(?:```|$)|`[^`\n]*`|<(https?:\/\/[^\s<>]{1,2000})>|(?<![\w./@-])(www\.[^\s<>()`]{1,500}[^\s<>()`.,;:!?]|[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63}){1,4})|\[([^[\]\n]{1,200})\]\[([^[\]\n]{1,100})\]/gi)]
  .flatMap((m) => {
    if (m[4] && !known.has(m[4].toLowerCase())) return [];
    const link = m[1] ?? m[2] ?? m[3], from = m.index + (m[2] ? 0 : 1);
    return link ? [[from, from + link.length]] : [];
  });
}

/** The agent a plan means, from the ones Herdr can start. A card is written by an agent, so it
 *  may pick from that list but never bring a command of its own. */
export function agentFor(name, known) {
  const plain = (t) => t.toLowerCase().replace(/[^a-z0-9]/g, "");
  const agent = known.find((a) => [a.key, a.name, a.run[0]].some((n) => plain(n) === plain(name)));
  if (agent?.installed) return agent;
  const there = known.filter((a) => a.installed).map((a) => a.name).join(", ");
  throw new Error(`${agent ? `${agent.name} is not installed` : `Herdr does not know the agent ${name}`}. Installed: ${there || "none"}.`);
}
