// The one ticket or thread the person picked, saved where the agents can read it.
import { appHome, readTextFile, writeTextFile } from "herdr";
import { runShell, slash } from "./platform.js";

export const pickedFolder = () => slash(`${appHome()}/data/meoworc/picked`);

/** Makes the folder and removes entries older than 7 days. */
export async function tidyPicked() {
  const r = await runShell([slash(`${appHome()}/mods/meoworc/harness.sh`), "tidy", pickedFolder()], { timeout: 10_000 });
  if (r.code !== 0) throw new Error(r.stderr.trim() || "The entry could not be saved.");
}

/** Saves a text under a name and gives the name. A newer one replaces it. */
export async function savePicked(name, text) {
  await tidyPicked();
  const path = `${pickedFolder()}/${name}.md`;
  await writeTextFile(path, `${text}\n`, await readTextFile(path));
  return name;
}
