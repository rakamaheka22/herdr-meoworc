import { Background, div, PathBuilder } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { C, seriesOn } from "./palette.js";

export const KIND = {
  get working() { return { label: "Working", bg: C.second }; },
  get needs() { return { label: "Needs you", bg: C.main }; },
  get idle() { return { label: "Idle", bg: C.charcoal }; },
};

export function pillBar(fraction, color) {
  const shown = seriesOn(color, C.soft);
  return div().h(10).w_full().flex_none().rounded_full().bg(C.soft)
    .when(fraction > 0, (el) => el.child(div().h(10).min_w(10).w(`${Math.round(fraction * 100)}%`).rounded_full().bg(shown)));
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
        return div().size(size).rounded_full().bg(on ? seriesOn(C.second, C.surface, 0.65) : C.soft).when(on && col !== currentColumn, (el) => el.opacity(0.65));
      }))));
}

/** The colour of each coding agent, on a dark card. */
export const AGENT_COLOR = { get opencode() { return C.main; }, get codex() { return C.second; }, get "claude-code"() { return C.onChrome; } };
/** One agent's colour for every chart mark and dot: adapted once against the bars' track (the dark raised surface),
 *  so the legend, the bars and the agent cards keep the very same colour. It reads on the darker chrome too. */
export const agentColour = (agent) => seriesOn(AGENT_COLOR[agent] ?? C.muted, C.charcoalRaised);
export const agentDot = (agent) => div().size(9).flex_none().rounded_full().bg(agentColour(agent));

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
            const color = agentColour(agent);
            return i === solid ? div().w_full().h(h).bg(color) : div().relative().w_full().h(h).child(stripes(color));
          }))))
      .child(div().h(14).text_size(11).text_color(i === solid ? C.onChrome : C.muted).child(labels[i].below))));
}

/** Counts for each day as bars side by side, on a white card. `series`: [{color, values}]. */
export function countBars({ id, series, labels, height, bg = C.surface }) {
  const most = Math.max(1, ...series.flatMap((s) => s.values)), many = labels.length > 7;
  return h_flex().w_full().items_end().gap(many ? 3 : 8).children(labels.map(({ below, tip }, i) =>
    v_flex().id(`${id}-${i}`).flex_1().min_w(0).gap(6).items_center().tooltip(tip).accessibility_label(tip)
      .child(h_flex().h(height).w_full().items_end().justify_center().gap(many ? 1 : 3).children(series.map(({ color, values }) =>
        div().flex_1().max_w(26).rounded(many ? 2 : 6).h(values[i] ? Math.max(4, Math.round((values[i] / most) * height)) : 3).bg(values[i] ? seriesOn(color, bg) : C.soft))))
      .child(div().h(14).whitespace_nowrap().text_size(11).text_color(C.label).child(below))));
}
