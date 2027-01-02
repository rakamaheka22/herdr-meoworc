// A list of short cards beside the one that is open. Pages give the rows and draw the detail.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { C, originalLook } from "./palette.js";
import { button, canOpen, lined, linkBadge, openLink, tag } from "./ui.js";

export const WIDE = 760; // px, below which the list and the detail take turns
const small = (text, color = C.label) => div().min_w(0).truncate().text_size(12).text_color(color).child(text);

/** Puts away what was typed for the open item, and brings back what was typed for the next.
 *  `choice`: gives the page's Choice, before and after the change. */
export function turn(box, choice, change) {
  const before = choice();
  before.text = box.value;
  const key = before.item?.key;
  change();
  if (choice() !== before || choice().item?.key !== key) box.value = choice().text;
}

/** One short card. `tags`: [[label, color]]. `card`: it sits on a card already (the Board's list card), so it
 *  takes a line to be told from that card; the page list stands on the grey canvas and needs none. */
export const row = ({ id, title, facts, tags = [], age, on, onClick, card = false }) =>
  v_flex().id(id).flex_none().p(10).gap(5).rounded(14).cursor_pointer().bg(on ? C.main : C.card).text_color(on ? C.mainInk : C.charcoal)
    .when(card, (el) => el.border_1().border_color(C.line))
    .hover((s) => s.bg(on ? C.main : C.soft))
    .accessibility_label([...tags.map(([label]) => label), title, facts].filter(Boolean).join(", "))
    .when(typeof onClick === "function", (el) => el.on_click(onClick))
    .when(tags.length > 0 || Boolean(age), (el) => el.child(h_flex().gap(6).items_center().children(tags.map(([label, color]) => tag(label, on && color === C.main ? C.card : color)))
      .child(div().flex_1()).child(small(age ?? "", on ? C.mainInk : C.label).flex_none())))
    .child(div().text_size(13.5).font_semibold().child(title))
    .when(Boolean(facts), (el) => el.child(small(facts ?? "", on ? C.mainInk : C.label)));

/** A part of a detail under its own small title. */
export const section = (title, ...parts) => v_flex().flex_none().gap(6).child(div().text_size(11.5).font_semibold().text_color(C.label).child(title)).children(parts);

/** Label and value lines, such as Branch and Author. Those without a value are left out. */
export const factLines = (list) => v_flex().flex_none().gap(5).children(list.filter(([, value]) => Boolean(value)).map(([label, value]) =>
  h_flex().gap(8).items_start().text_size(12.5).child(div().w(74).flex_none().text_color(C.label).child(label)).child(div().flex_1().min_w(0).child(value))));

/** An address, to press where links may lead there. */
export const link = (id, url, label = url.replace(/^https:\/\//, "")) => (canOpen(url) ? open(id, url, label) : div().text_size(12.5).text_color(C.label).child(url));
// 1.1.1 dims the link to 70% on hover; that drops it below 4.5:1, so elsewhere the badge takes the card colour instead.
const open = (id, url, label) => {
  const hovered = originalLook() ? null : linkBadge(label).hover((s) => s.bg(C.card));
  return h_flex().id(id).min_w(0).cursor_pointer()
    .when(originalLook(), (el) => el.hover((s) => s.opacity(0.7))).when(!originalLook(), (el) => el.hover((s) => s.bg(C.card)))
    .tooltip(url).accessibility_label(`Open ${label}`).on_click((_e, cx) => openLink(url, cx)).child(hovered ?? linkBadge(label));
};

/** The detail's card: `body` scrolls, `foot` stays below it. */
export const detail = ({ id, title, body, foot = [] }) =>
  v_flex().size_full().min_w(0).min_h(0).p(16).gap(12).rounded(22).bg(C.card)
    .child(div().flex_none().text_size(17).font_semibold().child(title))
    .child(v_flex().id(id).flex_1().min_h(0).gap(16).overflow_y_scrollbar().mode("hover").text_size(13).children(body))
    .children(foot);

/** `items` drawn with `row(item, on)`, and `open(item)` beside them. */
export function splitView({ id, choice, width, items, row: draw, open }) {
  const wide = (width ?? WIDE) >= WIDE, { item, listing } = choice;
  const list = v_flex().min_h(0).p(8).rounded(22).bg(C.card).child(v_flex().id(`${id}-list`).flex_1().min_h(0).gap(2).overflow_y_scrollbar().mode("hover")
    .children(lined(items.map((i) => draw(i, wide && i.key === item?.key)))));
  const beside = item !== null && (wide || !listing);
  return h_flex().flex_1().min_h(0).gap(12).items_stretch()
    .when(wide || !beside, (el) => el.child(wide ? list.w(316).flex_none() : list.flex_1()))
    .when(beside, (el) => el.child(v_flex().flex_1().min_w(0).min_h(0).gap(8)
      .when(!wide, (e) => e.child(h_flex().flex_none().child(button(`${id}-back`, "Back", { onClick: (_e, cx) => { choice.listing = true; cx.notify(); } }))))
      .child(div().flex_1().min_h(0).child(beside ? open(item) : div()))));
}
