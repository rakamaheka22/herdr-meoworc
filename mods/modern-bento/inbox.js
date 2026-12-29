import { div } from "gpui-kit";
import { h_flex, Input, InputState, TextView, v_flex } from "gpui-base";
import { home } from "herdr";
import { C } from "./palette.js";
import { Asking } from "./asking.js";
import { inboxItems, preview } from "./cards-model.js";
import { crewRows, everyone, openWorker } from "./crew.js";
import { cardActions, Cards, openCard } from "./harness.js";
import { ago, shortFolder } from "./model.js";
import { coordinator, openCoordinator } from "./coordinator.js";
import { openSetup } from "./setup.js";
import { button, filterPill, page, pill, programIcon } from "./ui.js";
import { Hold } from "./watch.js";

const FILTERS = { all: "All", plan: "Plans", question: "Questions", waiting: "Waiting", done: "Done" };
const TAG = { plan: ["Plan", C.lavender], question: ["Question", C.lime], waiting: ["Waiting", C.lime], done: ["Done", C.soft], broken: ["Cannot read", C.soft] };
const LONG = 600; // characters of a card's text shown before "Open file"

export class InboxPage {
  constructor(cx) {
    this.cards = new Cards(cx);
    this.filter = "all";
    this.busy = new Set(); // keys of cards whose button was pressed
    this.errors = new Map();
    this.writing = null; // the key of the card being replied to
    this.typing = false;
    this.input = InputState.new({ value: "", placeholder: "Write to the coordinator" });
    this.input.on("focus", () => { this.typing = true; });
    this.input.on("blur", () => { this.typing = false; });
    this.input.on("submit", (_e, cx) => this.reply(cx));
    this.asking = new Asking();
    this.tasking = false;
    this.task = InputState.new({ value: "", placeholder: "Give the coordinator a task" });
    this.task.on("focus", () => { this.tasking = true; });
    this.task.on("blur", () => { this.tasking = false; });
    this.task.on("submit", (_e, cx) => this.give(cx));
    this.hold = new Hold(cx, () => page() === "inbox", () => this.typing || this.tasking);
  }

