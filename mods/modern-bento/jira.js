// The only file that runs jira.py, which reads the person's own settings.
import { appHome, exec } from "herdr";
import { jiraProblem, LIST_FIELDS, readTickets, TICKETS } from "./jira-model.js";

const run = async (...args) => JSON.parse((await exec("python3", [`${appHome()}/mods/modern-bento/jira.py`, ...args], { timeout: 50_000 })).stdout);

export let site = null; // the Jira site, known after the first load: only its links open

/** A load for a Feed: the Issue page's three lists. */
export async function tickets() {
  try {
    const answer = await run("search", "1", LIST_FIELDS, ...Object.values(TICKETS));
    site = answer.site ?? site;
    return { lists: readTickets(answer), problem: jiraProblem(answer) };
  } catch (e) {
    return { lists: {}, problem: jiraProblem(e instanceof Error ? e : new Error(String(e))) };
  }
}
