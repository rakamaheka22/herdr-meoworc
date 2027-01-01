// The Investigate button of a ticket, thread or issue, and where its result shall go.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { C } from "./palette.js";
import { coordinator } from "./coordinator.js";
import { goodSpace, RCA } from "./investigation-model.js";
import { lastSpace } from "./investigations.js";
import { LEAD } from "./names.js";
import { button, TextBox } from "./ui.js";
import { services } from "./services.js";
import { offSentence } from "./setup-model.js";

export class Investigate {
  /** `asking`: the page's Asking. `words()`: what the person typed about the item. `after(item, notice, problem, cx)`. */
  constructor(asking, words, after) {
    Object.assign(this, { asking, words, after, key: null, says: null });
    this.space = new TextBox("Space key, such as DEV", (cx) => this.send(this.item, "confluence", cx));
  }

  button(item, id) {
    return this.asking.button(id, "Investigate", { key: `rca:${item.key}` }, (_e, cx) => {
      this.key = this.key === item.key ? null : item.key;
      this.item = item;
      this.says = null;
      this.space.value = lastSpace();
      cx.notify();
    }, false);
  }

  send(item, output, cx) {
    const space = output === "confluence" ? this.space.value.trim() : null;
    if (!item || this.key !== item.key) return;
    if (output === "confluence" && services().jira === false) { this.says = offSentence("jira"); return cx.notify(); }
    if (space !== null && !goodSpace(space)) { this.says = "Write the key of the Confluence space first. It stands in the space's address, after /spaces/."; return cx.notify(); }
    this.key = null;
    const words = this.words(item);
    cx.spawn(async (cx) => {
      const kept = await this.asking.investigate(cx, item, { output, space, words });
      this.after(item, kept ? `${LEAD} finds the project's folder, then ${RCA} starts by itself. The result comes to your Inbox.${coordinator() ? "" : ` ${LEAD} is not running yet.`}` : null, kept ? words : null, cx);
      cx.notify();
    });
  }

  /** The choice, while it is open for this item. Without Jira, only an HTML report. */
  choice(item) {
    if (this.key !== item.key) return [];
    const jira = services().jira !== false;
    return [v_flex().id("rca-choice").flex_none().p(12).gap(9).rounded(16).border_1().border_color(C.line)
      .child(div().text_size(13).font_semibold().child("Where should the result go?"))
      .child(h_flex().flex_wrap().gap(8).items_center()
        .child(button("rca-html", "HTML report", { strong: true, onClick: (_e, cx) => this.send(item, "html", cx) }))
        .when(jira, (el) => el.child(button("rca-page", "Confluence page", { onClick: (_e, cx) => this.send(item, "confluence", cx) }))
          .child(this.space.draw().w(210).flex_none())))
      .child(div().text_size(12).text_color(C.label).child(this.says ?? (jira ? "You read the text first: a Confluence page is made when you press its button in the Inbox." : "Jira is off, so the result is an HTML report only.")))];
  }
}
