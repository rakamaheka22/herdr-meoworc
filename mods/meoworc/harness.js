import { appHome, checking, exec, home, knownAgents, panes, pickFolder, readTextFile, setShared, shared, spaces, watchFolder, window, writeTextFile } from "herdr";
import { DEFAULT_AGENT, parseCard, sendText } from "./cards-model.js";
import { agentsFile, agentsText, harnessChange } from "./setup-model.js";
import { makeActions } from "./actions.js";
import { approvalOf, prepared, reportPath } from "./investigation-model.js";
import { postComment, postPage } from "./jira.js";
import { pickedFolder } from "./picked.js";
import { localSpace } from "./model.js";
import { postReply } from "./slack.js";
import { services } from "./services.js";

const KEY = "meoworc.harness";
const script = () => `${appHome()}/mods/meoworc/harness.sh`;

/** { folder, coordinator, seen, talked, agent, met } once set up, else null. Live: blocks that read it follow changes.
 *  `agent`: which agent C.A.T last ran; missing means claude (as in 1.0.0).
 *  `met`: C.A.T was talked to at least once; a 1.0.0 state with `talked` counts as met. Never cleared. */
export const harness = () => {
  const h = shared(KEY);
  if (typeof h?.folder !== "string") return null;
  return {
    folder: h.folder, coordinator: h.coordinator ?? null, seen: h.seen === true, talked: h.talked === true,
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
export const folderExists = async (folder) => (await readTextFile(`${folder}/.modern-bento`)) !== null;

async function sh(...args) {
  const r = await exec("sh", [script(), ...args], { timeout: 10_000 });
  if (r.code !== 0) throw new Error(r.stderr.trim() || "The folder could not be changed.");
  return r.stdout.trim();
}

/** Makes the folder, or takes up one made earlier. Throws with a sentence for the person. */
export async function createHarness(vault, name) {
  const folder = await sh("init", vault, name.trim(), pickedFolder());
  const change = harnessChange(shared(KEY), folder);
  if (change) setShared(KEY, change); // the same folder keeps its coordinator, workers and talk state
  return folder;
}
/** Brings the scripts in the folder up to date. */
export function refreshHarness(folder) {
  const cut = folder.lastIndexOf("/");
  return createHarness(folder.slice(0, cut), folder.slice(cut + 1));
}
/** Remembers the coordinator's terminal, here and for the workers' report.sh. */
export async function saveCoordinator(terminal) {
  save({ coordinator: terminal, seen: false });
  await sh("coordinator", harness().folder, terminal);
}

/** The messages that wait for the coordinator. */
export async function unread(folder) {
  const r = await exec("ls", ["-1", `${folder}/Inbox/Reports`]);
  return r.stdout.split("\n").filter((n) => n.endsWith(".md"));
}

/** Keeps a message for the coordinator. Named as report.sh does, so they are read in order. */
export function leave(folder, message) {
  const name = (Date.now() / 1000).toFixed(3).replace(".", "-");
  return writeTextFile(`${inbox(folder)}/Reports/${name}.md`, `${message}\n`, null);
}

/** Tells the coordinator to read them. It may take a minute: hc waits while the person is typing there. */
export async function nudge() {
  const h = harness();
  if (h?.coordinator) await exec("sh", [`${h.folder}/tell.sh`, h.coordinator, "Run sh unread.sh: a message is waiting."], { timeout: 200_000 }).catch(() => {});
}

/** Lists the installed agents where the coordinator can read them. Gives the commands of all known ones. */
export async function noteAgents(folder) {
  const path = agentsFile(folder); // refuses an empty or relative folder, so nothing is written to "/.agents"
  const known = await knownAgents().catch(() => []);
  const text = agentsText(workerDefault(), known);
  const before = await readTextFile(path);
  if (before !== text) await writeTextFile(path, text, before);
  return known.map((a) => a.run[0]);
}

/** Opens a tab on this computer and gives its terminal. Through the command, because run() does not say which it made. */
export async function newLocalTab(tab) {
  const space = localSpace(spaces());
  const [action, where] = space ? ["tab.new", { space }] : ["space.new", { machine: "" }];
  return JSON.parse(await command("herdr-app", ["do", action, JSON.stringify({ ...tab, ...where })])).terminal;
}

const archiveCard = (folder, card) => sh("archive", folder, card);

/** The vaults Obsidian knows on this computer, or none. */
export async function obsidianVaults() {
  const base = window()?.platform === "macos" ? `${home()}/Library/Application Support` : `${home()}/.config`;
  try {
    const { vaults } = JSON.parse(await readTextFile(`${base}/obsidian/obsidian.json`));
    return Object.values(vaults).map((v) => v.path).filter((p) => typeof p === "string");
  } catch { return []; }
}

export const pickVault = () => pickFolder({ prompt: "Use this folder" });

const inbox = (folder) => `${folder}/Inbox`;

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
      const r = await exec("ls", ["-1", inbox(folder)]).catch(() => null);
      const names = (r?.stdout ?? "").split("\n").filter((n) => n.endsWith(".md") && !n.startsWith(".")).slice(0, 200);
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
    isFolder: async (path) => (await exec("test", ["-d", path])).code === 0,
    /** Takes places under the limit. Gives a function that frees those not used. */
    reserve: (n) => {
      const at = Date.now(), place = `${at}-${Math.random()}`;
      save({ workers: [...running(at), ...Array.from({ length: n }, () => ({ place, at }))] });
      return Object.assign(() => save({ workers: running(Date.now()).filter((w) => w.place !== place) }), { place });
    },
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
export const openFile = (path) => exec(window()?.platform === "macos" ? "open" : "xdg-open", [path]).catch(() => {});
export const openCard = (name) => openFile(`${inbox(harness().folder)}/${name}`);
