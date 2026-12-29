import { appHome, exec, home, pickFolder, readTextFile, setShared, shared, window } from "herdr";

const KEY = "modern-bento.harness";
const script = () => `${appHome()}/mods/modern-bento/harness.sh`;

/** { folder, coordinator } once set up, else null. Live: blocks that read it follow changes. */
export const harness = () => {
  const h = shared(KEY);
  return typeof h?.folder === "string" ? { folder: h.folder, coordinator: h.coordinator ?? null } : null;
};
export const saveHarness = (change) => setShared(KEY, { ...harness(), ...change });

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
  setShared(KEY, { folder, coordinator: harness()?.folder === folder ? harness().coordinator : null });
}
export const archiveCard = (folder, card) => sh("archive", folder, card);

/** The vaults Obsidian knows on this computer, or none. */
export async function obsidianVaults() {
  const base = window()?.platform === "macos" ? `${home()}/Library/Application Support` : `${home()}/.config`;
  try {
    const { vaults } = JSON.parse(await readTextFile(`${base}/obsidian/obsidian.json`));
    return Object.values(vaults).map((v) => v.path).filter((p) => typeof p === "string");
  } catch { return []; }
}

export const pickVault = () => pickFolder({ prompt: "Use this folder" });
