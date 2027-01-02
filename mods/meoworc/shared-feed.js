// One list loaded once and shown by every part that needs it: the sidebar's badges, the pages and the
// Board's cards. The lists stay in memory only: titles and texts may be private.
import { checking, window } from "herdr";
import { feedLook, feedStep } from "./github-model.js";

const EVERY = 300_000; // ms between loads, as for every list
const STALE = 90_000; // ms: a loading mark older than this is forgotten (longer than a load's own time limit)
const CHECK = 2_000; // ms between a view's checks of the shared version: no calls, just a redraw when it changed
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
      run: 0, // grows on every load; an older load's late answer is ignored
      since: 0, // when the current loading started
      /** Loads when the last time was long ago and the service is on and somebody sees it. A load already
       *  running is left to finish: a look or a refresh then starts no second load and moves no wait. */
      look(cx, { wanted = true, service = true, force = false } = {}) {
        if (checking()) return;
        const now = Date.now();
        if (this.state.loading && now - this.since <= STALE) return;
        const step = feedLook(this.lookState, { now, service, ready: wanted, visible: window()?.visible !== false, force, every: EVERY });
        this.lookState = step.state;
        if (step.load) this.start(cx);
      },
      start(cx) {
        const now = Date.now();
        // A load that never answered (its task died, or a copy closed before this fix) is forgotten after a while.
        if (this.state.loading && now - this.since > STALE) this.state = { ...this.state, loading: false };
        const next = feedStep(this.state, { type: "start" });
        if (next === this.state) return; // it is loading already
        this.state = next; this.version++;
        const run = ++this.run;
        this.since = now;
        cx.notify();
        // owner null: the answer lands even when the copy that asked closes, and other copies see it on their
        // own checks. The copy that started it is told at once only if it is still there.
        cx.spawn(async () => {
          let event;
          try { event = { type: "answer", ...(await feed.load(Date.now())), now: Date.now() }; }
          catch (e) { event = { type: "failed", problem: e.message }; }
          if (feed.run !== run) return; // a newer load took over
          feed.state = feedStep(feed.state, event);
          feed.version++;
          try { cx.notify(); } catch { /* the copy that asked has closed */ }
        }, { owner: null });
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
    cx.timer.every(CHECK, (cx) => this.look(cx)); // a load from another part redraws this one within a moment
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
