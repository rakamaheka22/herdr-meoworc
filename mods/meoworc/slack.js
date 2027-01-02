// The only file that runs slack.py, which reads the settings of the person's own watcher.
import { appHome, setShared, shared } from "herdr";
import { countArrivals } from "./arrivals.js";
import { slackDone, slackItems } from "./news.js";
import { savePicked } from "./picked.js";
import { readSlack, replyWay, slackProblem, threadEntries, threadText, threadUrl } from "./slack-model.js";
import { sites } from "./ui.js";
import { runPython, slash } from "./platform.js";
import { services } from "./services.js";

const run = async (...args) => JSON.parse((await runPython([slash(`${appHome()}/mods/meoworc/slack.py`), ...args], { timeout: 50_000 })).stdout);
const asError = (e) => (e instanceof Error ? e : new Error(String(e)));

const NEWS = "meoworc.news"; // ids and times only
let site = null, allowed = null; // known after the first load

/** A load for a Feed: mentions, and what the watched channels hold. */
export async function messages() {
  try {
    const answer = await run("load"), { lists, leftOut } = readSlack(answer, Date.now());
    if (answer.ok) allowed = answer.allowed;
    if (/^https:\/\/[a-z0-9-]+(\.enterprise)?\.slack\.com$/.test(answer.site ?? "")) sites.add(site = answer.site);
    countArrivals((lists.mentions?.items ?? []).map((i) => ({ key: `slack:${i.key}@${i.at}`, at: i.at })));
    return { lists, problem: slackProblem(answer), note: leftOut };
  } catch (e) {
    return { lists: {}, problem: slackProblem(asError(e)) };
  }
}
const items = (feed, list, kind) => (services().slack === false ? [] : slackItems(shared(NEWS)?.slack, feed.state.lists?.[list]?.items ?? [], kind));
export const mentions = (feed) => items(feed, "mentions", "slack");
export const watched = (feed) => items(feed, "watched", "watched");
export const threadDone = (item) => setShared(NEWS, { ...shared(NEWS), slack: slackDone(shared(NEWS)?.slack, item, Date.now()) });

export const canSend = (card) => replyWay(card.thread, allowed) === "send";
export const linkOf = (card) => threadUrl(card.thread, site);

async function thread(item) {
  let answer;
  try { answer = await run("thread", ...item.key.split("/")); } catch (e) { throw new Error(slackProblem(asError(e))); }
  if (!answer.ok || !answer.messages.length) throw new Error(slackProblem(answer) ?? "Slack did not give this thread.");
  return answer;
}
export const oneThread = async (item) => threadEntries(await thread(item));

/** Saves a thread where the agents can read it, with how the person writes, and gives its name there. */
export async function pickThread(item) {
  const [channel, ts] = item.key.split("/"), answer = await thread(item);
  if (answer.style) await savePicked("style", answer.style);
  return savePicked(`slack-${channel}-${ts.replace(".", "-")}`, threadText(answer, item));
}

/** Posts one reply, in the person's name. Only a press on its card leads here. */
export async function postReply(thread, text) {
  let answer;
  try { answer = await run("send", ...thread.split("/"), text); } catch (e) {
    if (/not found|no such file|os error 2/i.test(e.message)) return { ok: false, sure: true, detail: slackProblem(e) };
    throw e; // it may have been posted
  }
  return answer.ok ? { ok: true } : { ok: false, sure: answer.sure === true, detail: slackProblem(answer) };
}
