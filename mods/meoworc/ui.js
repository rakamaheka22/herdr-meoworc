import { progressWords } from "./progress-model.js";
import { div, svg, image } from "gpui-kit";
import { h_flex, Input, InputState, TextView, v_flex } from "gpui-base";
import { layout, openOverlay, panes, run, setShared, settings } from "herdr";
import { C, over, seriesOn } from "./palette.js";
import { addresses, openable, preview } from "./cards-model.js";
import { blocks, toMarkdown } from "./text-model.js";
import { Typing, windowPx } from "./model.js";
import { EXAMPLES, FIRST_START, INSTALL } from "./setup-model.js";

/** A length or position Herdr reports in window px (zoom included), as script px, with the zoom of settings now. */
export const scriptPx = (value) => windowPx(value, settings().zoom);

export const icon = (name, size, color) => svg(`mods/meoworc/icons/${name}.svg`).size(size).flex_none().text_color(color);

/** A program's own icon: one-colour glyphs take `color`, the rest keep theirs. */
export function programIcon(program, size, color) {
  if (!program?.icon) return icon("terminal", size, color);
  return program.tint ? svg(program.icon).size(size).flex_none().text_color(color) : image(program.icon).w(size).h(size).flex_none();
}

// The bars around controls drag the window; controls keep their own presses.
export const stop = (_e, cx) => cx.stop_propagation();

export function badge(n, { bg = C.main, fg = C.mainInk } = {}) {
  return h_flex().h(20).min_w(20).px(6).flex_none().items_center().justify_center().rounded_full()
    .bg(bg).text_color(fg).text_size(11).font_semibold().child(String(n));
}

export const STATUS = {
  get working() { return ["Working", C.second]; }, get blocked() { return ["Needs you", C.main]; },
  get done() { return ["Finished", C.main]; }, get idle() { return ["Idle", C.muted]; },
};

/** An agent's status in words. Idle stays quiet, on either background. */
export function statusBadge(status, { dark } = {}) {
  const [label, color] = STATUS[status] ?? [];
  if (!label) return div();
  const quiet = status === "idle";
  return h_flex().h(18).px(7).flex_none().items_center().rounded_full().text_size(10.5).font_semibold()
    .bg(quiet ? (dark ? C.chromeRaised : C.soft) : color)
    .text_color(quiet ? (dark ? C.chromeIdle : C.label) : color === C.main ? C.mainInk : C.secondInk).child(label);
}

export function pill(id, label, { bg, fg, hover, icon: glyph, badge: count, height = 40, onClick }) {
  const el = h_flex().id(id).h(height).px(14).gap(10).items_center().rounded_full().bg(bg).text_color(fg)
    .text_size(13.5).font_medium().accessibility_label(label)
    .on_mouse_down("left", stop)
    .when(Boolean(glyph), (el2) => el2.child(icon(glyph, 17, fg)))
    .child(div().flex_1().min_w(0).truncate().child(label))
    .when(count > 0, (el2) => el2.child(badge(count)));
  // Herdr throws when on_click gets anything but a function: a resting pill gets no on_click at all.
  return typeof onClick === "function" ? el.cursor_pointer().hover((s) => s.bg(hover ?? bg)).on_click(onClick) : el;
}

export const iconCircle = (name, { dark } = {}) =>
  h_flex().size(32).flex_none().items_center().justify_center().rounded_full().bg(dark ? C.chromeRaised : C.soft)
    .child(icon(name, 16, dark ? C.onChrome : C.ink));

export const cardHeader = (title, glyph, { dark } = {}) =>
  h_flex().h(32).flex_none().gap(10).items_center().child(iconCircle(glyph, { dark }))
    .child(div().flex_1().min_w(0).truncate().text_size(14).font_semibold().text_color(dark ? C.onChrome : C.ink).child(title));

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
    .text_size(13).font_medium().accessibility_label(count === null ? label : `${label}, ${count}`).gap(7).child(label)
    .when(typeof onClick === "function", (el) => el.cursor_pointer().on_click(onClick))
    .when(Boolean(count), (el) => el.mr(0).pr(8).child(badge(count)));

/** A small button on a card. Without `onClick` it rests. `whole`: a long label takes more lines, for words that
 *  are sent as they are. */
