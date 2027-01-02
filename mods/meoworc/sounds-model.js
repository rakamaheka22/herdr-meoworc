// Paths and words for the sounds in Appearance. What a file is (MP3, at most 5 MB) and copying it are done by
// sounds.py, a small helper the way keys.py is run: it reads and writes the files the person chooses and the
// app's sounds folder as a normal program, outside the mod's own file limits, on Windows too. Pure, so Node can test it.

/** The two sounds Herdr plays, their settings key, and the name our copy takes. */
export const SOUND_ROLES = [["blocked", "Needs you", "needs-you"], ["done", "Done", "done"]];

export const NOT_MP3 = "That file is not an MP3. Choose an MP3 file.";
export const TOO_BIG = "That file is larger than 5 MB. Choose an MP3 under 5 MB.";
export const READ_ERROR = "That file could not be read. Check it and choose it again.";
export const COPY_ERROR = "The sound could not be copied to the app's folder. Check the folder and try again.";
export const SAVE_ERROR = "The sound could not be saved. Check settings.json and the app's folder and try again.";
export const PLAY_ERROR = "That sound could not be played.";
export const MISSING_NOTE = "This file is missing."; // the row says so and offers Original

/** The sentence for a problem sounds.py reports. */
export function problemSentence(problem) {
  if (problem === "too_big") return TOO_BIG;
  if (problem === "not_mp3") return NOT_MP3;
  if (problem === "copy_failed") return COPY_ERROR;
  return READ_ERROR;
}

/** The app's sounds folder: where our own copies of chosen sounds live. */
export const soundFolder = (appHome) => `${String(appHome ?? "").replace(/[\\/]+$/, "")}/sounds`;

/** The file's own name, for mac, linux and Windows paths alike. */
export const baseName = (path) => String(path ?? "").split(/[\\/]/).filter(Boolean).pop() ?? "";

/** A saved `sounds.*` value as a full path: absolute stays as written (also C:\ and \\server\...), else it
 *  sits in the app's folder, as Herdr reads it. */
export function resolveSound(appHome, saved) {
  const s = String(saved ?? "");
  if (/^[\\/]/.test(s) || /^[A-Za-z]:[\\/]/.test(s)) return s;
  const home = String(appHome ?? "").replace(/[\\/]+$/, "");
  return `${home}/${s.replace(/^\.?[\\/]+/, "")}`;
}

/** The path relative to the app's folder (`/`-separated), or null when it is outside it. Windows paths are
 *  compared without case; elsewhere case counts. */
export function relativeToHome(appHome, full) {
  const rawHome = String(appHome ?? "").replace(/[\\/]+$/, "");
  const home = rawHome.replaceAll("\\", "/");
  const f = String(full ?? "").replaceAll("\\", "/");
  if (!home || f.length <= home.length || f[home.length] !== "/") return null;
  const windows = /^[A-Za-z]:/.test(home) || rawHome.includes("\\");
  const head = f.slice(0, home.length);
  if (windows ? head.toLowerCase() !== home.toLowerCase() : head !== home) return null;
  return f.slice(home.length + 1);
}
