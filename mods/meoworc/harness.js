import { appHome, checking, exec, home, knownAgents, panes, pickFolder, readTextFile, setShared, shared, spaces, watchFolder, window, writeTextFile } from "herdr";
import { DEFAULT_AGENT, parseCard, sendText } from "./cards-model.js";
import { agentsFile, agentsText, harnessChange } from "./setup-model.js";
import { makeActions } from "./actions.js";
import { approvalOf, prepared, reportPath } from "./investigation-model.js";
import { postComment, postPage } from "./jira.js";
import { pickedFolder, tidyPicked } from "./picked.js";
import { localSpace } from "./model.js";
import { postReply } from "./slack.js";
import { services } from "./services.js";
import { base, isFolder as folderAt, listFolder, obsidianList, openPath, parent, platformKind, preparePlatform, runShell, slash, windowsTools } from "./platform.js";
import { briefLine, briefName, BRIEF_REFUSED, plainLine } from "./brief-model.js";

const KEY = "meoworc.harness";
const script = () => slash(`${appHome()}/mods/meoworc/harness.sh`);

/** { folder, coordinator, seen, talked, agent, met } once set up, else null. Live: blocks that read it follow changes.
 *  `agent`: which agent C.A.T last ran; missing means claude (as in 1.0.0).
 *  `met`: C.A.T was talked to at least once; a 1.0.0 state with `talked` counts as met. Never cleared. */
export const harness = () => {
  const h = shared(KEY);
  if (typeof h?.folder !== "string") return null;
  return {
    folder: slash(h.folder), coordinator: h.coordinator ?? null, seen: h.seen === true, talked: h.talked === true,
    agent: typeof h.agent === "string" && h.agent ? h.agent : "claude", met: h.met === true || h.talked === true,
  };
};
export const save = (change) => setShared(KEY, { ...shared(KEY), ...change });

/** The person's choices of the setup: { lead?, worker?, jira?, slack?, closed? }. */
export const setup = () => {
  const s = shared("meoworc.setup");
  return s && typeof s === "object" && !Array.isArray(s) ? s : {};
};
/** The agent a worker gets when its plan names none: the chosen default, else 1.0.0's OpenCode. */
export const workerDefault = () => chosenWorker(setup());

export const chosenWorker = (saved) => (typeof saved?.worker === "string" && saved.worker ? saved.worker : DEFAULT_AGENT);

/** Whether the folder is still where it was. */
export const folderExists = async (folder) => (await readTextFile(`${slash(folder)}/.modern-bento`)) !== null;

async function sh(...args) {
  const r = await runShell([script(), ...args], { timeout: 10_000 });
  if (r.code !== 0) throw new Error(r.stderr.trim() || "The folder could not be changed.");
  return r.stdout.trim();
}

/** Makes the folder, or takes up one made earlier. Throws with a sentence for the person. */
export async function createHarness(vault, name) {
  const folder = slash(await sh("init", slash(vault), name.trim(), slash(pickedFolder())));
  const change = harnessChange(shared(KEY), folder);
  if (change) setShared(KEY, change); // the same folder keeps its coordinator, workers and talk state
  return folder;
}
/** Brings the scripts in the folder up to date. */
export function refreshHarness(folder) {
  const f = slash(folder);
  return createHarness(parent(f), base(f));
}
/** Remembers the coordinator's terminal, here and for the workers' report.sh. */
export async function saveCoordinator(terminal) {
  save({ coordinator: terminal, seen: false });
  await sh("coordinator", slash(harness().folder), terminal);
}

/** The messages that wait for the coordinator. */
export async function unread(folder) {
  const out = await listFolder(`${slash(folder)}/Inbox/Reports`);
  return out.split("\n").filter((n) => n.endsWith(".md"));
}

/** Keeps a message for the coordinator. Named as report.sh does, so they are read in order. */
export function leave(folder, message) {
  const name = (Date.now() / 1000).toFixed(3).replace(".", "-");
  return writeTextFile(`${inbox(folder)}/Reports/${name}.md`, `${message}\n`, null);
}

