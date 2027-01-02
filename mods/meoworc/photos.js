// Redraws a view a few times after the pictures it shows change, so Herdr paints the newly loaded PNG/JPEG
// pictures; a burst stops by itself, and a later change starts a short one again. No endless timer.
// No imports, so Node can test it.

export const PICTURE_REDRAWS = [350, 750, 1500, 2800, 4500, 6000]; // ms after the change

export class Redraws {
  constructor() {
    this.seen = null; // the last signature of pictures shown
    this.running = false;
    this.again = false;
  }

  /** Call in render with a signature of the pictures shown; starts a burst only when it changes. */
  changed(signature, cx) {
    if (signature === this.seen) return;
    this.seen = signature;
    if (this.running) { this.again = true; return; }
    if (typeof cx?.spawn !== "function" || typeof cx?.sleep !== "function") return;
    this.running = true;
    cx.spawn(async (cx) => {
      try {
        do {
          this.again = false;
          for (const ms of PICTURE_REDRAWS) { await cx.sleep(ms); cx.notify(); }
        } while (this.again);
      } catch { /* the view went away */ }
      finally { this.running = false; }
    });
  }
}
