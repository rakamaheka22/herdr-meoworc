import { agents, appHome, checking, knownAgents, notify, panes, run } from "herdr";
import { leadTab } from "./coordinator-args.js";
import { agentFor } from "./cards-model.js";
import { folderExists, harness, leave, newLocalTab, noteAgents, nudge, refreshHarness, save, saveCoordinator, setup, unread } from "./harness.js";
import { mailStep, openStep } from "./model.js";
import { openSetup } from "./setup.js";
import { LEAD } from "./names.js";
import { showPage } from "./ui.js";
import { windowsTools } from "./platform.js";

/** The running coordinator as an agent, or null. */
export const coordinator = () => agents().find((a) => a.address === harness()?.coordinator) ?? null;

/** Asks the coordinator for something. `told`: it runs, and so will read it soon. */
export async function ask(message) {
  const folder = harness()?.folder;
  if (!folder) throw new Error("Choose where notes go first, on the Inbox page.");
  if (!(await folderExists(folder))) throw new Error("The notes folder is not where it was. The Inbox page says more.");
  await leave(folder, message);
  nudge(); // not awaited: hc waits while the person is typing there
  return { told: coordinator() !== null };
}

let opening = false;

/** Shows the coordinator, starting it when it is not running. */
export async function openCoordinator() {
  if (opening) return;
  opening = true;
  try {
    const h = harness();
    if (!h) return openSetup();
    if (!(await folderExists(h.folder))) return showPage("inbox"); // it says what is wrong
    const pane = panes().find((p) => p.terminal && p.terminal === h.coordinator);
    // One that has not reported a status may be at a question, such as whether to trust the folder.
    const program = pane ? { shell: pane.program?.shell === true } : null;
    // A running C.A.T is shown first: no agents are looked up for it.
    const first = openStep({ h, program, running: coordinator() !== null, saved: setup(), known: null });
    if (first.act === "focus") {
      showPage("work");
      return run("pane.focus", { terminal: h.coordinator });
    }
    let known = null;
    try { known = await knownAgents(); } catch { known = null; }
    const step = openStep({ h, program, running: false, saved: setup(), known });
    if (step.act === "fail") throw new Error("The agents on this computer could not be read, so C.A.T could not be started.");
    if (step.act === "install") throw new Error("Install an agent first, such as Claude Code, then open C.A.T from the top bar.");
    if (step.act === "start") await start(h, step.again, step.lead, known);
  } catch (e) {
    notify({ title: `${LEAD} could not be opened`, body: e.message });
  } finally {
    opening = false;
  }
}

async function start(h, again, lead, known) {
  await refreshHarness(h.folder);
  const programs = await noteAgents(h.folder);
  const agent = agentFor(lead.key, known); // says so, naming the ones installed, when it is gone
  // Another agent than the last one starts fresh: the old conversation is not its own.
  const met = h.met || h.talked;
  if (h.agent !== lead.key) save({ agent: lead.key, talked: false, seen: false, met });
  const { argv, task } = leadTab({ agent: { key: agent.key, run: agent.run }, again, instructions: `${appHome()}/mods/meoworc/coordinator.md`, programs, waiting: (await unread(h.folder)).length > 0, windows: windowsTools() });
  const tab = { name: LEAD, folder: h.folder, argv, ...(task ? { task } : {}) };
  showPage("work");
  await saveCoordinator(await newLocalTab(tab));
}

/** Notes how the coordinator is doing and tells it about messages it missed. The top bar runs
 *  it, as the one part always on screen. */
export function followCoordinator(cx) {
  let mail = null, busy = false;
  cx.timer.every(5000, async () => {
    const h = harness();
    if (!h || busy || checking()) return;
    busy = true;
    try {
      const status = coordinator()?.status ?? null;
      const talked = h.talked || status === "working" || status === "done";
      if (status && (!h.seen || talked !== h.talked)) save({ seen: true, talked, ...(talked ? { met: true } : {}) });
      const step = mailStep(mail, { now: Date.now(), files: await unread(h.folder), status });
      mail = step.state;
      if (step.nudge) await nudge();
    } catch { /* the folder is away: the Inbox says so */ } finally { busy = false; }
  });
}