  /** Runs one button of one card. Its buttons stay off until the card is gone or it failed. */
  act(item, cx, work) {
    if (this.busy.has(item.key)) return;
    this.busy.add(item.key);
    this.errors.delete(item.key);
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const result = await work(cardActions());
        if (result?.failed?.length) this.notice = `Could not open ${result.failed.join(", ")}: ${result.reason} The coordinator will be told.`;
        if (this.writing === item.key) this.stopWriting();
      } catch (e) {
        this.errors.set(item.key, e.message);
      }
      await this.cards.reload(cx);
      const lost = this.errors.get(item.key);
      if (lost && !this.cards.list.some((c) => c.name === item.name && c.answer === null && c.started === null)) this.notice = lost; // its card is not listed any more
      this.busy.delete(item.key);
      cx.notify();
    });
  }

  /** Sends a new task. Its text stays in the box when it could not be kept. */
  give(cx) {
    const words = this.task.value();
    if (this.giving || !words.trim()) return;
    this.giving = true;
    cx.spawn(async (cx) => {
      const kept = await this.asking.send(cx, "task", null, words);
      this.giving = false;
      if (kept && this.task.value() === words) this.task.set_value("");
      this.notice = kept ? "The coordinator will answer with a plan or a question here." : this.asking.notice;
      cx.notify();
    });
  }

  reply(cx) {
    const item = this.items.find((i) => i.key === this.writing);
    const text = this.input.value();
    if (item && text.trim()) this.act(item, cx, (a) => a.answer(item, text));
  }

  /** The box goes away without a blur event. */
  stopWriting() {
    this.writing = null;
    this.typing = false;
  }

  write(item, cx) {
    this.writing = this.writing === item.key ? null : item.key;
    this.input.set_value("");
    if (this.writing) this.input.focus(); else this.typing = false;
    cx.notify();
  }

  button(item, id, label, { strong, onClick }) {
    return button(`${item.key}-${id}`, label, { strong, onClick: this.busy.has(item.key) ? null : onClick });
  }

  buttons(item) {
    const b = (id, label, onClick, strong) => this.button(item, id, label, { strong, onClick });
    const answer = (text) => (_e, cx) => this.act(item, cx, (a) => a.answer(item, text));
    const dismiss = (label) => b("dismiss", label, (_e, cx) => this.act(item, cx, (a) => a.dismiss(item)));
    const write = (label) => b("write", label, (_e, cx) => this.write(item, cx));
    if (item.broken) return [b("open", "Open file", () => openCard(item.name))];
    if (item.kind === "waiting") return [b("open", "Open", () => {
      const row = crewRows().find((r) => r.address === item.agent.address);
      if (row) openWorker(row.kind === "tab" ? { ...row, kind: "agent" } : row);
    }, true)];
    const more = item.body.length > LONG ? [b("file", "Open file", () => openCard(item.name))] : [];
    if (item.kind === "plan") {
      const n = item.workers.length;
      return [b("start", n === 1 ? "Start 1 worker" : `Start ${n} workers`, (_e, cx) => this.act(item, cx, (a) => a.start(item)), true), write("Change…"), dismiss("Dismiss"), ...more];
    }
    const replies = item.replies.map((r, i) => b(`reply-${i}`, r, answer(r), i === 0));
    return item.kind === "done" ? [...replies, b("ok", "OK", answer("OK"), !replies.length), write("Reply…"), ...more] : [...replies, write("Reply…"), dismiss("Dismiss"), ...more];
  }

  worker(w) {
    return h_flex().px(12).py(8).gap(10).items_start().rounded(14).bg(C.soft)
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(h_flex().gap(8).items_center().text_size(13)
          .child(div().flex_none().font_semibold().child(w.name))
          .child(div().min_w(0).truncate().text_size(12).text_color(C.label).child(`${w.agent} · ${shortFolder(w.folder, home())}`)))
        .child(div().text_size(12.5).child(w.task)));
  }

  card(item, now) {
    const [tag, color] = TAG[item.broken ? "broken" : item.kind];
    const agent = item.agent && crewRows().find((r) => r.address === item.agent.address);
    const title = item.broken ? item.name : agent ? `${agent.name} is waiting in its terminal` : item.title ?? "An agent is waiting";
    const text = item.broken ? item.reason : item.kind === "waiting" ? agent?.task : item.body?.trim();
    const error = this.errors.get(item.key);
    return v_flex().id(item.key).flex_none().p(16).gap(12).rounded(22).bg(C.card)
      .child(h_flex().gap(10).items_start()
        .child(h_flex().h(20).px(8).mt(1).flex_none().items_center().rounded_full().bg(color).text_size(11).font_semibold().child(tag))
        .when(Boolean(agent), (el) => el.child(div().mt(3).child(programIcon(agent ?? {}, 15, C.charcoal))))
        .child(div().flex_1().min_w(0).text_size(15).font_semibold().child(title))
        .child(div().flex_none().mt(2).text_size(12).text_color(C.label).child([item.from, ago(item.created, now)].filter(Boolean).join(" · "))))
      .when(Boolean(text), (el) => el.child(div().text_size(13).child(TextView.markdown(`${item.key}-text`, preview(text, LONG)).raw_html(false).selectable(true).text_color(C.charcoal))))
      .when(item.workers?.length > 0, (el) => el.child(v_flex().gap(6).children((item.workers ?? []).map((w) => this.worker(w)))))
      .child(h_flex().flex_wrap().gap(8).children(this.buttons(item)))
      .when(this.writing === item.key, (el) => el.child(h_flex().gap(8).items_center()
        .child(Input.new(this.input).flex_1().h(40).px(14).items_center().rounded_full().bg(C.soft).text_size(13).text_color(C.charcoal))
        .child(this.button(item, "send", "Send", { strong: true, onClick: (_e, cx) => this.reply(cx) }))))
      .when(Boolean(error), (el) => el.child(div().text_size(12.5).font_medium().child(error ?? "")));
  }

  /** Setup is offered, never done by itself: a missing folder may just be a vault that moved. */
  setup() {
    const missing = this.cards.state === "missing";
    return h_flex().flex_none().p(16).gap(14).items_center().rounded(22).bg(C.lime)
      .child(v_flex().flex_1().min_w(0).gap(3)
        .child(div().text_size(15).font_semibold().child(missing ? "The notes folder is not where it was" : "Choose where notes go"))
        .child(div().text_size(13).child(missing ? `Put it back at ${shortFolder(this.cards.folder, home())}, or choose again.` : "Plans and questions from your agents need a folder in your notes vault.")))
      .child(pill("inbox-setup", missing ? "Choose again" : "Set up", { bg: C.charcoal, fg: C.card, hover: C.charcoalRaised, onClick: openSetup }));
  }

  render(cx) {
    this.cards.watch(cx);
    this.items = inboxItems(this.cards.list, everyone());
    if (this.writing && !this.items.some((i) => i.key === this.writing)) this.stopWriting();
    const now = Date.now();
    const shown = this.items.filter((i) => this.filter === "all" || i.kind === this.filter);
    const pills = Object.entries(FILTERS).map(([key, label]) => {
      const on = key === this.filter;
      const n = key === "all" ? this.items.length : this.items.filter((i) => i.kind === key).length;
      return filterPill(`filter-${key}`, label, n, on, (_e, cx) => { this.filter = key; cx.notify(); });
    });
    const needsSetup = this.cards.state === "unset" || this.cards.state === "missing";
    return v_flex().size_full().min_h(0).gap(12).text_color(C.charcoal).track_focus(this.hold.handle)
      .child(h_flex().flex_none().gap(6).children(pills))
      .when(!needsSetup, (el) => el.child(h_flex().flex_none().gap(8).items_center()
        .child(Input.new(this.task).flex_1().h(40).px(16).items_center().rounded_full().bg(C.card).text_size(13).text_color(C.charcoal))
        .child(button("task-give", "Send", { strong: true, onClick: (_e, cx) => this.give(cx) }))))
      .when(needsSetup, (el) => el.child(this.setup()))
      .when(this.cards.kept > 0 && !coordinator(), (el) => el.child(h_flex().flex_none().p(16).gap(14).items_center().rounded(22).bg(C.lime)
        .child(div().flex_1().min_w(0).text_size(13).child(`${this.cards.kept === 1 ? "A message waits" : `${this.cards.kept} messages wait`} for the coordinator, which is not running.`))
        .child(pill("inbox-kept", "Open coordinator", { bg: C.charcoal, fg: C.card, hover: C.charcoalRaised, onClick: () => openCoordinator() }))))
      .when(Boolean(this.notice), (el) => el.child(h_flex().id("notice").flex_none().px(16).py(10).rounded(22).bg(C.card).text_size(13).cursor_pointer()
        .on_click((_e, cx) => { this.notice = null; cx.notify(); }).child(this.notice ?? "")))
      .child(shown.length
        ? v_flex().id("inbox-list").flex_1().min_h(0).gap(12).overflow_y_scrollbar().mode("hover").children(shown.map((i) => this.card(i, now)))
        : v_flex().flex_1().items_center().justify_center().gap(6).rounded(22).bg(C.card)
          .child(div().text_size(18).font_medium().child(this.items.length ? "Nothing here" : "Nothing needs you"))
          .child(div().text_size(13).text_color(C.label).child("Plans, questions and finished work show up here."))
          .when(!needsSetup, (el) => el.child(div().pt(10).child(pill("inbox-coordinator", "Talk to the coordinator", { bg: C.charcoal, fg: C.card, hover: C.charcoalRaised, icon: "coordinator", onClick: () => openCoordinator() })))));
  }
}