export const button = (id, label, { strong, onClick, whole = false }) =>
  (whole ? h_flex().id(id).min_h(34).px(14).py(7).max_w_full().items_center().rounded(17) : h_flex().id(id).h(34).px(14).flex_none().max_w(320).items_center().rounded_full())
    .bg(strong ? C.charcoal : C.soft).text_color(strong ? C.card : C.charcoal).text_size(13).font_medium().accessibility_label(label)
    .when(!onClick, (el) => el.opacity(0.45)).when(Boolean(onClick), (el) => el.cursor_pointer().hover((s) => s.opacity(0.8)).on_click(onClick))
    .child(whole ? div().min_w(0).child(label) : div().min_w(0).truncate().child(label));

export const tag = (label, color) =>
  h_flex().h(20).px(8).flex_none().items_center().rounded_full().bg(color)
    .text_color(color === C.main ? C.mainInk : color === C.second ? C.secondInk : C.charcoal).text_size(11).font_semibold().child(label);

export const clock = (ms) => new Date(ms).toTimeString().slice(0, 5);

/** The rows of a list with a line between them. */
export const lined = (rows, color = C.line) => rows.map((el, i) => (i === rows.length - 1 ? el : v_flex().flex_none().pb(2).border_b_1().border_color(color).child(el)));

/** How far a worker is: a short bar and the words, for the lower right corner of its card, beside the time.
 *  `dark`: on the fixed dark chrome. `ink`: a fixed ink for the shown (white) row, where the page ink does not read. */
export const progressMark = (p, dark = false, ink = null) => {
  const track = `${C.muted}55`;
  return h_flex().flex_none().gap(6).items_center()
    .child(div().w(38).h(5).flex_none().rounded_full().overflow_hidden().bg(dark ? track : C.canvas)
      .when(p.percent > 0, (el) => el.child(div().h(5).w(`${p.percent}%`).rounded_full().bg(dark ? seriesOn(C.main, over(track, C.chrome)) : C.charcoal))))
    .child(div().flex_none().text_size(11).font_semibold().text_color(ink ?? (dark ? C.onChrome : C.charcoal)).child(progressWords(p)));
};

/** How a link looks: a light badge. Its background is the wash of the own link colour; `linkBack` stays the
 *  original highlight that links inside messages keep. */
export const linkBadge = (text, size = 12.5) => h_flex().min_w(0).max_w_full().px(8).py(1).rounded(8).bg(C.linkWash).text_size(size).text_color(C.link).child(div().min_w(0).truncate().underline().child(text));

/** An empty page's sentence. */
export const empty = (title, text) => v_flex().flex_1().items_center().justify_center().gap(6).rounded(22).bg(C.card)
  .child(div().text_size(18).font_medium().child(title)).child(div().max_w(420).text_center().text_size(13).text_color(C.label).child(text));

/** What stands where something is on its way. */
export const spinner = (size = 64) => svg("mods/meoworc/icons/spinner.svg").size(size).flex_none().text_color(seriesOn(C.second, C.card)).spin(900);
/** The same inside a detail, below what is already known. */
export const waitingPart = () => h_flex().flex_none().py(24).justify_center().accessibility_label("Loading").child(spinner());
export const waiting = (text = "Loading…") => v_flex().flex_1().min_h(0).items_center().justify_center().gap(14).rounded(22).bg(C.card)
  .accessibility_label("Loading").child(spinner()).child(div().text_size(13).text_color(C.label).child(text));

