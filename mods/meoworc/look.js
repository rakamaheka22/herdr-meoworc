// The pages' look: the layout option dark_pages (in settings.json under layouts.meoworc.dark_pages) and the
// person's two own colours (shared state meoworc.colours). Read at render, never captured at load.
import { appHome, layoutOptions, readTextFile, shared, writeTextFile } from "herdr";
import { setLook } from "./palette.js";
import { editSetting } from "./settings-file.js";

export const LOOK_ERROR = "The pages could not be switched. Check settings.json and try again.";

/** Whether the pages are dark now (the layout option dark_pages; light when absent). */
export const darkPages = () => {
  try { return layoutOptions()?.dark_pages === true; } catch { return false; }
};

/** The person's two own colours from shared state (raw; palette falls back to the originals). */
export const savedColours = () => shared("meoworc.colours") ?? null;

/** Called at the top of every top-level render: the palette reads the live state. */
export const applyLook = () => setLook({ dark: darkPages(), colours: savedColours() });

/** Turns dark pages on or off by writing only layouts.meoworc.dark_pages in settings.json. Everything else
 *  in the file stays as written; a file that is not JSON is not touched; a stale file is tried once more. */
export async function setDarkPages(on) {
  const path = `${appHome()}/settings.json`;
  for (let attempt = 0; attempt < 2; attempt++) {
    let old = null;
    try { old = await readTextFile(path); } catch { old = null; }
    const edited = editSetting(old ?? "{}", { layout: "meoworc", key: "dark_pages", value: on === true });
    if (!edited.ok) throw new Error("settings.json is not JSON");
    try {
      await writeTextFile(path, edited.text, old);
      return true;
    } catch (e) {
      if (attempt === 1) throw e; // changed meanwhile: read it again and try once more
    }
  }
  return false;
}
