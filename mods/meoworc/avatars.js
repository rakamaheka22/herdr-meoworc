// The person's own worker photos: choosing files, checking and copying them through avatars.py, saving the
// list in Herdr's shared state ("meoworc.avatars") and tidying our own copies in <app home>/data/meoworc/avatars.
// The careful way of sounds.js: our copy first, state second; a copy that was there before is not deleted; old
// copies of ours are swept only after a successful Save, from the list just saved; the person's files are only
// ever read.
import { appHome, pickFiles, setShared, shared } from "herdr";
import { runPython, slash } from "./platform.js";
import { baseName } from "./sounds-model.js";
import {
  COPY_ERROR, FULL_LIST, MAX_PHOTOS, READ_ERROR, avatarsFolder, ownIn, photoProblem, photosFrom, stateFrom,
} from "./avatar-model.js";

const script = () => slash(`${appHome()}/mods/meoworc/avatars.py`);

/** Runs one avatars.py command; its stdout is JSON. */
async function helper(...args) {
  const r = await runPython([script(), ...args.map((a) => slash(a))], { timeout: 30_000 });
  return JSON.parse(r.stdout);
}

/** The photos workers may get now: the person's saved list, or the original ten. */
export const savedPhotos = () => photosFrom(shared("meoworc.avatars"));
const folder = () => avatarsFolder(appHome());

/** Deletes our own copies that are not in `keep` (own names only; shipped photos and the person's files are never
 *  touched). After a successful Save that is the new list; after Cancel, or a Save that failed, the saved list. */
export async function sweepAvatars(keep) {
  try { await helper("prune", folder(), ...ownIn(keep)); } catch { /* the folder is away: copies stay */ }
}

/** Opens the file picker for any number of photos. Each is checked by its content (avatars.py: JPG or PNG,
 *  square, 128 to 1024 px, at most 500 KB); a good one is copied under a name from its hash with its metadata
 *  removed, once however often it was picked. A file that breaks the rule is refused with its name and the
 *  reason, and the others are still taken. `existing` is the draft list so far. */
export async function choosePhotos(existing = []) {
  let picked;
  try { picked = await pickFiles({ prompt: "Choose worker photos", multiple: true }); } catch { return { added: [], errors: [READ_ERROR] }; }
  if (!picked || !picked.length) return { cancelled: true, added: [], errors: [] };
  const list = existing.slice(), added = [], errors = [];
  for (const path of picked) {
    if (list.length >= MAX_PHOTOS) { errors.push(FULL_LIST); break; }
    let res;
    try { res = await helper("add", path, folder()); } catch { res = { ok: false, problem: "copy_failed" }; }
    if (!res?.ok) { errors.push(photoProblem(baseName(path), res)); continue; }
    if (!list.includes(res.file)) { list.push(res.file); added.push(res.file); }
  }
  return { added, errors };
}

/** Saves the worker photo list in shared state, then sweeps our own copies the new list no longer uses. A failed
 *  Save changes nothing: the old list stays and only copies that are in no saved list are tidied away. */
export async function saveAvatars(photos) {
  const list = stateFrom(photos).photos;
  if (!list.length) return { ok: false, error: COPY_ERROR };
  try { setShared("meoworc.avatars", { photos: list }); } catch { return { ok: false, error: COPY_ERROR }; }
  await sweepAvatars(list);
  return { ok: true, photos: list };
}

/** Cancels a draft: the saved list stays as it was, and copies made for the draft that are in no saved list go. */
export const dropDraftCopies = () => sweepAvatars(savedPhotos());