/** Tells the coordinator to read them. It may take a minute: hc waits while the person is typing there. */
export async function nudge() {
  const h = harness();
  if (h?.coordinator) await runShell([slash(`${h.folder}/tell.sh`), h.coordinator, "Run sh unread.sh: a message is waiting."], { timeout: 200_000 }).catch(() => {});
}

/** Lists the installed agents where the coordinator can read them. Gives the commands of all known ones. */
export async function noteAgents(folder) {
  const path = agentsFile(slash(folder)); // refuses an empty or relative folder, so nothing is written to "/.agents"
  const known = await knownAgents().catch(() => []);
  const text = agentsText(workerDefault(), known);
  const before = await readTextFile(path);
  if (before !== text) await writeTextFile(path, text, before);
  return known.map((a) => a.run[0]);
}

/** On Windows the first message goes through PowerShell, and through cmd.exe for an npm agent: it is
 *  written to a file in the picked folder (private, removed after 7 days), and the tab gets one plain line. */
async function withBrief(tab) {
  if (platformKind() !== "windows" || !tab.task) return tab;
  const path = `${pickedFolder()}/${briefName(Date.now(), Math.random().toString(36).slice(2))}`;
  const line = briefLine(path);
  if (!plainLine(line)) throw new Error(BRIEF_REFUSED); // a folder with &, %, ^ or a quote: nothing is written
  await tidyPicked(); // makes the folder private before the first file is made in it
  await writeTextFile(path, `${tab.task}\n`, await readTextFile(path));
  return { ...tab, task: line };
}

/** Opens a tab on this computer and gives its terminal. Through the command, because run() does not say which it made. */
export async function newLocalTab(tab) {
  const ready = await withBrief(tab);
  const space = localSpace(spaces());
  // A plan's folder is on this computer: with saved machines (or a space on another one shown) an empty
  // machine keeps a new space here; Herdr's own New space button runs run("space.new") instead (sidebar.js).
  const [action, where] = space ? ["tab.new", { space }] : ["space.new", { machine: "" }];
  return JSON.parse(await command("herdr-app", ["do", action, JSON.stringify({ ...ready, ...where })])).terminal;
}

const archiveCard = (folder, card) => sh("archive", slash(folder), card);

/** The vaults Obsidian knows on this computer, or none. */
export async function obsidianVaults() {
  try {
    const { vaults } = JSON.parse(await readTextFile(obsidianList(home())));
    return Object.values(vaults).map((v) => v.path).filter((p) => typeof p === "string").map(slash);
  } catch { return []; }
}

export async function pickVault() {
  const folder = await pickFolder({ prompt: "Use this folder" });
  return folder ? slash(folder) : null;
}

const inbox = (folder) => `${slash(folder)}/Inbox`;

/** The cards in the folder, kept fresh while a view shows them. `shown`: whether its part is on screen
 *  now; when it is not, the timer and the folder changes ask nothing (a hidden card stops polling). */
export class Cards {
  constructor(cx, { shown = () => true } = {}) {
    this.list = [];
    this.kept = 0; // messages the coordinator has not read
    this.state = "loading"; // or "unset", "missing", "ready"
    this.shown = shown;
    cx.timer.every(10_000, (cx) => { if (this.folder && this.shown()) this.reload(cx); }); // a renamed vault sends no change
  }

  /** Call from render. */
  watch(cx) {
    const folder = harness()?.folder ?? null;
    if (folder === this.folder || checking()) return;
    this.folder = folder;
    this.list = [];
    this.state = folder ? "loading" : "unset";
    if (!folder) return;
    cx.spawn(async (cx) => {
      while (this.folder === folder) {
        if (this.shown()) await this.reload(cx);
        try { await watchFolder(inbox(folder)); } catch { await new Promise((done) => cx.timer.after(5000, done)); }
      }
    });
  }

