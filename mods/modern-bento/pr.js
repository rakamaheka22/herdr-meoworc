import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { C } from "./palette.js";
import { Asking } from "./asking.js";
import { feedBar, feedEmpty } from "./feed-bar.js";
import { Feed } from "./feed.js";
import { github } from "./github.js";
import { PULLS, readPulls } from "./github-model.js";
import { ago } from "./model.js";
import { pullAction } from "./requests.js";
import { button, empty, page, tag } from "./ui.js";
import { Hold } from "./watch.js";

const FILTERS = { review: "To review", mine: "Mine", drafts: "Drafts" };
const NONE = { review: "Nobody waits for your review.", mine: "You have no open pull requests.", drafts: "You have no drafts." };
const TAG = {
  changes: ["Changes requested", C.lime], failing: ["Checks fail", C.lime], conflict: ["Conflicts", C.lime],
  approved: ["Approved", C.lavender], waiting: ["Waits for review", C.soft], open: ["Open", C.soft],
};

export class PullsPage {
  constructor(cx) {
    this.feed = new Feed(cx, github(() => PULLS, readPulls));
    this.asking = new Asking();
    this.filter = "review";
    this.hold = new Hold(cx, () => page() === "pr");
  }

  card(item, now) {
    const [label, color] = item.draft ? ["Draft", C.soft] : TAG[item.state];
    const action = pullAction(item, this.filter);
    const facts = [item.author, `+${item.added} -${item.removed}`].filter(Boolean).join(" · ");
    return v_flex().id(item.key).flex_none().p(16).gap(10).rounded(22).bg(C.card)
      .child(h_flex().gap(10).items_start()
        .child(tag(label, color))
        .child(div().flex_1().min_w(0).text_size(15).font_semibold().child(item.title))
        .child(div().flex_none().mt(2).text_size(12).text_color(C.label).child(`${item.repo} #${item.number} · ${ago(item.updated, now)}`)))
      .child(div().text_size(12.5).text_color(C.label).child(facts))
      .child(h_flex().flex_wrap().gap(8)
        .child(this.asking.button(`${item.key}-ask`, action.label, item, (_e, cx) => cx.spawn(async (cx) => { await this.asking.send(cx, action.kind, item); })))
        .child(button(`${item.key}-open`, "Open on GitHub", { onClick: (_e, cx) => cx.open_url(item.url) })));
  }

  render(_cx) {
    const { state } = this.feed, items = state.lists?.[this.filter]?.items ?? [], now = Date.now();
    return v_flex().size_full().min_h(0).gap(12).text_color(C.charcoal).track_focus(this.hold.handle)
      .child(feedBar({ feed: this.feed, filters: FILTERS, chosen: this.filter, choose: (key, cx) => { this.filter = key; cx.notify(); } }))
      .when(this.asking.speaks(), (el) => el.child(this.asking.banner()))
      .child(items.length
        ? v_flex().id("pr-list").flex_1().min_h(0).gap(12).overflow_y_scrollbar().mode("hover").children(items.map((i) => this.card(i, now)))
        : empty(...feedEmpty(state, this.filter, NONE[this.filter])));
  }
}
