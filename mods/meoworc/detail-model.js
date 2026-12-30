// What the detail of an Inbox item says. Nothing from Herdr, so Node can test it.
import { LEAD } from "./names.js";

const NOTHING = { note: "", link: null, summary: "", text: "", jira: false };

/** The terminal's address in who a card is from ("web, t5"), or null. */
export const addressOf = (from) => /(?:^|[\s,(])((?:[\w.-]+\/)?t\d[0-9a-z]*)\)?$/.exec(from ?? "")?.[1] ?? null;

function aboutTicket({ what, was, ticket: t }) {
  const news = what === "new" ? "New for you" : what === "moved" ? `Moved from ${was} to ${t.status}` : "Updated";
  return { ...NOTHING, title: t.title || t.key, source: `Jira · ${t.key}`, link: t.url, note: [news, t.type, t.priority].filter(Boolean).join(" · "), jira: true };
}

/** `ticketUrl(key)` and `threadUrl(thread)` give links, or null before Jira or Slack loaded. An agent that waits brings
 *  its `worker`: `{name, task}`. */
export function detailOf(item, { ticketUrl, threadUrl }) {
  if (item.broken) return { ...NOTHING, title: item.name, source: "A card that cannot be read", text: item.reason };
  if (item.kind === "jira") return aboutTicket(item);
  if (item.slack) return { ...NOTHING, title: `${item.slack.who} in ${item.slack.channel}`, source: `Slack · ${item.slack.channel}`, link: item.slack.url, text: item.slack.text };
  if (item.kind === "waiting") {
    const { worker: w, agent } = item;
    return { ...NOTHING, title: w ? `${w.name} is waiting in its terminal` : "An agent is waiting", source: `Worker · ${[w?.name, agent.address].filter(Boolean).join(", ")}`, text: w?.task ?? "" };
  }
  const own = !item.from || /^coordinator$/i.test(item.from), from = own ? LEAD : `Worker · ${item.from}`;
  const card = { ...NOTHING, title: item.title, source: from, link: item.link ?? null, summary: item.summary ?? "" };
  if (item.kind === "comment") return { ...card, source: `${from} · for Jira, ${item.ticket}`, link: ticketUrl(item.ticket) };
  if (item.kind === "reply") return { ...card, source: `${from} · for Slack`, link: threadUrl(item.thread) };
  return { ...card, text: item.body.trim() };
}

/** The reports of one worker among saved messages, oldest first. Only a message's first line says who sent it. */
export function readReports(files, address) {
  const start = `Report from ${address}: `;
  return files.flatMap(({ name, text }) => {
    const at = /^(\d{9,11})-\d+(?:-\d+)?\.md$/.exec(name);
    return at && text?.startsWith(start) ? [{ who: address, at: Number(at[1]) * 1000, text: text.slice(start.length).trim() }] : [];
  }).sort((a, b) => a.at - b.at);
}
