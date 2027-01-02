// Running our small Python helpers (sounds.py, avatars.py) and sweeping our own copies in a folder. Both
// helpers follow the same careful way: copy first, state second; a copy that was there before is not deleted;
// old copies of ours are swept only after a successful Save, from the list just saved. The checking of what a
// file is stays in each helper.
import { appHome } from "herdr";
import { runPython, slash } from "./platform.js";

/** Runs a helper script in the mod's folder with an argument list (a path is always an argument); its stdout
 *  is JSON. Nothing leaves the computer. */
export async function runHelper(script, ...args) {
  const r = await runPython([slash(`${appHome()}/mods/meoworc/${script}`), ...args.map((a) => slash(a))], { timeout: 30_000 });
  return JSON.parse(r.stdout);
}

/** Deletes our own copies in `folder` that are not in `keep`, through the helper's prune. A folder that is
 *  away leaves the copies as they are. */
export async function sweepCopies(script, folder, keep) {
  try { await runHelper(script, "prune", folder, ...keep); } catch { /* the folder is away: copies stay */ }
}
