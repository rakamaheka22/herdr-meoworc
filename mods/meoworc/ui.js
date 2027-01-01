import { progressWords } from "./progress-model.js";
import { div, svg, image } from "gpui-kit";
import { h_flex, Input, InputState, TextView, v_flex } from "gpui-base";
import { layout, openOverlay, panes, run, setShared, settings } from "herdr";
import { C } from "./palette.js";
import { addresses, openable, preview } from "./cards-model.js";
import { blocks, toMarkdown } from "./text-model.js";
import { Typing } from "./model.js";

export const icon = (name, size, color) => svg(`mods/meoworc/icons/${name}.svg`).size(size).flex_none().text_color(color);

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

export function pill(id, label, { bg, fg, hover, icon: glyph, badge: count, height = 40, onClick }) {
  return h_flex().id(id).h(height).px(14).gap(10).items_center().rounded_full().bg(bg).text_color(fg)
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

/** One choice of a row of filters. */
export const filterPill = (id, label, count, on, onClick) =>
  h_flex().id(id).h(34).px(14).flex_none().items_center().rounded_full().bg(on ? C.charcoal : C.card).text_color(on ? C.card : C.charcoal)
    .text_size(13).font_medium().cursor_pointer().accessibility_label(count === null ? label : `${label}, ${count}`).on_click(onClick).gap(7).child(label)
    .when(Boolean(count), (el) => el.mr(0).pr(8).child(badge(count)));

/** A small button on a card. Without `onClick` it rests. `whole`: a long label takes more lines, for words that
 *  are sent as they are. */
export const button = (id, label, { strong, onClick, whole = false }) =>
  (whole ? h_flex().id(id).min_h(34).px(14).py(7).max_w_full().items_center().rounded(17) : h_flex().id(id).h(34).px(14).flex_none().max_w(320).items_center().rounded_full())
    .bg(strong ? C.charcoal : C.soft).text_color(strong ? C.card : C.charcoal).text_size(13).font_medium().accessibility_label(label)
    .when(!onClick, (el) => el.opacity(0.45)).when(Boolean(onClick), (el) => el.cursor_pointer().hover((s) => s.opacity(0.8)).on_click(onClick))
    .child(whole ? div().min_w(0).child(label) : div().min_w(0).truncate().child(label));

export const tag = (label, color) =>
  h_flex().h(20).px(8).flex_none().items_center().rounded_full().bg(color).text_size(11).font_semibold().child(label);

export const clock = (ms) => new Date(ms).toTimeString().slice(0, 5);

/** The rows of a list with a line between them. */
export const lined = (rows, color = C.line) => rows.map((el, i) => (i === rows.length - 1 ? el : v_flex().flex_none().pb(2).border_b_1().border_color(color).child(el)));

/** How far a worker is: a short bar and the words, for the lower right corner of its card, beside the time. */
export const progressMark = (p, dark = false) => h_flex().flex_none().gap(6).items_center()
  .child(div().w(38).h(5).flex_none().rounded_full().overflow_hidden().bg(dark ? `${C.muted}55` : C.canvas)
    .when(p.percent > 0, (el) => el.child(div().h(5).w(`${p.percent}%`).rounded_full().bg(dark ? C.lime : C.charcoal))))
  .child(div().flex_none().text_size(11).font_semibold().text_color(dark ? C.card : C.charcoal).child(progressWords(p)));

/** How a link looks: a light badge. */
export const linkBadge = (text, size = 12.5) => h_flex().min_w(0).max_w_full().px(8).py(1).rounded(8).bg(C.linkBack).text_size(size).text_color(C.link).child(div().min_w(0).truncate().underline().child(text));

/** An empty page's sentence. */
export const empty = (title, text) => v_flex().flex_1().items_center().justify_center().gap(6).rounded(22).bg(C.card)
  .child(div().text_size(18).font_medium().child(title)).child(div().max_w(420).text_center().text_size(13).text_color(C.label).child(text));

/** What stands where something is on its way. */
export const spinner = (size = 64) => svg("mods/meoworc/icons/spinner.svg").size(size).flex_none().text_color(C.lavender).spin(900);
/** The same inside a detail, below what is already known. */
export const waitingPart = () => h_flex().flex_none().py(24).justify_center().accessibility_label("Loading").child(spinner());
export const waiting = (text = "Loading…") => v_flex().flex_1().min_h(0).items_center().justify_center().gap(14).rounded(22).bg(C.card)
  .accessibility_label("Loading").child(spinner()).child(div().text_size(13).text_color(C.label).child(text));

/** Tracks an element's size in the px it draws with, whatever the zoom. */
export class Sized {
  constructor() { this.size = null; }
  measure(el) {
    return el.on_size_change(({ width, height }, cx) => {
      const zoom = settings().zoom ?? 1;
      this.size = { width: width / zoom, height: height / zoom };
      cx.notify();
    });
  }
}

/** A one-line text box. Give it to its page's Hold, and call `typing.begin()` at the start of each render. */
export class TextBox {
  constructor(placeholder, submit) {
    this.typing = new Typing();
    this.state = InputState.new({ value: "", placeholder });
    this.state.on("focus", () => { this.typing.focused = true; });
    this.state.on("blur", () => { this.typing.focused = false; });
    this.state.on("submit", (_e, cx) => submit(cx));
  }
  get value() { return this.state.value(); }
  set value(text) { this.state.set_value(text); }
  focus() { this.typing.take(); this.state.focus(); }
  draw(bg = C.soft) {
    this.typing.drawn();
    return Input.new(this.state).h(40).px(14).items_center().rounded_full().bg(bg).text_size(13).text_color(C.charcoal);
  }
}

/** Which item the Inbox shall open: { key, at }. Pages share nothing but this kind of value. */
export const INBOX_AT = "meoworc.inbox-at";
export function openInbox(key) {
  setShared(INBOX_AT, { key, at: Date.now() });
  showPage("inbox");
}

/** Where links may lead. Jira and Slack add theirs once they are known; the setup's own links are here. */
export const sites = new Set(["https://github.com", "https://id.atlassian.com", "https://docs.astral.sh", "https://www.python.org"]);
export const canOpen = (url) => openable(url, [...sites]);
export const openLink = (url, cx) => { if (openable(url, [...sites])) cx.open_url(url); };

const clean = new Map(); // id -> its last text: hovering draws a page many times
function cleaned(id, text, max, jira) {
  const known = clean.get(id);
  if (known?.text === text && known.max === max) return known.out;
  const out = blocks(preview(toMarkdown((text ?? "").slice(0, max * 4), { jira }), max));
  if (clean.size > 200) clean.clear();
  clean.set(id, { text, max, out });
  return out;
}

/** Text an agent or a stranger wrote, as Markdown. `jira`: it may hold Jira's own markup. */
export function prose(id, text, max, { jira = false } = {}) {
  // Links in a text take the theme's accent, which the layout makes purple. The light purple of linkBadge goes behind them.
  const view = (key, part) => addresses(part).reduce((el, [from, to]) => el.highlight_range(from, to, C.linkBack), TextView.markdown(key, part).raw_html(false).selectable(true).text_color(C.charcoal).on_link_click(openLink));
  const parts = cleaned(id, text, max, jira);
  if (parts.length === 1 && !parts[0].rows) return view(id, parts[0].text);
  return v_flex().gap(10).children(parts.map(({ text: part, rows }, i) => (rows ? table(rows, (n, cell) => view(`${id}-${i}-${n}`, cell)) : view(`${id}-${i}`, part))));
}

/** Herdr's own tables take the terminal's dark colours, which nobody can read on a white card. */
const table = (rows, cell) => v_flex().rounded(10).overflow_hidden().border_1().border_color(C.canvas).text_size(12.5)
  .children(rows.slice(0, 60).map((row, y) => h_flex().items_stretch().bg(y ? C.card : C.soft).when(y > 0, (el) => el.border_t_1().border_color(C.canvas)).when(y === 0, (el) => el.font_semibold())
    .children(row.slice(0, 12).map((text, x) => div().flex_1().min_w(0).px(10).py(6).child(cell(`${y}-${x}`, text))))))
  .when(rows.length > 60, (el) => el.child(div().px(10).py(6).text_color(C.label).child(`${rows.length - 60} more rows`)));
