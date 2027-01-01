// The only file that runs jira.py, which reads the person's own settings.
import { appHome, setShared, shared } from "herdr";
import { countArrivals } from "./arrivals.js";
import { sites } from "./ui.js";
import { jiraProblem, LIST_FIELDS, readIssue, readSprint, readTickets, SPRINT, TICKETS } from "./jira-model.js";
import { jiraDone, jiraItems, jiraNews } from "./news.js";
import { savePicked } from "./picked.js";
import { runPython, slash } from "./platform.js";
import { services } from "./services.js";

const run = async (...args) => JSON.parse((await runPython([slash(`${appHome()}/mods/meoworc/jira.py`), ...args], { timeout: 50_000 })).stdout);

let site = null; // known after the first load
export const ticketUrl = (key) => (site ? `${site}/browse/${key}` : null);

const NEWS = "meoworc.news"; // ids, statuses and times only
const known = () => shared(NEWS)?.jira ?? null;
const remember = (jira) => { if (jira !== known()) setShared(NEWS, { ...shared(NEWS), jira }); };

async function load(args, read) {
  try {
    const answer = await run(...args);
    if (/^https:\/\/[^/@\s]+(\/[^@\s]*)?$/.test(answer.site ?? "")) sites.add(site = answer.site);
    return { answer, lists: read(answer), problem: jiraProblem(answer) };
  } catch (e) {
    return { lists: {}, problem: jiraProblem(e instanceof Error ? e : new Error(String(e))) };
  }
}

const search = (pages, fields, queries, names) => load(["search", String(pages), fields, ...queries], (answer) => readTickets(answer, names));

/** A load for a Feed: the Board's sprint. */
export const sprint = () => load(["sprint", "summary,status,issuetype,updated", SPRINT], readSprint);

/** A load for a Feed: the Issue page's three lists. */
export const tickets = () => search(1, LIST_FIELDS, Object.values(TICKETS), Object.keys(TICKETS));

/** A load for a Feed: all the person's tickets, without texts, to see what is new. */
export async function ticketNews() {
  const r = await search(4, "summary,status,priority,issuetype,updated", [TICKETS.assigned], ["news"]);
  const list = r.lists.news;
  // An empty answer may also be a hiccup: taking it as true would make every ticket new again later.
  if (list?.items.length) {
    const whole = !list.more && list.items.length === r.answer.lists[0].issues.length;
    remember(jiraNews(known(), list.items, { now: Date.now(), complete: whole }));
    countArrivals(jiraItems(known(), list.items).map((i) => ({ key: `${i.key}@${i.created}`, at: i.created })));
  }
  return { ...r, note: list?.more ? "You have more than 200 open tickets. Only the 200 updated last are watched for news." : null };
}
export const newTickets = (feed) => (services().jira === false ? [] : jiraItems(known(), feed.state.lists?.news?.items ?? []));
export const ticketDone = (key) => remember(jiraDone(known(), key));

/** One ticket's text and comments. */
export async function oneTicket(key) {
  let answer;
  try { answer = await run("issue", key); } catch (e) { throw new Error(jiraProblem(e instanceof Error ? e : new Error(String(e)))); }
  if (!answer.ok) throw new Error(jiraProblem(answer));
  return readIssue(answer);
}

/** Saves a ticket's text where the agents can read it, and gives its name there. */
export async function pickTicket(item) {
  let full = item;
  if (!item.body) { // the news come without texts
    const r = await search(1, LIST_FIELDS, [`key = ${item.key}`], ["one"]);
    full = r.lists.one?.items.find((t) => t.key === item.key);
    if (!full) throw new Error(r.problem ?? `Jira did not give ${item.key}.`);
  }
  const facts = [full.type, full.priority, full.status].filter(Boolean).join(", ");
  return savePicked(item.key, `Jira ticket ${full.key}: ${full.title}\n${facts}\n${full.url}\n\n${full.body || "It has no text."}`);
}

/** The same with its comments, for a summary. */
export async function pickWholeTicket(item) {
  const { text, entries } = await oneTicket(item.key);
  const said = entries.map((e) => `${e.who}${e.at ? `, ${new Date(e.at).toISOString().slice(0, 16).replace("T", " ")} UTC` : ""}:\n${e.text}\n`);
  return savePicked(item.key, [`Jira ticket ${item.key}: ${item.title}`, [item.type, item.priority, item.status].filter(Boolean).join(", "), item.url, "", text || "It has no text.", "", said.length ? "Newest comments, oldest first:" : "It has no comments.", "", ...said].join("\n"));
}

/** Makes one Confluence page from a Markdown file. Only a press on its card leads here. */
export async function postPage(space, title, file) {
  let answer;
  try { answer = await run("page", space, title, file); } catch (e) {
    if (/not found|no such file|os error 2/i.test(e.message)) return { ok: false, sure: true, detail: jiraProblem(e) };
    throw e; // it may have been made
  }
  return answer.ok ? { ok: true, url: answer.url } : { ok: false, sure: answer.sure === true, detail: jiraProblem(answer)?.replace(/^Jira could not be read: /, "") };
}

/** Posts one comment, in the person's name. Only a press on its card leads here. */
export async function postComment(ticket, text) {
  let answer;
  try { answer = await run("comment", ticket, text); } catch (e) {
    if (/not found|no such file|os error 2/i.test(e.message)) return { ok: false, sure: true, detail: jiraProblem(e) };
    throw e; // it may have been posted
  }
  return answer.ok ? { ok: true } : { ok: false, sure: answer.sure === true, detail: jiraProblem(answer) };
}
