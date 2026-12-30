import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { C } from "./palette.js";
import { clock, filterPill, icon } from "./ui.js";

const count = (list) => (list?.more ? `${list.items.length}+` : list?.items.length ?? 0);

/** How old a list is, and a button to load it again. */
export const feedAge = (text, loading, refresh) => h_flex().ml_auto().flex_none().gap(8).items_center().child(div().text_size(12).text_color(C.label).child(text))
  .child(h_flex().id("refresh").size(34).flex_none().items_center().justify_center().rounded_full().bg(C.card).cursor_pointer().hover((s) => s.opacity(0.8))
    .tooltip("Load again").accessibility_label("Load again").on_click(refresh).child(icon("refresh", 16, loading ? C.muted : C.charcoal)));

/** The filters of a page that shows GitHub or Jira, how old its lists are, and what went wrong. */
export function feedBar({ feed, filters, chosen, choose, before }) {
  const { lists, asOf, loading, problem } = feed.state;
  const list = lists?.[chosen];
  const part = list?.more ? `${list.loaded} or more · ` : list && list.loaded < list.total ? `${list.loaded} of ${list.total} · ` : "";
  const age = loading ? "Loading…" : asOf?.[chosen] ? `as of ${clock(asOf[chosen])}` : "";
  return v_flex().flex_none().gap(12)
    .child(h_flex().flex_wrap().gap(6).items_center()
      .when(Boolean(before), (el) => el.child(before ?? div()))
      .children(Object.entries(filters).map(([key, label]) => filterPill(`filter-${key}`, label, count(lists?.[key]), key === chosen, (_e, cx) => choose(key, cx))))
      .child(feedAge(part + age, loading, (_e, cx) => feed.refresh(cx))))
    .when(Boolean(problem), (el) => el.child(h_flex().px(16).py(10).rounded(22).bg(C.lime).text_size(13).child(div().min_w(0).child(problem ?? ""))));
}

/** What to say where a list has nothing. */
export const feedEmpty = ({ lists, loading, problem }, chosen, none) =>
  lists?.[chosen] ? ["Nothing here", none] : problem ? ["No list yet", "It loads again every 5 minutes, or with the button above."] : loading ? ["Loading", "This can take some seconds."] : ["No list yet", "It loads in a moment."];
