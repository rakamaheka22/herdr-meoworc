// What is loaded for one open item, such as a pull request's commits. In memory only.
// No imports, so Node can test it.

const KEPT = 40; // items

export class Loaded {
  /** `load(item)` gives a promise of the value, or throws with a sentence for the person. */
  constructor(load, now = Date.now) {
    this.load = load;
    this.now = now;
    this.known = new Map(); // key -> { version, loading, value, problem }
  }

  /** `{ loading, value?, problem? }`, or undefined when it was never asked for. */
  of(item) {
    const k = this.known.get(item.key);
    return k && { loading: k.loading, ...(k.value !== undefined && { value: k.value }), ...(k.problem && { problem: k.problem }) };
  }

  /** Loads the item unless this version of it was tried already, less than `older` ms ago. Call it from a timer or a click, not from a render. */
  want(item, cx, older = Infinity) {
    const k = this.known.get(item.key);
    if (k?.version !== (item.updated ?? 0) || (!k.loading && this.now() - k.at >= older)) this.again(item, cx);
  }

  /** Gives a promise of the value, or of undefined when it failed. */
  again(item, cx) {
    const before = this.known.get(item.key), mine = { version: item.updated ?? 0, loading: true, value: before?.value, at: this.now() };
    this.known.delete(item.key);
    this.known.set(item.key, mine); // last in the map: the oldest go first
    while (this.known.size > KEPT) this.known.delete(this.known.keys().next().value);
    const done = new Promise((give) => {
      cx.spawn(async (cx) => {
        try { mine.value = await this.load(item); } catch (e) { mine.problem = e?.message ?? String(e); }
        mine.loading = false;
        cx.notify();
        give(mine.problem ? undefined : mine.value);
      });
    });
    cx.notify();
    return done;
  }
}
