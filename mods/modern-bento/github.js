// The only file that runs `gh`, and only to read.
import { checking, exec, window } from "herdr";
import { feedStep, problem } from "./github-model.js";

const EVERY = 300_000; // ms between loads

/** One page's lists. `query` gets the time. They live in memory only: titles may be private. */
export class Feed {
  constructor(cx, query, read) {
    this.query = query;
    this.read = read;
    this.state = { lists: null, asOf: null, loading: false, problem: null };
    this.tried = 0;
    const look = (cx) => {
      if (checking() || window()?.visible === false || Date.now() - this.tried < EVERY) return;
      this.refresh(cx);
    };
    cx.timer.after(500, look);
    cx.timer.every(10_000, look);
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
        const r = await exec("gh", ["api", "graphql", "--hostname", "github.com", "-f", `query=${this.query(Date.now())}`], { timeout: 30_000 });
        let answer = null;
        try { answer = JSON.parse(r.stdout); } catch { /* the reason is in stderr */ }
        const wrong = problem(r, answer);
        event = answer?.data ? { type: "answer", lists: this.read(answer.data), now: Date.now(), problem: wrong } : { type: "failed", problem: wrong };
      } catch (e) {
        event = { type: "failed", problem: problem(e instanceof Error ? e : new Error(String(e))) };
      }
      this.state = feedStep(this.state, event);
      cx.notify();
    });
  }
}
