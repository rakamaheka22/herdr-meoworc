import { div, svg, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { layout, openOverlay, panes, run } from "herdr";
import { C } from "./palette.js";

export const icon = (name, size, color) => svg(`mods/modern-bento/icons/${name}.svg`).size(size).flex_none().text_color(color);

/** A program's own icon: one-colour glyphs take `color`, the rest keep theirs. */
export function programIcon(program, size, color) {
  if (!program?.icon) return icon("terminal", size, color);
  return program.tint ? svg(program.icon).size(size).flex_none().text_color(color) : image(program.icon).w(size).h(size).flex_none();
}

// The bars around controls drag the window; controls keep their own presses.
export const stop = (_e, cx) => cx.stop_propagation();

export function badge(n, { bg = C.lime, fg = C.charcoal } = {}) {
  return h_flex().h(20).min_w(20).px(6).flex_none().items_center().justify_center().rounded_full()
    .bg(bg).text_color(fg).text_size(11).font_semibold().child(String(n));
}

export const STATUS = {
  working: ["Working", C.lavender], blocked: ["Needs you", C.lime], done: ["Finished", C.lime], idle: ["Idle", C.muted],
};

/** An agent's status in words. Idle stays quiet, on either background. */
export function statusBadge(status, { dark } = {}) {
  const [label, color] = STATUS[status] ?? [];
  if (!label) return div();
  const quiet = status === "idle";
  return h_flex().h(18).px(7).flex_none().items_center().rounded_full().text_size(10.5).font_semibold()
    .bg(quiet ? (dark ? C.charcoalRaised : C.soft) : color).text_color(quiet ? (dark ? "#C9CBD0" : C.label) : C.charcoal).child(label);
}

export function pill(id, label, { bg, fg, hover, icon: glyph, badge: count, onClick }) {
  return h_flex().id(id).h(40).px(14).gap(10).items_center().rounded_full().bg(bg).text_color(fg)
    .text_size(13.5).font_medium().cursor_pointer().hover((s) => s.bg(hover ?? bg)).accessibility_label(label)
    .on_mouse_down("left", stop).on_click(onClick)
    .when(Boolean(glyph), (el) => el.child(icon(glyph, 17, fg)))
    .child(div().flex_1().min_w(0).truncate().child(label))
    .when(count > 0, (el) => el.child(badge(count)));
}

export const iconCircle = (name, { dark } = {}) =>
  h_flex().size(32).flex_none().items_center().justify_center().rounded_full().bg(dark ? C.charcoalRaised : C.soft)
    .child(icon(name, 16, dark ? C.card : C.charcoal));

export const cardHeader = (title, glyph, { dark } = {}) =>
  h_flex().h(32).flex_none().gap(10).items_center().child(iconCircle(glyph, { dark }))
    .child(div().flex_1().min_w(0).truncate().text_size(14).font_semibold().text_color(dark ? C.card : C.charcoal).child(title));

export function findNode(node, id) {
  if (!node) return null;
  if (node.id === id) return node;
  for (const child of node.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

/** "board", "inbox" or "work"; null when there is no window (`herdr-app check`). */
export const page = () => findNode(layout(), "pages")?.active ?? null;
export const showPage = (name) => run("layout.select", { stack: "pages", child: name });

/** Shows a tab at full size. Work comes first: while the Board shows, Herdr gives
 *  the keyboard straight back to the agent there, undoing the choice of a plain shell. */
export function openTab(id) {
  showPage("work");
  run("tab.select", { id });
  // Selecting the tab that already was selected moves no focus: ask for its pane.
  const pane = panes().find((p) => p.tab === id && p.focused)?.pane;
  if (pane) run("pane.focus", { pane });
}

/** On Work, for the same reason: the new tab starts as a plain shell. */
export function newWorker() {
  showPage("work");
  openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 });
}
