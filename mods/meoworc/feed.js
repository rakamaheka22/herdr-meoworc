import { checking, window } from "herdr";
import { feedStep } from "./github-model.js";

const EVERY = 300_000; // ms between loads

/** One page's lists, loaded in the background. They live in memory only: titles may be private.
 *  `load(now)` gives { lists, problem }. `wanted`: whether anybody would see them. */
export class Feed {
  constructor(cx, load, wanted = () => true) {
    this.load = load;
    this.state = { lists: null, asOf: null, loading: false, problem: null };
    this.tried = 0;
    /** Loads when the last time was long ago and somebody would see it. A service that is off is
     *  not asked at all; when it is turned on again it loads on the next look, without the wait. */
    this.look = (cx) => {
      if (checking()) return;
      if (!wanted()) { this.tried = 0; return; }
      if (window()?.visible === false || Date.now() - this.tried < EVERY) return;
      this.refresh(cx);
    };
    cx.timer.after(500, this.look);
    cx.timer.every(10_000, this.look);
  }

  refresh(cx) {
    const next = feedStep(this.state, { type: "start" });
    if (next === this.state) return; // it is loading already
    this.state = next;
    this.tried = Date.now();
    cx.notify();
    cx.spawn(async (cx) => {
      let event;
      try {
        event = { type: "answer", ...(await this.load(Date.now())), now: Date.now() };
      } catch (e) {
        event = { type: "failed", problem: e.message };
      }
      this.state = feedStep(this.state, event);
      cx.notify();
    });
  }
}
