// One list loaded once and shown by every part that needs it: the sidebar's badges, the pages and the
// Board's cards. The lists stay in memory only: titles and texts may be private.
import { checking, window } from "herdr";
import { feedLook, feedStep } from "./github-model.js";

const EVERY = 300_000; // ms between loads, as for every list
const feeds = new Map(); // name -> the one feed of that list

/** The one feed under a name (e.g. "tickets", "slack", "waiting", "pulls"). `load(now)` gives { lists, problem }. */
export function sharedFeed(name, load) {
  let feed = feeds.get(name);
  if (!feed) {
    feed = {
      name, load,
      state: { lists: null, asOf: null, loading: false, problem: null },
      lookState: undefined, // { tried, on }: the last load, and whether the service was on then
      version: 0, // grows on every change, so that each part knows when to redraw
      /** Loads when the last time was long ago and the service is on and somebody sees it. */
      look(cx, { wanted = true, service = true, force = false } = {}) {
        if (checking()) return;
        const step = feedLook(this.lookState, { now: Date.now(), service, ready: wanted, visible: window()?.visible !== false, force, every: EVERY });
        this.lookState = step.state;
        if (step.load) this.start(cx);
      },
      start(cx) {
        const next = feedStep(this.state, { type: "start" });
        if (next === this.state) return; // it is loading already
        this.state = next; this.version++;
        cx.notify();
        cx.spawn(async (cx) => {
          let event;
          try { event = { type: "answer", ...(await feed.load(Date.now())), now: Date.now() }; }
          catch (e) { event = { type: "failed", problem: e.message }; }
          feed.state = feedStep(feed.state, event);
          feed.version++;
          cx.notify();
        });
      },
    };
    feeds.set(name, feed);
  }
  return feed;
}

/** One part's view of a shared feed: its own timers, and a redraw whenever the shared state changed,
 *  whoever loaded it. `options`: { wanted?, service? }, each a value or a function asked at every look. */
export class SharedView {
  constructor(cx, feed, options = {}) {
    this.feed = feed;
    this.options = options;
    this.seen = -1;
    cx.timer.after(500, (cx) => this.look(cx)); // as a Feed starts: soon after its part starts
    cx.timer.every(10_000, (cx) => this.look(cx));
  }
  get state() { return this.feed.state; }
  pick(name, fallback) {
    const value = this.options[name];
    return typeof value === "function" ? value() : value ?? fallback;
  }
  look(cx, force = false) {
    const changed = this.seen !== this.feed.version;
    this.feed.look(cx, { wanted: this.pick("wanted", true), service: this.pick("service", true), force });
    if (changed) { this.seen = this.feed.version; cx.notify(); }
  }
  /** The person asked to load again. Ignored while the service is off. */
  refresh(cx) { this.look(cx, true); }
}
