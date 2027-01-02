// Slack's answers as entries for the Inbox. No imports, so Node can test it.

const HOUR = 3_600_000;
const LINK = /^https:\/\/[a-z0-9-]+(\.enterprise)?\.slack\.com\/archives\/[^\s@]+$/;
const THREAD = /^[CDG][A-Z0-9]{5,20}\/\d{9,11}\.\d{6}$/;

/** Only what was put there: a name such as "constructor" is not one. */
const own = (map, key) => (map && Object.hasOwn(map, key) && typeof map[key] === "string" ? map[key] : undefined);

/** Slack's own marks as plain words. Every part has a limit: anyone can write a message. */
export function plain(text, names = {}, me = null, handles = {}) {
  const person = (id) => (id === me ? "you" : own(names, id) ?? "someone");
  return String(text ?? "").replace(/<([^<>]{1,3000})>/g, (_all, inside) => {
    const cut = inside.indexOf("|"), what = cut < 0 ? inside : inside.slice(0, cut), label = cut < 0 ? "" : inside.slice(cut + 1);
    if (what.startsWith("@")) return `@${what.slice(1) !== me && !own(names, what.slice(1)) && label ? label : person(what.slice(1))}`;
    if (what.startsWith("#")) return `#${label || "channel"}`;
    if (what.startsWith("!subteam^")) return `@${(label || own(handles, what.slice(9)) || "group").replace(/^@/, "")}`;
    if (what.startsWith("!")) return `@${label || what.slice(1).split("^")[0]}`;
    return label && label !== what ? `${label} (${what})` : what;
  }).replace(/&(lt|gt|amp);/g, (_all, n) => ({ lt: "<", gt: ">", amp: "&" })[n]);
}

const escape = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Whole words only, so that "ui" is not found in "build". */
const hasWord = (text, list) => list.length > 0 && new RegExp(`(?<![\\p{L}\\p{N}])(?:${list.map(escape).join("|")})(?![\\p{L}\\p{N}])`, "iu").test(text);

/** slack.py's answer as lists. One it could not load is left out, so that the last one stays. */
export function readSlack(a, now) {
  if (!a?.ok) return { lists: {}, leftOut: null };
  const words = (text) => plain(text, a.names, a.me, a.handles);
  const entry = (channel, name, thread, m, url) => {
    const text = words(m.text), low = text.toLowerCase();
    const route = (a.routing ?? []).find((r) => r.folder && r.keywords.some((k) => low.includes(k.toLowerCase())));
    return {
      kind: "slack", key: `${channel}/${thread}`, channel: channel.startsWith("D") ? "a direct message" : /^mpdm-/.test(name) ? "a group message" : name ? `#${name}` : "a channel",
      who: own(a.names, m.user) ?? m.username ?? "Someone", text, at: Math.floor(Number(m.ts) * 1000), url, folder: route?.folder ?? a.folder ?? null, sendable: channel === a.allowed,
    };
  };
  // One odd message must not take the others away.
  const each = (list, work) => list.flatMap((m) => { try { return work(m); } catch { return []; } });
  const good = (list) => list.filter((i) => THREAD.test(i.key) && LINK.test(i.url)).sort((x, y) => x.at - y.at);
  const lists = {}, open = (a.mentions ?? []).filter((m) => m && !m.answered);
  if (a.mentions) lists.mentions = { items: good(each(open, (m) => entry(m.channel, m.name, m.thread, m, m.url))) };
  if (a.watched) {
    const taken = new Set((a.mentions ?? []).map((m) => `${m?.channel}/${m?.thread}`));
    const wanted = new Set(Object.entries(a.handles ?? {}).filter(([, h]) => a.groups.some((g) => g.toLowerCase() === h.toLowerCase())).map(([id]) => id));
    const calls = (text) => [...text.matchAll(/<!subteam\^([A-Z0-9]{1,20})/g)].some((m) => wanted.has(m[1]));
    lists.watched = { items: good(a.watched.flatMap((c) => each(c.messages, (m) => {
      const waits = now - Number(m.ts) * 1000 >= HOUR && !m.text.includes(`<@${a.me}`) && !taken.has(`${c.id}/${m.ts}`);
      if (!waits || !(calls(m.text) || hasWord(words(m.text).replace(/https?:\/\/\S+/g, " "), a.keywords))) return [];
      return entry(c.id, c.name, m.ts, m, `${a.site}/archives/${c.id}/p${m.ts.replace(".", "")}`);
    }))) };
  }
  const late = open.filter((m) => !m.checked).length, n = a.channelsLeft ?? 0, long = a.channelsLong ?? 0;
  const parts = [a.mentionsMore && `Slack has ${a.mentionsMore} more mentions that were not loaded`, late && `${late} ${late === 1 ? "mention" : "mentions"} could not be checked for an answer`, n && `${n} ${n === 1 ? "channel was" : "channels were"} left out`, long && `${long} ${long === 1 ? "channel has" : "channels have"} more messages than were read`].filter(Boolean);
  return { lists, leftOut: parts.length ? `${parts.join(", and ")}.` : null };
}

