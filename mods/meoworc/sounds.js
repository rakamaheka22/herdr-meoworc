// Herdr's attention sounds (settings.json `sounds.blocked` and `sounds.done`): reading what is saved, choosing
// and playing one, and saving through settings-file.js and sounds.py. Herdr plays the sounds itself; we only
// set what it plays. The mod's own file access is sandboxed, so the checking and copying is done by the small
// Python helper sounds.py (run like keys.py, a path always an argument), on Windows too.
import { appHome, checking, pickFiles, playSound, readTextFile, writeTextFile } from "herdr";
import { runPython, slash } from "./platform.js";
import { editSounds } from "./settings-file.js";
import {
  READ_ERROR, SAVE_ERROR, baseName, problemSentence, relativeToHome, resolveSound, soundFolder,
} from "./sounds-model.js";

const ROLES = ["blocked", "done"];
const settingsPath = () => `${appHome()}/settings.json`;
const script = () => slash(`${appHome()}/mods/meoworc/sounds.py`);

/** Runs one sounds.py command; its stdout is JSON. */
async function helper(...args) {
  const r = await runPython([script(), ...args.map((a) => slash(a))], { timeout: 30_000 });
  return JSON.parse(r.stdout);
}

/** The sounds keys from settings.json text: each a string or null, and whether sounds are on (enabled !== false). */
function parseSounds(text) {
  let parsed = null;
  try { parsed = JSON.parse(String(text ?? "")); } catch { parsed = null; }
  const sounds = parsed && typeof parsed === "object" && !Array.isArray(parsed) && parsed.sounds && typeof parsed.sounds === "object" && !Array.isArray(parsed.sounds) ? parsed.sounds : {};
  const out = { enabled: sounds.enabled !== false };
  for (const role of ROLES) out[role] = typeof sounds[role] === "string" && sounds[role].trim() ? sounds[role].trim() : null;
  return out;
}

/** The names of the sounds settings names that live directly in the app's sounds folder (kept by prune). */
function keepNames(parsed, home) {
  const names = [];
  for (const role of ROLES) {
    const value = parsed[role];
    if (!value) continue;
    const rel = relativeToHome(home, resolveSound(home, value));
    if (!rel || !rel.toLowerCase().startsWith("sounds/") || rel.slice(7).includes("/")) continue;
    names.push(rel.slice(7));
  }
  return names;
}

/** What settings.json holds now for the two sounds: the saved path (or null) and whether its file is missing;
 *  also whether sounds are on in Herdr. */
export async function readSounds() {
  const home = appHome();
  let raw = null;
  try { raw = await readTextFile(settingsPath()); } catch { raw = null; }
  const parsed = parseSounds(raw);
  const out = { enabled: parsed.enabled, blocked: null, done: null };
  const asked = ROLES.map((role) => (parsed[role] ? resolveSound(home, parsed[role]) : null)).filter(Boolean);
  let flags = asked.map(() => true);
  if (asked.length && !checking()) {
    try {
      const res = await helper("exists", ...asked);
      if (Array.isArray(res?.exists)) flags = res.exists;
    } catch { /* no helper: do not claim a sound is missing */ }
  }
  let at = 0;
  for (const role of ROLES) {
    const saved = parsed[role];
    out[role] = saved ? { path: saved, missing: flags[at++] === false } : null;
  }
  return out;
}

/** Opens the computer's file picker for one sound; checks it is an MP3 up to 5 MB by its bytes. */
export async function chooseSound() {
  let picked;
  try { picked = await pickFiles({ prompt: "Choose a sound", multiple: false }); } catch { return { error: READ_ERROR }; }
  if (!picked || !picked.length) return { cancelled: true };
  const path = picked[0];
  let res;
  try { res = await helper("check", path); } catch { return { error: READ_ERROR }; }
  if (!res?.ok) return { error: problemSentence(res?.problem) };
  return { file: { path, name: res.name || baseName(path) } };
}

/** Plays one of Herdr's attention sounds ("blocked" / "done") or an MP3 file by path. Herdr does the playing. */
export function playOne(sound) {
  try { playSound(sound); return true; } catch { return false; }
}

/** Saves the sound drafts: `keep`, `original` (removes only that key) or `own` with the chosen path (copied by
 *  sounds.py to <app home>/sounds/ under a name from its content, then written as a path relative to the app's
 *  folder). Copy first, setting second: a failed Save leaves the old sound working. A failed Save deletes nothing
 *  that existed before it — only the copies made in this same Save (tracked by name; a copy that already existed
 *  under the same hash is not one of them). Old copies of ours that settings no longer names are swept only after
 *  a successful write, from the text just written; a hand-written path is never touched. */
export async function saveSounds(drafts) {
  const home = appHome(), path = settingsPath(), folder = soundFolder(home);
  const changes = {};
  const fresh = []; // copies made in this Save (not there before), removed again if it fails
  const discardFresh = async () => { if (fresh.length) await helper("discard", folder, ...fresh).catch(() => {}); };
  for (const role of ROLES) {
    const d = drafts?.[role];
    if (!d || d.kind === "keep") continue;
    if (d.kind === "original") { changes[role] = null; continue; }
    let res;
    try { res = await helper("copy", d.path, folder, role); } catch { res = { ok: false, problem: "copy_failed" }; }
    if (!res?.ok) { await discardFresh(); return { ok: false, error: problemSentence(res?.problem) }; }
    changes[role] = `sounds/${res.file}`;
    if (res.existed === false) fresh.push(res.file);
  }
  if (!Object.keys(changes).length) return { ok: true };
  let written = false, newText = null;
  for (let attempt = 0; attempt < 2 && !written; attempt++) {
    let old = null;
    try { old = await readTextFile(path); } catch { old = null; }
    const edited = editSounds(old ?? "{}", changes);
    if (!edited.ok) break; // settings.json is not JSON (or sounds is not an object): never written
    newText = edited.text;
    try { await writeTextFile(path, edited.text, old); written = true; } catch { /* changed meanwhile: once more */ }
  }
  if (!written) {
    await discardFresh(); // a failed Save removes only the copies made in this Save; nothing older, no sweep
    return { ok: false, error: SAVE_ERROR };
  }
  // Sweeping old copies happens only after a successful write, from the text just written.
  await helper("prune", folder, ...keepNames(parseSounds(newText), home)).catch(() => {});
  return { ok: true };
}
