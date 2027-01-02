// The worker photos: the original ten and the person's own, and what Appearance saves of them (shared state
// "meoworc.avatars" = { photos: [...] }). Pure, so Node can test it. Checking a picture and copying it with its
// metadata removed are done by avatars.py, the way sounds.py does for the sounds.
import { ORIGINAL_PHOTOS } from "./names.js";

export const MAX_PHOTOS = 30, MIN_PX = 128, MAX_PX = 1024, MAX_BYTES = 500 * 1024;

/** The rule, in one line under the row in Appearance. */
export const PHOTO_RULE = "JPG or PNG, square, 128 to 1024 px, at most 500 KB.";
/** Said beside the row: another list can hand a worker another photo. */
export const PHOTO_NOTE = "Workers may get a different photo after a change.";
/** The reason the last photo has no remove button. */
export const KEEP_ONE = "At least one photo stays.";
export const FULL_LIST = `The list has ${MAX_PHOTOS} photos; the most is ${MAX_PHOTOS}.`;
export const READ_ERROR = "That file could not be read. Check it and choose it again.";
export const COPY_ERROR = "The photo could not be copied to the app's folder. Check the folder and try again.";
export const SAVE_ERROR = "The photos could not be saved. Check the app's folder and try again.";

/** The person's own copies: `<app home>/data/meoworc/avatars`, named from their content. */
export const avatarsFolder = (appHome) => `${String(appHome ?? "").replace(/[\\/]+$/, "")}/data/meoworc/avatars`;
/** Our name for a copy: the first 16 hex of the SHA-256 of the stripped copy, and its kind. */
export const ownName = (hash, kind) => `meoworc-avatar-${hash}.${kind === "png" ? "png" : "jpg"}`;
export const OWN_NAME = /^meoworc-avatar-[0-9a-f]{16}\.(?:jpg|png)$/;
export const isOwnPhoto = (photo) => typeof photo === "string" && OWN_NAME.test(photo);
export const isBuiltinPhoto = (photo) => ORIGINAL_PHOTOS.includes(photo);

/** The picture path, relative to the app's folder, for image(): a shipped photo in the mod, an own copy under
 *  the app's data folder, or C.A.T's cat.jpg. */
export function photoPath(photo) {
  if (photo === "cat") return "mods/meoworc/icons/avatars/cat.jpg";
  if (isOwnPhoto(photo)) return `data/meoworc/avatars/${photo}`;
  return `mods/meoworc/icons/avatars/${photo}.jpg`;
}

/** The list from shared state `meoworc.avatars`: its valid photos, in order, once each; the original ten when
 *  nothing usable is saved (a missing or odd value, or an empty list). */
export function photosFrom(raw) {
  const list = raw && typeof raw === "object" && Array.isArray(raw.photos) ? raw.photos : null;
  if (!list) return ORIGINAL_PHOTOS.slice();
  const out = [];
  for (const p of list) if ((isBuiltinPhoto(p) || isOwnPhoto(p)) && !out.includes(p)) out.push(p);
  return out.length ? out : ORIGINAL_PHOTOS.slice();
}

/** What is saved for a list: only the photos that can be shown. */
export const stateFrom = (photos) => ({ photos: (photos ?? []).filter((p) => isBuiltinPhoto(p) || isOwnPhoto(p)) });

/** The names of the person's own copies in a list (the ones a sweep keeps). */
export const ownIn = (photos) => (photos ?? []).filter(isOwnPhoto);

/** The sentence for a refused photo: its name and the reason in plain words, from the helper's answer. */
export function photoProblem(name, res) {
  const why = res?.problem;
  if (why === "too_big") return `${name} is larger than 500 KB; the most is 500 KB.`;
  if (why === "not_image") return `${name} is not a JPG or PNG.`;
  if (why === "cut") return `${name} is cut off or damaged; choose a whole picture.`;
  if (why === "animated_png") return `${name} is an animated PNG; choose a still picture.`;
  if (why === "cmyk") return `${name} is a CMYK JPEG; choose an RGB picture.`;
  if (why === "exif_turned") return `${name} is turned by its EXIF orientation; rotate it and choose it again.`;
  const size = Number.isFinite(res?.width) && Number.isFinite(res?.height) ? `${res.width} x ${res.height} px` : null;
  if (why === "not_square") return `${name} is ${size ?? "not square"}; it must be square.`;
  if (why === "too_small") return `${name} is ${size}; the least is ${MIN_PX}.`;
  if (why === "too_big_px") return `${name} is ${size}; the most is ${MAX_PX}.`;
  if (why === "copy_failed") return COPY_ERROR;
  return READ_ERROR;
}
