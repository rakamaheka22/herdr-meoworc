// Redraws a view a few times after the pictures it shows change, so Herdr paints the newly loaded PNG/JPEG
// pictures; a burst stops by itself, and a later change starts a short one again. No endless timer.
// No imports, so Node can test it.

// ms after the change; the last is at 6 s and the burst stops there.
export const PICTURE_REDRAWS = [350, 750, 1500, 2800, 4500, 6000];

/** A stable signature of the pictures shown: each photo path once, sorted; order and names do not count. */
export const photoSignature = (photos) => [...new Set(photos.filter(Boolean))].sort().join("|");

export class Redraws {
  constructor() {
    this.seen = null; // the last signature of pictures shown
    this.running = false;
    this.again = false;
  }

  /** Call in render with a signature of the pictures shown; starts a burst only when it changes.
   *  `awake` is false during `herdr-app check`, where nothing is drawn and no burst is needed. */
  changed(signature, cx, awake = true) {
    if (signature === this.seen) return;
    this.seen = signature;
    if (!awake) return;
    this.changedAt = Date.now();
    if (this.running) { this.again = true; return; }
    if (typeof cx?.spawn !== "function" || typeof cx?.sleep !== "function") return;
    this.running = true;
    cx.spawn(async (cx) => {
      try {
        let from = Date.now();
        for (;;) {
          let restart = false;
          for (const ms of PICTURE_REDRAWS) {
            const wait = ms - (Date.now() - from);
            if (wait > 0) await cx.sleep(wait);
            cx.notify();
            if (this.again) { this.again = false; from = this.changedAt; restart = true; break; }
          }
          if (!restart) break;
        }
      } catch { /* the view went away */ }
      finally { this.running = false; }
    });
  }
}
