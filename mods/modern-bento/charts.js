import { Background, div, PathBuilder } from "gpui-kit";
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

/** The colour of each coding agent, on a dark card. */
export const AGENT_COLOR = { opencode: C.lime, codex: C.lavender, "claude-code": C.card };
export const agentDot = (agent) => div().size(9).flex_none().rounded_full().bg(AGENT_COLOR[agent] ?? C.muted);

/** Stripes that fill their parent. Only a painted shape can have a pattern, not a div. */
const stripes = (color) => globalThis.window.paint_path(PathBuilder.fill().add_polygon([[0, 0], ["100%", 0], ["100%", "100%"], [0, "100%"]], true).build(), Background.pattern_slash(color, 2, 5)).absolute().inset_0().size_full();

/** One bar for each day, of parts in the agents' colours. All but the `solid` one are striped.
 *  `bars`: from barHeights(). `labels`: [{below, tip}] for each. */
export function stripedBars({ bars, labels, height, solid }) {
  return h_flex().w_full().items_end().gap(bars.length > 7 ? 4 : 10).children(bars.map((parts, i) =>
    v_flex().id(`day-${i}`).flex_1().min_w(0).gap(6).items_center().tooltip(labels[i].tip).accessibility_label(labels[i].tip)
      .child(v_flex().h(height).w_full().justify_end()
        .child(v_flex().w_full().overflow_hidden().rounded(bars.length > 7 ? 4 : 10).bg(C.charcoalRaised).when(!parts.length, (el) => el.h(3))
          .children([...parts].reverse().map(({ agent, h }) => {
            const color = AGENT_COLOR[agent] ?? C.muted;
            return i === solid ? div().w_full().h(h).bg(color) : div().relative().w_full().h(h).child(stripes(color));
          }))))
      .child(div().h(14).text_size(11).text_color(i === solid ? C.card : C.muted).child(labels[i].below))));
}

/** Counts for each day as bars side by side, on a white card. `series`: [{color, values}]. */
export function countBars({ id, series, labels, height }) {
  const most = Math.max(1, ...series.flatMap((s) => s.values)), many = labels.length > 7;
  return h_flex().w_full().items_end().gap(many ? 3 : 8).children(labels.map(({ below, tip }, i) =>
    v_flex().id(`${id}-${i}`).flex_1().min_w(0).gap(6).items_center().tooltip(tip).accessibility_label(tip)
      .child(h_flex().h(height).w_full().items_end().justify_center().gap(many ? 1 : 3).children(series.map(({ color, values }) =>
        div().flex_1().max_w(26).rounded(many ? 2 : 6).h(values[i] ? Math.max(4, Math.round((values[i] / most) * height)) : 3).bg(values[i] ? color : C.soft))))
      .child(div().h(14).whitespace_nowrap().text_size(11).text_color(C.label).child(below))));
}
