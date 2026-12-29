import { agents, checking, exec, focused, run, setAgentOrder, setShared, shared } from "herdr";
import { agentOrder, pageStep, record, snapshot } from "./model.js";
import { crewRows, everyone } from "./crew.js";
import { openTab, page } from "./ui.js";

export const HISTORY = "modern-bento.history";

/** What must go on whatever is hidden: history, agent order, following tab changes, and
 *  keeping the keyboard off a hidden shell. The top bar runs it, as the one part always on screen. */
export class Watch {
  constructor(cx) {
    this.board = cx.focus_handle();
    cx.timer.every(300, () => this.guard());
  }

  /** Call on every render of an element that tracks `this.board`. */
  update(cx) {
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

    // Nothing on an agentless Board takes the keyboard, and a hidden shell must not get it.
    // Herdr hands the keyboard to that shell just after the page changes, so take it later.
    // An agent that ended leaves its shell in the Board's card: that one is not hidden.
    const at = focused();
    const alone = page() === "board" && list.length === 0 && !(at?.agent && at.agent === at.terminal);
    if (alone && !this.alone) cx.timer.after(50, () => { if (this.alone) this.board.focus(); });
    if (!alone && this.alone) cx.timer.after(50, () => this.release());
    this.alone = alone;
  }

  /** Hands the keyboard to the terminal now on show, unless something else took it. */
  release() {
    if (this.alone || !this.board.is_focused()) return;
    const at = focused();
    const terminal = page() === "board" ? at?.agent : at?.terminal;
    if (terminal) run("pane.focus", { terminal });
  }

  /** Takes the keyboard back when it left the agentless Board, for instance as the palette
   *  closed. An open overlay keeps it; only `herdr-app status` tells whether there is one. */
  async guard() {
    if (!this.alone || this.asking || this.board.is_focused()) return;
    this.asking = true;
    try {
      const { overlays, floats } = JSON.parse((await exec("herdr-app", ["status"], { timeout: 3000 })).stdout);
      if (this.alone && !overlays.length && !Object.keys(floats ?? {}).length) this.board.focus();
    } catch { /* no answer: try again on the next tick */ } finally {
      this.asking = false;
    }
  }
}
