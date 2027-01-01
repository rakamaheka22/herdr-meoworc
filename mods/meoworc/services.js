// Whether Jira and Slack are on, live: the person's choices of the setup over what was found here.
import { appHome, checking, run, setShared, shared } from "herdr";
import { runPython, slash } from "./platform.js";
import { boardCardStep, serviceOn } from "./setup-model.js";

const SETUP = "meoworc.setup", FOUND = "meoworc.found", SPRINT = "meoworc.sprint", CARDS = "meoworc.board-cards";
const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : null);

/** What keys.py status found on this computer, or undefined before it was looked for. */
export const found = () => obj(shared(FOUND)) ?? undefined;
/** Whether uvx is installed, once found; null before. */
export const tools = () => found()?.tools ?? null;

/** Whether Jira, Slack and their watched words are on: boolean, or null while not checked yet. */
export function services() {
  const saved = obj(shared(SETUP)) ?? {}, f = found();
  return { jira: serviceOn("jira", saved, f), slack: serviceOn("slack", saved, f), words: f === undefined ? undefined : f.words === true };
}
export const jiraOn = () => services().jira !== false;
export const slackOn = () => services().slack !== false;

/** Asks keys.py where the sources are and saves what it found, only when it worked and changed.
 *  A failure leaves the last found state as it was. */
export async function findServices() {
  if (checking()) return false;
  let answer, ok = false;
  try {
    const r = await runPython([slash(`${appHome()}/mods/meoworc/keys.py`), "status"], { timeout: 15_000 });
    if (r.code === 0) answer = JSON.parse(r.stdout);
  } catch { /* not read: the last found state stays */ }
  if (answer && answer.ok === true) {
    ok = true;
    const right = (v) => (v === true ? true : v === false ? false : null);
    const next = {
      jira: answer.jira ?? null, slack: answer.slack ?? null, words: answer.words === true, tools: { uvx: answer.tools?.uvx === true },
      rights: answer.rights ? { jira: right(answer.rights.jira), slack: right(answer.rights.slack) } : null, // null: not told
    };
    if (JSON.stringify(shared(FOUND)) !== JSON.stringify(next)) setShared(FOUND, next);
  }
  syncSprint();
  return ok; // false when the sources could not be read
}

/** Shows or hides the Board's sprint card (Jira on). */
export const showSprint = (on) => run(on ? "layout.show" : "layout.hide", { id: "card-sprint" });

/** Shows or hides the Board's Inbox and reviews card, in the sprint card's place (Jira off). */
export const showTodo = (on) => run(on ? "layout.show" : "layout.hide", { id: "card-todo" });

/** Applies the Board's left card when the Jira on/off value differs from the one applied last, and once
 *  after an upgrade from 1.1.0 when meoworc.board-cards is still missing (see boardCardStep).
 *  Jira on shows the sprint; Jira off shows the Inbox and reviews card in its place. Not known yet: nothing changes. */
export function syncSprint() {
  if (checking()) return;
  const step = boardCardStep(services().jira, shared(SPRINT), shared(CARDS));
  if (!step.apply) return;
  showSprint(step.on);
  showTodo(!step.on);
  setShared(SPRINT, step.on);
  setShared(CARDS, true);
}