/** Tracks an element's size in the px it draws with, whatever the zoom. */
export class Sized {
  constructor() { this.size = null; }
  measure(el) {
    return el.on_size_change(({ width, height }, cx) => {
      const zoom = settings().zoom;
      this.size = { width: windowPx(width, zoom), height: windowPx(height, zoom) };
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

/** Which pull request the Pull requests page shall open: { key, at }. */
export const PR_AT = "meoworc.pr-at";
export function openPull(key) {
  setShared(PR_AT, { key, at: Date.now() });
  showPage("pr");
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

/** Text an agent or a stranger wrote, as Markdown. `jira`: it may hold Jira's own markup. `ink`: the text
 *  colour of the surface it sits on (page ink by default, Main's ink inside a Main bubble). */
export function prose(id, text, max, { jira = false, ink = C.charcoal } = {}) {
  // Links in a text take the theme's accent, which the layout makes purple. The light purple of linkBadge goes behind them.
  const view = (key, part) => addresses(part).reduce((el, [from, to]) => el.highlight_range(from, to, C.linkBack), TextView.markdown(key, part).raw_html(false).selectable(true).text_color(ink).on_link_click(openLink));
  const parts = cleaned(id, text, max, jira);
  if (parts.length === 1 && !parts[0].rows) return view(id, parts[0].text);
  return v_flex().gap(10).children(parts.map(({ text: part, rows }, i) => (rows ? table(rows, (n, cell) => view(`${id}-${i}-${n}`, cell)) : view(`${id}-${i}`, part))));
}

/** Herdr's own tables take the terminal's dark colours, which nobody can read on a white card. */
const table = (rows, cell) => v_flex().rounded(10).overflow_hidden().border_1().border_color(C.canvas).text_size(12.5)
  .children(rows.slice(0, 60).map((row, y) => h_flex().items_stretch().bg(y ? C.card : C.soft).when(y > 0, (el) => el.border_t_1().border_color(C.canvas)).when(y === 0, (el) => el.font_semibold())
    .children(row.slice(0, 12).map((text, x) => div().flex_1().min_w(0).px(10).py(6).child(cell(`${y}-${x}`, text))))))
  .when(rows.length > 60, (el) => el.child(div().px(10).py(6).text_color(C.label).child(`${rows.length - 60} more rows`)));


/** "You are set up. Meet C.A.T, your coordinator.": the three steps to start, drawn by the closing
 *  screen of the setup and by the empty Inbox. `mode`: "after" has the box, examples and Later;
 *  "inbox" has Open C.A.T. With no agent, it says to install one and offers no button that cannot work. */
export function startSteps({ mode = "after", box = null, error = "", busy = false, install = false, onSend, onLater, onOpen } = {}) {
  const steps = [
    ["1", "Tell C.A.T a goal", "in your own words, and which project folder it is about"],
    ["2", "Press Start", "C.A.T puts a plan in your Inbox; no worker opens before you press it"],
    ["3", "Answer in the Inbox", "questions and finished work come there"],
  ];
  const after = mode === "after";
  return v_flex().id("start-steps").gap(12).max_w(540).items_stretch()
    .child(div().text_size(18).font_medium().child("You are set up. Meet C.A.T, your coordinator."))
    .child(v_flex().gap(8).children(steps.map(([n, title, text]) => h_flex().gap(10).items_start()
      .child(div().flex_none().w(18).text_size(13).font_semibold().text_color(C.label).child(n))
      .child(v_flex().gap(1)
        .child(div().text_size(13.5).font_medium().child(title))
        .child(div().text_size(12.5).text_color(C.label).child(text))))))
    .when(install, (el) => el.child(div().id("start-install").text_size(13).child(INSTALL)))
    .when(!install && after, (el) => el.child(v_flex().gap(8)
      .child(div().text_size(13).font_medium().child("What should C.A.T do first?"))
      .child(box ? box.draw() : div())
      .child(h_flex().flex_wrap().gap(6).children(EXAMPLES.map(([label, text], i) => pill(`start-example-${i}`, label, {
        bg: C.soft, fg: C.charcoal, hover: C.canvas, height: 32, onClick: (_e, cx) => { if (box) { box.value = text; cx.notify(); } },
      }))))
      .child(div().text_size(12).text_color(C.label).child(FIRST_START))))
    .when(!install && !after, (el) => el.child(div().text_size(12).text_color(C.label).child(FIRST_START)))
    .when(Boolean(error), (el) => el.child(div().id("start-error").text_size(12.5).font_medium().child(error)))
    .when(after, (el) => el.child(h_flex().flex_none().justify_end().gap(8)
      .child(pill("start-later", "Later", { bg: C.soft, fg: C.charcoal, onClick: onLater }))
      .when(!install, (e2) => e2.child(pill("start-send", busy ? "Sending…" : "Send and open C.A.T", { bg: C.charcoal, fg: C.card, hover: C.primaryHover, onClick: onSend })))))
    .when(!after && !install, (el) => el.child(h_flex().flex_none().justify_center()
      .child(pill("start-open", "Open C.A.T", { bg: C.charcoal, fg: C.card, hover: C.primaryHover, icon: "coordinator", onClick: onOpen }))));
}
