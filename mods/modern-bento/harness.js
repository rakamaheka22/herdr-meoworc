import { appHome, checking, exec, home, panes, pickFolder, readTextFile, setShared, shared, watchFolder, window, writeTextFile } from "herdr";
import { parseCard } from "./cards-model.js";
import { makeActions } from "./actions.js";

const KEY = "modern-bento.harness";
const script = () => `${appHome()}/mods/modern-bento/harness.sh`;

/** { folder, coordinator, startedAt } once set up, else null. Live: blocks that read it follow changes. */
export const harness = () => {
  const h = shared(KEY);
  return typeof h?.folder === "string" ? { folder: h.folder, coordinator: h.coordinator ?? null, startedAt: h.startedAt ?? null } : null;
};
const save = (change) => setShared(KEY, { ...shared(KEY), ...change });

/** Whether the folder is still where it was. */
export const folderExists = async (folder) => (await readTextFile(`${folder}/.modern-bento`)) !== null;

async function sh(...args) {
  const r = await exec("sh", [script(), ...args], { timeout: 10_000 });
  if (r.code !== 0) throw new Error(r.stderr.trim() || "The folder could not be changed.");
  return r.stdout.trim();
}

/** Makes the folder, or takes up one made earlier. Throws with a sentence for the person. */
export async function createHarness(vault, name) {
  const folder = await sh("init", vault, name.trim());
  if (harness()?.folder !== folder) setShared(KEY, { folder });
}
/** Remembers the coordinator's terminal, here and for the workers' report.sh. */
export async function saveCoordinator(terminal) {
  save({ coordinator: terminal, startedAt: Date.now() });
  await sh("coordinator", harness().folder, terminal);
}

/** How many messages wait for the coordinator. */
export async function unreadCount(folder) {
  const r = await exec("ls", ["-1", `${folder}/Inbox/Reports`]);
  return r.stdout.split("\n").filter((n) => n.endsWith(".md")).length;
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

/** The cards in the folder, kept fresh while a view shows them. */
export class Cards {
  constructor(cx) {
    this.list = [];
    this.state = "loading"; // or "unset", "missing", "ready"
    cx.timer.every(10_000, (cx) => { if (this.folder) this.reload(cx); }); // a renamed vault sends no change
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
        await this.reload(cx);
        try { await watchFolder(inbox(folder)); } catch { await new Promise((done) => cx.timer.after(5000, done)); }
      }
    });
  }

  async reload(cx) {
    const { folder } = this;
    let state = "missing", list = [];
    if (await folderExists(folder)) {
      state = "ready";
      const r = await exec("ls", ["-1", inbox(folder)]).catch(() => null);
      const names = (r?.stdout ?? "").split("\n").filter((n) => n.endsWith(".md") && !n.startsWith(".")).slice(0, 200);
      list = (await Promise.all(names.map(async (name) => {
        const text = await readTextFile(`${inbox(folder)}/${name}`).catch(() => "");
        return text === null ? null : { ...parseCard(name, text), text };
      }))).filter(Boolean);
    }
    if (folder !== this.folder) return;
    const same = state === this.state && list.length === this.list.length && list.every((c, i) => c.name === this.list[i].name && c.text === this.list[i].text);
    if (same) return;
    this.state = state;
    this.list = list;
    cx.notify();
  }
}

async function command(program, args) {
  const r = await exec(program, args, { timeout: 20_000 });
  if (r.code !== 0) throw new Error(r.stderr.trim() || `${program} did not work.`);
  return r.stdout;
}

/** Workers opened from plans that still run something. New ones count before their program shows. */
function running(now) {
  const busy = new Set(panes().filter((p) => p.terminal && !p.program?.shell).map((p) => p.terminal));
  return (shared(KEY)?.workers ?? []).filter((w) => busy.has(w.terminal) || now - w.at < 60_000);
}

/** What the Inbox's buttons do, for real. */
export function cardActions() {
  const { folder } = harness();
  return makeActions({
    folder, now: Date.now,
    running: () => running(Date.now()).length,
    read: (name) => readTextFile(`${inbox(folder)}/${name}`),
    write: (name, text, expected) => writeTextFile(`${inbox(folder)}/${name}`, text, expected),
    isFolder: async (path) => (await exec("test", ["-d", path])).code === 0,
    // Through the command, because run() does not say which terminal it made.
    newTab: async (tab) => {
      const { terminal } = JSON.parse(await command("herdr-app", ["do", "tab.new", JSON.stringify(tab)]));
      save({ workers: [...running(Date.now()), { terminal, at: Date.now() }] });
      return terminal;
    },
    send: async (message) => {
      const to = harness().coordinator;
      if (!to) throw new Error("The coordinator is not running.");
      await command("sh", [`${folder}/tell.sh`, to, message]);
    },
    leave: (message) => { // named as report.sh does, so they are read in order
      const name = (Date.now() / 1000).toFixed(3).replace(".", "-");
      return writeTextFile(`${inbox(folder)}/Reports/${name}.md`, `${message}\n`, null);
    },
    archive: (name) => archiveCard(folder, name),
  });
}

/** Opens a card's file in whatever shows Markdown. */
export const openCard = (name) =>
  exec(window()?.platform === "macos" ? "open" : "xdg-open", [`${inbox(harness().folder)}/${name}`]).catch(() => {});
