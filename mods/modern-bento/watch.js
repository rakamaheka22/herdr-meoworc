import { agents, checking, exec, focused, run, setAgentOrder, setShared, shared } from "herdr";
import { agentOrder, covered, ownPage, pageStep, record, snapshot } from "./model.js";
import { crewRows, everyone } from "./crew.js";
import { openTab, page } from "./ui.js";

export const HISTORY = "modern-bento.history";

/** Keeps the keyboard on a page that shows no terminal, so typing never reaches a hidden one. */
export class Hold {
  /** `wanted`: whether that page is on show now. It is asked from a timer, because a hidden
   *  page is not drawn and would never learn that it was left.
   *  `boxes`: the page's text boxes, which may have the keyboard. */
  constructor(cx, wanted, boxes = []) {
    this.handle = cx.focus_handle(); // the page must track it
    this.wanted = wanted;
    this.boxes = boxes;
    cx.timer.every(150, () => this.check());
  }

  own() { return this.boxes.some((b) => b.typing.on()) || globalThis.modernBentoPreview?.() === true; }

  check() {
    if (checking()) return;
    const on = this.wanted();
    if (this.on && !on) {
      for (const b of this.boxes) b.typing.leave();
      this.release();
    }
    this.on = on;
    if (on) this.take();
  }

  /** Hands the keyboard to the terminal now on show, unless something else took it. */
  release() {
    if ((page() !== "board" && ownPage(page())) || !this.handle.is_focused()) return;
    const at = focused();
    const terminal = page() === "board" ? at?.agent : at?.terminal;
    if (terminal) run("pane.focus", { terminal });
  }

  /** Takes the keyboard when it is elsewhere: Herdr hands it to the hidden terminal when the
   *  page changes or the palette closes. An open overlay keeps it; only `herdr-app status`
   *  tells whether there is one. */
  async take() {
    if (this.asking || this.own() || this.handle.is_focused()) return;
    this.asking = true;
    try {
      const status = JSON.parse((await exec("herdr-app", ["status"], { timeout: 3000 })).stdout);
      if (this.wanted() && !this.own() && !covered(status)) this.handle.focus();
    } catch { /* no answer: try again on the next tick */ } finally {
      this.asking = false;
    }
  }
}

/** A Board without a live terminal. An agent that ended leaves its shell in the Board's
 *  card: that one is not hidden. */
function emptyBoard() {
  const at = focused();
  return page() === "board" && agents().length === 0 && !(at?.agent && at.agent === at.terminal);
}

/** What must go on whatever is hidden: history, agent order, following tab changes, and
 *  keeping the keyboard off a hidden shell. The top bar runs it, as the one part always on screen. */
export class Watch {
  constructor(cx) {
    this.hold = new Hold(cx, emptyBoard);
  }

  /** Call on every render of an element that tracks `this.hold.handle`. */
  update() {
    if (checking()) return;
    const rows = crewRows(), list = agents();

    const order = agentOrder(rows, list);
    if (order.join() !== this.order) {
      this.order = order.join();
      setAgentOrder(order);
    }

    const now = snapshot(everyone());
    if (this.seen) {
      const before = shared(HISTORY);
      const after = record(before, this.seen, now, Date.now());
      if (after !== before) setShared(HISTORY, after);
    }
    this.seen = now;

    const tabs = rows.filter((r) => r.kind === "tab");
    const step = pageStep(this.step, {
      page: page(), tabs: tabs.map((r) => r.id), agentTabs: [...new Set(list.map((a) => a.tab))],
      tab: tabs.find((r) => r.active)?.id ?? null,
      agentTab: list.find((a) => a.address === focused()?.agent)?.tab ?? null,
    });
    this.step = step.state;
    if (step.open) openTab(step.open);
  }
}
