import { agents, appHome, exec, notify, panes, run, spaces } from "herdr";
import { coordinatorArgs } from "./coordinator-args.js";
import { createHarness, folderExists, harness, saveCoordinator, unreadCount } from "./harness.js";
import { openSetup } from "./setup.js";
import { showPage } from "./ui.js";

const STARTING = 15_000; // ms an agent may take before it reports a status

/** The running coordinator as an agent, or null. */
export const coordinator = () => agents().find((a) => a.address === harness()?.coordinator) ?? null;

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
    const young = Date.now() - (h.startedAt ?? 0) < STARTING;
    if (coordinator() || (pane && young && !pane.program?.shell)) {
      showPage("work");
      return run("pane.focus", { terminal: h.coordinator });
    }
    await start(h, young);
  } catch (e) {
    notify({ title: "The coordinator could not be opened", body: e.message });
  } finally {
    opening = false;
  }
}

/** `failed`: the last start ended at once, as `--continue` does without an earlier conversation. */
async function start(h, failed) {
  const cut = h.folder.lastIndexOf("/");
  await createHarness(h.folder.slice(0, cut), h.folder.slice(cut + 1)); // brings its scripts up to date
  const again = Boolean(h.startedAt) && !failed;
  const tab = {
    name: "Coordinator", folder: h.folder,
    argv: coordinatorArgs({ again, instructions: `${appHome()}/mods/modern-bento/coordinator.md` }),
    ...((await unreadCount(h.folder)) > 0 ? { task: "Run sh unread.sh and carry on from there." } : {}),
  };
  showPage("work");
  const r = await exec("herdr-app", ["do", spaces().length ? "tab.new" : "space.new", JSON.stringify(tab)], { timeout: 20_000 });
  if (r.code !== 0) throw new Error(r.stderr.trim() || "Herdr could not open a tab.");
  await saveCoordinator(JSON.parse(r.stdout).terminal);
}
