// Reads how far the workers say they are, while the window is on screen.
import { checking, exec, window } from "herdr";
import { harness } from "./harness.js";
import { readProgress } from "./progress-model.js";

const EVERY = 4000, LINES = "400"; // the newest lines are enough

export class Progress {
  constructor(cx) {
    this.known = new Map();
    this.text = "";
    cx.timer.after(300, (cx) => this.look(cx));
    cx.timer.every(EVERY, (cx) => this.look(cx));
  }

  look(cx) {
    const folder = harness()?.folder;
    if (!folder || this.busy || checking() || window()?.visible === false) return;
    this.busy = true;
    cx.spawn(async (cx) => {
      try {
        const r = await exec("tail", ["-n", LINES, `${folder}/.progress`], { timeout: 5000 });
        const text = r.code === 0 ? r.stdout : ""; // no file: nobody said anything yet
        if (text === this.text) return;
        this.text = text;
        this.known = readProgress(text, Date.now());
        cx.notify();
      } catch { /* the folder is away: what is known stays */ } finally { this.busy = false; }
    });
  }

  /** `{ done, total, percent }`, or null for one that never said. */
  of(row) { return this.known.get(row.address ?? row.terminal) ?? null; }
}
