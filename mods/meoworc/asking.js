import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { C } from "./palette.js";
import { ask, coordinator, openCoordinator } from "./coordinator.js";
import { pickTicket, pickWholeTicket } from "./jira.js";
import { addApproval, dropApproval } from "./investigations.js";
import { Asked, request } from "./requests.js";
import { pickThread } from "./slack.js";
import { LEAD } from "./names.js";
import { button, clock } from "./ui.js";

/** What is saved for the agents to read, before they are told. */
const PICK = { ticket: pickTicket, draft: pickThread, handoff: pickThread, aboutTicket: pickTicket, aboutThread: pickThread, summary: (item) => (item.at === undefined ? pickWholeTicket(item) : pickThread(item)) };

/** A page's requests to the coordinator, and what it says about them. */
export class Asking {
  constructor() {
    this.asked = new Asked();
    this.notice = null;
  }

  /** Sends one request per press. Gives whether it was kept for the coordinator. `once`: the same button rests then. */
  async send(cx, kind, item, words = "", once = Boolean(item)) {
    const key = item?.key ?? "task";
    if (once && this.asked.at(key) !== null) return false;
    if (once) this.asked.add(key); // before anything is awaited, so that a second press finds it
    cx.notify();
    try {
      const name = await PICK[kind]?.(item);
      await ask(request(kind, item, words, name));
      this.notice = null;
      this.kept = true;
      return true;
    } catch (e) {
      if (once) this.asked.drop(key);
      this.notice = e.message;
      return false;
    } finally {
      cx.notify();
    }
  }

  /** Asks for an investigation. The approval is kept first, so that the plan finds it. */
  async investigate(cx, item, { output, space, words }) {
    const key = `rca:${item.key}`;
    if (this.asked.at(key) !== null) return false;
    this.asked.add(key);
    cx.notify();
    let a = null;
    try {
      const kind = item.repo ? "rcaIssue" : item.at === undefined ? "rcaTicket" : "rcaThread";
      const name = kind === "rcaTicket" ? await pickWholeTicket(item) : kind === "rcaThread" ? await pickThread(item) : null;
      a = addApproval({ item, name, output, space, words });
      await ask(request(kind, item, words, name, a.id));
      this.notice = null;
      this.kept = true;
      return true;
    } catch (e) {
      if (a) dropApproval(a.id);
      this.asked.drop(key);
      this.notice = e.message;
      return false;
    }
  }

  button(id, label, item, onClick, strong = true) {
    const at = this.asked.at(item.key);
    return button(id, at === null ? label : `Asked at ${clock(at)}`, { strong, onClick: at === null ? onClick : null });
  }

  speaks() { return Boolean(this.notice || (this.kept && !coordinator())); }

  /** What went wrong, or that nobody reads the request yet. */
  banner() {
    const row = (bg, ink) => h_flex().flex_none().px(16).py(10).gap(14).items_center().rounded(22).bg(bg).text_color(ink);
    if (this.notice) return row(C.card, C.charcoal).id("ask-notice").cursor_pointer().on_click((_e, cx) => { this.notice = null; cx.notify(); }).child(div().text_size(13).child(this.notice));
    return row(C.main, C.mainInk).child(div().flex_1().min_w(0).text_size(13).child(`Your request is saved, but ${LEAD} is not running.`))
      .child(button("ask-open", `Open ${LEAD}`, { strong: true, onClick: () => openCoordinator() }));
  }
}
