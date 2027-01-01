// What was said about an Inbox item before: a thread, a ticket's comments, a worker's reports.
// Loaded when its detail opens, and kept in memory only.
import { appHome, readTextFile } from "herdr";
import { addressOf, readReports } from "./detail-model.js";
import { harness } from "./harness.js";
import { oneTicket } from "./jira.js";
import { runShell, slash } from "./platform.js";
import { oneThread } from "./slack.js";

export async function reports(address) {
  const { folder } = harness() ?? {};
  if (!folder || !address) return [];
  const r = await runShell([slash(`${appHome()}/mods/meoworc/reports.sh`), slash(folder), address], { timeout: 10_000 });
  if (r.code !== 0) throw new Error(r.stderr.trim() || "The reports could not be read.");
  const names = r.stdout.split("\n").filter(Boolean);
  return readReports(await Promise.all(names.map(async (n) => ({ name: n.slice(n.indexOf("/") + 1), text: await readTextFile(`${folder}/Inbox/${n}`).catch(() => null) }))), address);
}

/** Whose reports belong to an item, or null. */
const reporter = (item) => (item.kind === "waiting" ? item.agent.address : item.broken ? null : addressOf(item.from));

/** Whether anything can be loaded, and how that part is called. */
export const historyName = (item) => (item.kind === "jira" ? "Comments" : item.slack ? "Thread" : reporter(item) ? "Reports from this worker" : null);

/** `{ entries: [{who, at, text}], text? }`, oldest first. `text`: the ticket's own, which its news come without. */
export async function history(item) {
  if (item.kind === "jira") return oneTicket(item.ticket.key);
  if (item.slack) return { entries: (await oneThread(item.slack)).filter((e) => e.at !== item.slack.at || e.text !== item.slack.text) };
  return { entries: await reports(reporter(item)) };
}
