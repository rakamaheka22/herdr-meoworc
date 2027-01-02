import { checking, window } from "herdr";
import { feedLook, feedStep } from "./github-model.js";

const EVERY = 300_000; // ms between loads

/** One page's lists, loaded in the background. They live in memory only: titles may be private.
 *  `load(now)` gives { lists, problem }. `wanted`: whether its page shows them.
 *  `service`: whether the service they come from is on; while it is off nothing is asked. */
export class Feed {
  constructor(cx, load, wanted = () => true, service = () => true) {
    this.load = load;
    this.wanted = wanted;
    this.service = service;
    this.state = { lists: null, asOf: null, loading: false, problem: null };
    this.lookState = undefined; // { tried, on }: the last load, and whether the service was on then
    /** Loads when the last time was long ago and somebody would see it. */
    this.look = (cx) => this.lookNow(cx, false);
    cx.timer.after(500, this.look);
    cx.timer.every(10_000, this.look);
  }

  lookNow(cx, force) {
    if (checking()) return;
    if (this.state.loading) return; // a load already runs: no second one, and the wait is not moved
    const step = feedLook(this.lookState, { now: Date.now(), service: this.service(), ready: this.wanted(), visible: window()?.visible !== false, force, every: EVERY });
    this.lookState = step.state;
    if (step.load) this.start(cx);
  }

  /** The person asked to load again. Ignored while the service is off. */
  refresh(cx) { this.lookNow(cx, true); }

  start(cx) {
    const next = feedStep(this.state, { type: "start" });
    if (next === this.state) return; // it is loading already
    this.state = next;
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
