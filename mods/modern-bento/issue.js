import { div } from "gpui-kit";
import { shared, setShared } from "herdr";
import { h_flex, v_flex } from "gpui-base";
import { C } from "./palette.js";
import { Asking } from "./asking.js";
import { feedBar, feedEmpty } from "./feed-bar.js";
import { Feed } from "./feed.js";
import { github } from "./github.js";
import { issues, readIssues } from "./github-model.js";
import { tickets } from "./jira.js";
import { ago } from "./model.js";
import { button, empty, openLink, page, prose, Sized, tag, TextBox } from "./ui.js";
import { LEAD } from "./names.js";
import { Hold } from "./watch.js";

const FILTERS = { assigned: "Assigned", created: "Created by me", quiet: "Quiet 30 days" };
const SOURCE = "modern-bento.issues"; // which of the two was shown last
const NONE = { assigned: "No open issue is assigned to you.", created: "You have created no open issues.", quiet: "No issue has been quiet for 30 days." };
const WIDE = 760; // px, below which the list and the issue take turns

const ref = (item) => (item.repo ? `${item.repo} #${item.number}` : item.key);

export class IssuesPage extends Sized {
  constructor(cx) {
    super();
    // Each source keeps its own place, and loads when it is first shown.
    const source = (name, label, load) => ({ name, label, feed: new Feed(cx, load, () => this.source === name),
      filter: "assigned",
      chosen: null, // the issue itself, so that it stays when the list changes
      listing: true, // in a narrow window: the list is on show, not the issue
    });
    this.sources = { github: source("github", "GitHub", github(issues, readIssues)), jira: source("jira", "Jira", tickets) };
    this.source = shared(SOURCE) === "jira" ? "jira" : "github";
    this.asking = new Asking();
    this.drafts = new Map(); // what was typed for other issues
    this.box = new TextBox(`Tell ${LEAD} what to do with this issue`, (cx) => this.send(cx));
    this.hold = new Hold(cx, () => page() === "issue", [this.box]);
  }

  get at() { return this.sources[this.source]; }

  /** Puts away what was typed for the shown issue, and brings back what was typed for the next. */
  swap(change) {
    const before = this.at.chosen?.key;
    change();
    const after = this.at.chosen?.key;
    if (after === before) return;
    if (before) this.drafts.set(before, this.box.value);
    this.box.value = this.drafts.get(after) ?? "";
  }

  choose(item, cx) {
    this.at.listing = false;
    this.swap(() => { this.at.chosen = item; });
    cx.notify();
  }

  show(name, cx) {
    if (name === this.source) return;
    this.swap(() => { this.source = name; });
    setShared(SOURCE, name);
    if (!this.at.feed.tried) this.at.feed.refresh(cx);
    cx.notify();
  }

  send(cx) {
    const item = this.at.chosen, words = this.box.value, kind = this.source === "jira" ? "ticket" : "issue";
    if (!item) return;
    cx.spawn(async (cx) => {
      if (!(await this.asking.send(cx, kind, item, words))) return;
      if (this.drafts.get(item.key) === words) this.drafts.delete(item.key); // words typed since stay
      if (this.at.chosen?.key === item.key && this.box.value === words) this.box.value = "";
    });
  }

  row(item, now) {
    const on = item.key === this.at.chosen?.key;
    return v_flex().id(item.key).flex_none().p(12).gap(3).rounded(16).cursor_pointer().bg(on ? C.lime : C.card).hover((s) => s.bg(on ? C.lime : C.soft))
      .accessibility_label(`${item.title}, ${ref(item)}`).on_click((_e, cx) => this.choose(item, cx))
      .child(div().text_size(13.5).font_semibold().child(item.title))
      .child(div().truncate().text_size(12).text_color(on ? C.charcoal : C.label).child([ref(item), item.status, ago(item.updated, now)].filter(Boolean).join(" · ")));
  }

  detail(item, wide) {
    const jira = this.source === "jira";
    const said = jira ? [item.type, item.priority, item.status] : [item.comments === 1 ? "1 comment" : `${item.comments} comments`];
    return v_flex().flex_1().min_w(0).min_h(0).p(16).gap(12).rounded(22).bg(C.card)
      .when(!wide, (el) => el.child(h_flex().flex_none().child(button("issue-back", "Back", { onClick: (_e, cx) => { this.at.listing = true; cx.notify(); } }))))
      .child(div().flex_none().text_size(17).font_semibold().child(item.title))
      .child(h_flex().flex_none().flex_wrap().gap(6).items_center().child(div().text_size(12).text_color(C.label).child([ref(item), ...said].filter(Boolean).join(" · "))).children((item.labels ?? []).map((l) => tag(l, C.soft))))
      .child(v_flex().id("issue-text").flex_1().min_h(0).overflow_y_scrollbar().mode("hover").text_size(13)
        .child(item.body.trim() ? prose(`${item.key}-text`, item.body, 20_000) : div().text_color(C.label).child(jira ? "This ticket has no text." : "This issue has no text.")))
      .child(this.box.draw().flex_none())
      .child(h_flex().flex_none().gap(8)
        .child(this.asking.button("issue-ask", jira ? "Do this ticket" : "Do this one", item, (_e, cx) => this.send(cx)))
        .child(button("issue-open", jira ? "Open in Jira" : "Open on GitHub", { onClick: (_e, cx) => openLink(item.url, cx) })));
  }

  render(_cx) {
    this.box.typing.begin();
    const at = this.at, { state } = at.feed, items = state.lists?.[at.filter]?.items ?? [], now = Date.now();
    const wide = (this.size?.width ?? WIDE) >= WIDE;
    const fresh = at.chosen && Object.values(state.lists ?? {}).flatMap((l) => l.items).find((i) => i.key === at.chosen.key);
    at.chosen = fresh || at.chosen || items[0] || null;
    const { chosen, listing } = at;
    const both = h_flex().p(3).mr(6).gap(2).rounded_full().bg(C.card).children(Object.values(this.sources).map((s) => {
      const on = s === at;
      return h_flex().id(`source-${s.name}`).h(28).px(12).items_center().rounded_full().bg(on ? C.lime : C.card).text_size(13).font_medium()
        .cursor_pointer().accessibility_label(s.label).on_click((_e, cx) => this.show(s.name, cx)).child(s.label);
    }));
    const list = v_flex().id("issue-list").min_h(0).gap(6).overflow_y_scrollbar().mode("hover").children(items.map((i) => this.row(i, now)));
    return this.measure(v_flex().size_full().min_h(0).gap(12).text_color(C.charcoal).track_focus(this.hold.handle))
      .child(feedBar({ feed: at.feed, filters: FILTERS, chosen: at.filter, before: both, choose: (key, cx) => { at.filter = key; cx.notify(); } }))
      .when(this.asking.speaks(), (el) => el.child(this.asking.banner()))
      .child(!items.length && !chosen ? empty(...feedEmpty(state, at.filter, NONE[at.filter]))
        : h_flex().flex_1().min_h(0).gap(12).items_stretch()
          .when(wide || listing, (el) => el.child(wide ? list.w(300).flex_none() : list.flex_1()))
          .when(Boolean(chosen) && (wide || !listing), (el) => el.child(chosen && (wide || !listing) ? this.detail(chosen, wide) : div())));
  }
}
