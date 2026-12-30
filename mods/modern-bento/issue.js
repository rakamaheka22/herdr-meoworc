import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { C } from "./palette.js";
import { Asking } from "./asking.js";
import { feedBar, feedEmpty } from "./feed-bar.js";
import { Feed } from "./feed.js";
import { github } from "./github.js";
import { issues, readIssues } from "./github-model.js";
import { ago } from "./model.js";
import { button, empty, page, prose, Sized, tag, TextBox } from "./ui.js";
import { Hold } from "./watch.js";

const FILTERS = { assigned: "Assigned", created: "Created by me", quiet: "Quiet 30 days" };
const NONE = { assigned: "No open issue is assigned to you.", created: "You have no open issues.", quiet: "No issue has been quiet for 30 days." };
const WIDE = 760; // px, below which the list and the issue take turns

export class IssuesPage extends Sized {
  constructor(cx) {
    super();
    this.feed = new Feed(cx, github(issues, readIssues));
    this.asking = new Asking();
    this.filter = "assigned";
    this.chosen = null; // the issue itself, so that it stays when the list changes
    this.listing = true; // in a narrow window: the list is on show, not the issue
    this.drafts = new Map(); // what was typed for other issues
    this.box = new TextBox("Tell the coordinator what to do with this issue", (cx) => this.send(cx));
    this.hold = new Hold(cx, () => page() === "issue", [this.box]);
  }

  choose(item, cx) {
    this.listing = false;
    if (item.key !== this.chosen?.key) {
      if (this.chosen) this.drafts.set(this.chosen.key, this.box.value);
      this.chosen = item;
      this.box.value = this.drafts.get(item.key) ?? "";
    }
    cx.notify();
  }

  send(cx) {
    const item = this.chosen, words = this.box.value;
    if (!item) return;
    cx.spawn(async (cx) => {
      if (!(await this.asking.send(cx, "issue", item, words))) return;
      if (this.drafts.get(item.key) === words) this.drafts.delete(item.key); // words typed since stay
      if (this.chosen?.key === item.key && this.box.value === words) this.box.value = "";
    });
  }

  row(item, now) {
    const on = item.key === this.chosen?.key;
    return v_flex().id(item.key).flex_none().p(12).gap(3).rounded(16).cursor_pointer().bg(on ? C.lime : C.card).hover((s) => s.bg(on ? C.lime : C.soft))
      .accessibility_label(`${item.title}, ${item.repo} ${item.number}`).on_click((_e, cx) => this.choose(item, cx))
      .child(div().text_size(13.5).font_semibold().child(item.title))
      .child(div().truncate().text_size(12).text_color(on ? C.charcoal : C.label).child(`${item.repo} #${item.number} · ${ago(item.updated, now)}`));
  }

  detail(item, wide) {
    const said = item.comments === 1 ? "1 comment" : `${item.comments} comments`;
    return v_flex().flex_1().min_w(0).min_h(0).p(16).gap(12).rounded(22).bg(C.card)
      .when(!wide, (el) => el.child(h_flex().flex_none().child(button("issue-back", "Back", { onClick: (_e, cx) => { this.listing = true; cx.notify(); } }))))
      .child(div().flex_none().text_size(17).font_semibold().child(item.title))
      .child(h_flex().flex_none().flex_wrap().gap(6).items_center().child(div().text_size(12).text_color(C.label).child(`${item.repo} #${item.number} · ${said}`)).children(item.labels.map((l) => tag(l, C.soft))))
      .child(v_flex().id("issue-text").flex_1().min_h(0).overflow_y_scrollbar().mode("hover").text_size(13)
        .child(item.body.trim() ? prose(`${item.key}-text`, item.body, 20_000) : div().text_color(C.label).child("This issue has no text.")))
      .child(this.box.draw().flex_none())
      .child(h_flex().flex_none().gap(8)
        .child(this.asking.button("issue-ask", "Do this one", item, (_e, cx) => this.send(cx)))
        .child(button("issue-open", "Open on GitHub", { onClick: (_e, cx) => cx.open_url(item.url) })));
  }

  render(_cx) {
    this.box.typing.begin();
    const { state } = this.feed, items = state.lists?.[this.filter]?.items ?? [], now = Date.now();
    const wide = (this.size?.width ?? WIDE) >= WIDE;
    const fresh = this.chosen && Object.values(state.lists ?? {}).flatMap((l) => l.items).find((i) => i.key === this.chosen.key);
    this.chosen = fresh || this.chosen || items[0] || null;
    const list = v_flex().id("issue-list").min_h(0).gap(6).overflow_y_scrollbar().mode("hover").children(items.map((i) => this.row(i, now)));
    return this.measure(v_flex().size_full().min_h(0).gap(12).text_color(C.charcoal).track_focus(this.hold.handle))
      .child(feedBar({ feed: this.feed, filters: FILTERS, chosen: this.filter, choose: (key, cx) => { this.filter = key; cx.notify(); } }))
      .when(this.asking.speaks(), (el) => el.child(this.asking.banner()))
      .child(!items.length && !this.chosen ? empty(...feedEmpty(state, this.filter, NONE[this.filter]))
        : h_flex().flex_1().min_h(0).gap(12).items_stretch()
          .when(wide || this.listing, (el) => el.child(wide ? list.w(300).flex_none() : list.flex_1()))
          .when(Boolean(this.chosen) && (wide || !this.listing), (el) => el.child(this.chosen && (wide || !this.listing) ? this.detail(this.chosen, wide) : div())));
  }
}
