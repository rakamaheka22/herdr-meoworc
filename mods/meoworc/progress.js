// Reads how far the workers say they are, while the window is on screen.
import { checking, window } from "herdr";
import { harness } from "./harness.js";
import { tailOf } from "./platform.js";
import { readProgress } from "./progress-model.js";

const EVERY = 4000, LINES = 400; // the newest lines are enough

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
        const text = await tailOf(`${folder}/.progress`, LINES); // no file: nobody said anything yet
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
