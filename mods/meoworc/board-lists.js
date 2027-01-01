// The Board's two lists from outside: the person's tickets in the running sprint, and their open pull requests.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { C } from "./palette.js";
import { card } from "./cards.js";
import { feedEmpty, feedWaits } from "./feed-bar.js";
import { Feed } from "./feed.js";
import { github } from "./github.js";
import { MINE, readMine } from "./github-model.js";
import { sprint } from "./jira.js";
import { sprintLabel } from "./jira-model.js";
import { ago, stamp } from "./model.js";
import { jiraOn } from "./services.js";
import { canOpen, cardHeader, clock, icon, lined, linkBadge, openLink, page, Sized, tag, waiting } from "./ui.js";

const small = (text) => div().text_size(11.5).text_color(C.label).child(text);

/** A card with a list that Jira or GitHub gave. `title`: [text, tooltip]. */
function listCard({ id, narrow, title, glyph, about, feed, list, none, row }) {
  const { state } = feed, asOf = state.asOf?.[list], items = state.lists?.[list]?.items ?? [];
  const [head, text] = feedEmpty(state, list, none);
  return card().id(`${id}-card`)
    .child(h_flex().flex_none().gap(8).items_center()
      .child(div().id(`${id}-title`).flex_1().min_w(0).tooltip(title[1] ?? title[0]).child(cardHeader(title[0], glyph)))
      .when(!narrow, (el) => el.child(small(about).flex_none()))
      .child(h_flex().id(`${id}-refresh`).size(28).flex_none().items_center().justify_center().rounded_full().cursor_pointer().hover((s) => s.bg(C.soft))
        .tooltip(state.loading ? "Loading…" : asOf ? `As of ${clock(asOf)}. Load again` : "Load again").accessibility_label("Load again").on_click((_e, cx) => feed.refresh(cx))
        .child(icon("refresh", 14, state.loading ? C.muted : C.charcoal))))
    .when(Boolean(state.problem), (el) => el.child(div().id(`${id}-problem`).flex_none().mt(8).px(12).py(7).rounded(12).bg(C.main).text_color(C.mainInk).text_size(12).child(state.problem ?? "")))
    .child(items.length ? v_flex().id(`${id}-list`).flex_1().min_h(0).mt(8).gap(2).overflow_y_scrollbar().mode("hover").children(lined(items.map(row)))
      : feedWaits(state, list) ? waiting()
      : v_flex().flex_1().min_h(0).items_center().justify_center().gap(4).child(div().text_size(14).font_medium().child(head)).child(small(text).text_center()));
}

/** A row that opens its page in the browser. */
const linkRow = (item, label) => {
  const el = v_flex().id(`row-${item.key}`).flex_none().px(8).py(7).gap(4).rounded(14).accessibility_label(label);
  return canOpen(item.url) ? el.cursor_pointer().hover((s) => s.bg(C.soft)).tooltip(`${label}\n${item.url}`).on_click((_e, cx) => openLink(item.url, cx)) : el;
};

const PHASE = { get todo() { return C.canvas; }, get doing() { return C.second; }, get done() { return C.main; } };

export class SprintCard extends Sized {
  constructor(cx) { super(); this.feed = new Feed(cx, sprint, () => page() === "board", () => jiraOn()); }

  row(t) {
    return linkRow(t, `${t.key}, ${t.title}, ${t.status}`)
      .child(h_flex().gap(8).items_center().child(div().flex_none().child(linkBadge(t.key, 12)))
        .when(Boolean(t.status), (el) => el.child(h_flex().flex_1().min_w(0).justify_end().child(h_flex().h(20).px(8).min_w(0).max_w(190).items_center().rounded_full().bg(PHASE[t.phase]).text_size(11).font_semibold().child(div().min_w(0).truncate().child(t.status))))))
      .child(div().text_size(13).font_medium().truncate().child(t.title));
  }

  render() {
    const found = this.feed.state.lists?.sprint, names = found?.names ?? [], done = found?.items.filter((t) => t.phase === "done").length ?? 0;
    return this.measure(listCard({ narrow: this.size?.width < 240, id: "sprint", title: [sprintLabel(names[0] ?? ""), names.join("\n") || undefined], glyph: "issue", feed: this.feed, list: "sprint",
      about: found ? `${done} of ${found.items.length}${found.more ? "+" : ""} done` : "", none: "You have no tickets in a running sprint.", row: (t) => this.row(t) }));
  }
}

const REVIEW = {
  get approved() { return ["Approved", C.main]; }, get changes() { return ["Changes requested", C.second]; },
  get waiting() { return ["Not approved", C.canvas]; },
};

export class MyPullsCard extends Sized {
  constructor(cx) { super(); this.feed = new Feed(cx, github(() => MINE, readMine), () => page() === "board"); }

  label({ name, color }) {
    return h_flex().h(18).px(7).gap(5).max_w(180).items_center().rounded_full().border_1().border_color(C.canvas).text_size(10.5)
      .child(div().size(7).flex_none().rounded_full().bg(color ?? C.muted)).child(div().min_w(0).truncate().child(name));
  }

  row(p, now) {
    const [said, color] = REVIEW[p.review];
    return linkRow(p, `${p.title}, ${p.draft ? "draft, " : ""}${said}`)
      .child(h_flex().gap(6).items_center().child(div().flex_1().min_w(0).truncate().text_size(13).font_medium().child(p.title))
        .when(p.draft, (el) => el.child(tag("Draft", C.canvas))).child(tag(said, color)))
      .child(h_flex().gap(8).items_center().child(h_flex().flex_1().min_w(0).child(linkBadge(p.url.replace("https://", ""), 12)))
        .child(small(`${stamp(p.updated, now)} · ${ago(p.updated, now)}`).flex_none()))
      .when(p.labels.length > 0, (el) => el.child(h_flex().flex_wrap().gap(5).children(p.labels.map((l) => this.label(l)))));
  }

  render() {
    const found = this.feed.state.lists?.mine, now = Date.now();
    return this.measure(listCard({ narrow: this.size?.width < 240, id: "pulls", title: ["My pull requests"], glyph: "pr", feed: this.feed, list: "mine",
      about: found ? (found.loaded < found.total ? `${found.loaded} of ${found.total} open` : `${found.items.length} open`) : "", none: "You have no open pull requests.", row: (p) => this.row(p, now) }));
  }
}