/** The newest 30 messages of a thread, oldest first. */
export const threadEntries = (a) => a.messages.slice(-30).map((m) => ({ who: m.mine ? "You" : own(a.names, m.user) ?? "Someone", at: Math.floor(Number(m.ts) * 1000), text: plain(m.text, a.names, a.me) }));

/** A thread as text for the agents. */
export function threadText(a, { channel, url }) {
  const time = (ts) => new Date(Number(ts) * 1000).toISOString().slice(0, 16).replace("T", " ");
  const who = (m) => (m.mine ? "The person" : own(a.names, m.user) ?? "Someone");
  return [`Slack thread in ${channel}`, url, "", ...a.messages.map((m) => `${who(m)}, ${time(m.ts)} UTC:\n${plain(m.text, a.names, a.me)}\n`), ...(a.more ? ["The thread is longer than this. The rest is only in Slack."] : [])].join("\n");
}

const SAYS = {
  none: "Slack is not connected. It uses the settings in ~/.config/slack-watch; the README shows what they hold.",
  settings: "The settings in ~/.config/slack-watch/config.json cannot be read.",
  token: "There is no token in ~/.config/slack-watch/.env.",
  auth: "Slack refused the token in ~/.config/slack-watch/.env. It may have been replaced.",
  "own-settings": "Slack's saved settings cannot be read. Add the key again in Setup.",
  unreadable: "Slack's key file cannot be read now. Check its permissions.",
  private: "Slack's key file could not be kept private, so it was removed. Add the key again in Setup.",
  draft: "Slack's typed key could not be read. Type it again in Setup.",
  limit: "Slack's limit is reached. The list loads again later.",
  offline: "There is no connection to Slack.",
  time: "Slack did not answer in time.",
  address: "The address for Slack is not allowed.",
  channel: "Your settings do not allow sending in this channel.",
};

/** What went wrong, in a sentence for the person, or null. */
export function slackProblem(a) {
  if (a instanceof Error) {
    if (/Python 3 is not installed/i.test(a.message)) return "Slack needs Python 3 for Windows, which is not installed. Get it from https://www.python.org/downloads/windows/.";
    return /not found|no such file|os error 2/i.test(a.message) ? "Slack needs python3, which is not installed." : `Slack could not be read: ${a.message.split("\n")[0].slice(0, 200)}`;
  }
  if (!a?.problem) return a?.ok ? null : "Slack could not be read: it gave no answer.";
  if (a.problem === "token" && a.detail === "own") return "Slack's saved key has no token. Add one in Setup.";
  if (a.problem === "auth" && a.detail === "own") return "Slack refused the saved token. It may have been replaced.";
  const why = a.problem === "scope" ? `The Slack token lacks a permission: ${a.detail}.` : SAYS[a.problem];
  if (a.ok) return `Slack did not send everything. ${why ?? `It said: ${a.detail}.`}`;
  return why ?? `Slack could not be read: ${a.detail || "it gave no reason"}`;
}

/** Only one channel may be written to; a text for any other is copied. slack.py checks it again. */
export const replyWay = (thread, allowed) => (allowed && thread.split("/")[0] === allowed ? "send" : "copy");
export const threadUrl = (thread, site) => { const [channel, ts] = thread.split("/"); return site ? `${site}/archives/${channel}/p${ts.replace(".", "")}` : null; };
