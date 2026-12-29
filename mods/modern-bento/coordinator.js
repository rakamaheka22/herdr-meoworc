import { agents, appHome, checking, notify, panes, run } from "herdr";
import { coordinatorArgs } from "./coordinator-args.js";
import { createHarness, folderExists, harness, leave, newLocalTab, noteAgents, nudge, save, saveCoordinator, unread } from "./harness.js";
import { coordinatorPlan, mailStep } from "./model.js";
import { openSetup } from "./setup.js";
import { showPage } from "./ui.js";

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
    const plan = coordinatorPlan(h, pane ? { shell: pane.program?.shell === true } : null);
    if (plan.show || coordinator()) {
      showPage("work");
      return run("pane.focus", { terminal: h.coordinator });
    }
    await start(h, plan.again);
  } catch (e) {
    notify({ title: "The coordinator could not be opened", body: e.message });
  } finally {
    opening = false;
  }
}

async function start(h, again) {
  const cut = h.folder.lastIndexOf("/");
  await createHarness(h.folder.slice(0, cut), h.folder.slice(cut + 1)); // brings its scripts up to date
  const tab = {
    name: "Coordinator", folder: h.folder,
    argv: coordinatorArgs({ again, programs: await noteAgents(h.folder), instructions: `${appHome()}/mods/modern-bento/coordinator.md` }),
    ...((await unread(h.folder)).length ? { task: "Run sh unread.sh and carry on from there." } : {}),
  };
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
      if (status && (!h.seen || talked !== h.talked)) save({ seen: true, talked });
      const step = mailStep(mail, { now: Date.now(), files: await unread(h.folder), status });
      mail = step.state;
      if (step.nudge) await nudge();
    } catch { /* the folder is away: the Inbox says so */ } finally { busy = false; }
  });
}