  async reload(cx) {
    const { folder } = this;
    let state = "missing", list = [], kept = 0;
    if (await folderExists(folder)) {
      state = "ready";
      kept = (await unread(folder).catch(() => [])).length;
      const out = await listFolder(inbox(folder));
      const names = out.split("\n").filter((n) => n.endsWith(".md") && !n.startsWith(".")).slice(0, 200);
      list = (await Promise.all(names.map(async (name) => {
        const text = await readTextFile(`${inbox(folder)}/${name}`).catch(() => "");
        return text === null ? null : { ...parseCard(name, text, workerDefault()), text };
      }))).filter(Boolean);
    }
    if (folder !== this.folder) return;
    const same = state === this.state && kept === this.kept && list.length === this.list.length && list.every((c, i) => c.name === this.list[i].name && c.text === this.list[i].text);
    if (same) return;
    this.state = state;
    this.kept = kept;
    this.list = list;
    cx.notify();
  }
}

async function command(program, args) {
  const r = await exec(program, args, { timeout: 20_000 });
  if (r.code !== 0) throw new Error(r.stderr.trim() || `${program} did not work.`);
  return r.stdout;
}

/** Workers opened from plans that still run something, and places taken for ones about to open.
 *  New ones count before their program shows. */
function running(now) {
  const busy = new Set(panes().filter((p) => p.terminal && !p.program?.shell).map((p) => p.terminal));
  return (shared(KEY)?.workers ?? []).filter((w) => busy.has(w.terminal) || now - w.at < (w.place ? 150_000 : 60_000));
}

const RCA_KEY = "meoworc.investigations"; // see investigations.js
const investigations = () => (Array.isArray(shared(RCA_KEY)) ? shared(RCA_KEY) : []);

/** Makes the Confluence page of an investigation, and shows it. */
async function makePage(card) {
  const a = approvalOf(card, investigations());
  if (a?.output !== "confluence") return { ok: false, sure: true, detail: "This is not known as an investigation for Confluence any more." };
  const r = await postPage(a.space, `RCA: ${a.kind === "thread" ? card.title : a.key}`, reportPath(harness().folder, a));
  if (r.ok && r.url) openFile(r.url);
  return r;
}

/** What the Inbox's buttons do, for real. */
export function cardActions() {
  const { folder } = harness();
  return makeActions({
    folder, now: Date.now, worker: () => workerDefault(), services: () => services(),
    running: () => running(Date.now()).length,
    read: (name) => readTextFile(`${inbox(folder)}/${name}`),
    write: (name, text, expected) => writeTextFile(`${inbox(folder)}/${name}`, text, expected),
    agents: () => knownAgents(),
    refresh: () => refreshHarness(folder),
    isFolder: (path) => folderAt(slash(path)),
    /** Takes places under the limit. Gives a function that frees those not used. */
    reserve: (n) => {
      const at = Date.now(), place = `${at}-${Math.random()}`;
      save({ workers: [...running(at), ...Array.from({ length: n }, () => ({ place, at }))] });
      return Object.assign(() => save({ workers: running(Date.now()).filter((w) => w.place !== place) }), { place });
    },
    windows: async () => { await preparePlatform(); return windowsTools(); }, // the shell is named, so look for it first
    newTab: async (tab, { place }) => {
      const terminal = await newLocalTab(tab);
      const list = running(Date.now()), taken = list.findIndex((w) => w.place === place);
      save({ workers: [...list.filter((_w, i) => i !== taken), { terminal, at: Date.now() }] });
      return terminal;
    },
    prepare: (card) => prepared(card, investigations(), folder, Date.now()),
    started: (card) => { if (card.workers[0]?.writes) setShared(RCA_KEY, investigations().map((a) => (a.id === card.investigation ? { ...a, started: Date.now(), problem: null, words: "" } : a))); },
    post: (card) => (card.kind === "done" ? makePage(card) : card.kind === "comment" ? postComment(card.ticket, sendText(card)) : postReply(card.thread, sendText(card))),
    nudge: () => { nudge(); },
    leave: (message) => leave(folder, message),
    archive: (name) => archiveCard(folder, name),
  });
}

/** The text of one summary, or null. */
export const summaryText = (file) => readTextFile(`${inbox(harness().folder)}/Summaries/${file}`).catch(() => null);

/** Opens a note in whatever shows Markdown. */
export const openFile = (path) => openPath(slash(path));
export const openCard = (name) => openFile(`${inbox(harness().folder)}/${name}`);
