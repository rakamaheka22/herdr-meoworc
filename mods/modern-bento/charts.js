import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { C } from "./palette.js";

export const KIND = {
  working: { label: "Working", bg: C.lavender, fg: C.charcoal },
  needs: { label: "Needs you", bg: C.lime, fg: C.charcoal },
  idle: { label: "Idle", bg: C.charcoal, fg: C.card },
};

/** Overlapping circles placed by model.bubbles(), each ringed in the card's white. */
export function bubbleChart(items) {
  return div().relative().size_full().children(items.map(({ kind, value, x, y, r }) => {
    const { label, bg, fg } = KIND[kind];
    // Two circles, not a border: a border lets the fill bleed through at its outer edge.
    return h_flex().absolute().left(x - r).top(y - r).size(r * 2).items_center().justify_center().rounded_full().bg(C.card)
      .child(v_flex().size(r * 2 - 6).items_center().justify_center().rounded_full().bg(bg).text_color(fg)
        .child(div().text_size(Math.max(16, r * 0.62)).line_height(1.1).font_medium().child(String(value)))
        .when(r >= 40, (el) => el.child(div().text_size(12).opacity(0.75).child(label))));
  }));
}

export function pillBar(fraction, color) {
  return div().h(10).w_full().flex_none().rounded_full().bg(C.soft)
    .when(fraction > 0, (el) => el.child(div().h(10).min_w(10).w(`${Math.round(fraction * 100)}%`).rounded_full().bg(color)));
}

const ROWS = 7;

/** Twelve columns of dots, one per two hours. `counts` are the exact numbers for the tooltips. */
export function dotMatrix(heights, counts, size, currentColumn) {
  const hour = (n) => String(n).padStart(2, "0") + ":00";
  return h_flex().w_full().justify_between().children(heights.map((height, col) =>
    v_flex().id(`hours-${col}`).gap(Math.round(size / 3)).items_center()
      .tooltip(`${hour(col * 2)}–${hour((col * 2 + 2) % 24)}: ${counts[col]} ${counts[col] === 1 ? "change" : "changes"}`)
      .children(Array.from({ length: ROWS }, (_, i) => {
        const on = ROWS - i <= height;
        return div().size(size).rounded_full().bg(on ? C.lavender : C.soft).when(on && col !== currentColumn, (el) => el.opacity(0.65));
      }))));
}
