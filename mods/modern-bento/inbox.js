import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { home } from "herdr";
import { C } from "./palette.js";
import { Asking } from "./asking.js";
import { byAge, inboxItems, sendText } from "./cards-model.js";
import { crewRows, everyone, openWorker } from "./crew.js";
import { feedAge } from "./feed-bar.js";
import { Feed } from "./feed.js";
import { cardActions, Cards, openCard } from "./harness.js";
import { newTickets, ticketDone, ticketNews, ticketUrl } from "./jira.js";
import { ago, shortFolder } from "./model.js";
import { outsideState } from "./news.js";
import { coordinator, openCoordinator } from "./coordinator.js";
import { openSetup } from "./setup.js";
import { canSend, linkOf, mentions, messages, threadDone, watched } from "./slack.js";
import { button, clock, filterPill, openLink, page, pill, programIcon, prose, TextBox } from "./ui.js";
import { LEAD, shownFrom } from "./names.js";
import { Hold } from "./watch.js";

const FILTERS = { all: "All", plan: "Plans", question: "Questions", jira: "Jira", slack: "Slack", watched: "Watched", draft: "To send", waiting: "Waiting", done: "Done" };
const TAG = { plan: ["Plan", C.lavender], question: ["Question", C.lime], jira: ["Jira", C.lavender], slack: ["Slack", C.lavender], watched: ["Watched", C.soft], comment: ["To send", C.lime], reply: ["To send", C.lime], waiting: ["Waiting", C.lime], done: ["Done", C.soft], broken: ["Cannot read", C.soft] };
const kindOf = (item) => (item.kind === "comment" || item.kind === "reply" ? "draft" : item.kind);
const ONWAY = 60_000; // ms in which a text may still be on its way
const LONG = 600; // characters of a card's text shown before "Open file"

const newsTitle = ({ what, was, ticket }) =>
  what === "new" ? `${ticket.key} is new for you` : what === "moved" ? `${ticket.key} moved from ${was} to ${ticket.status}` : `${ticket.key} was updated`;

export class InboxPage {
  constructor(cx) {
    this.cards = new Cards(cx);
    this.tickets = new Feed(cx, ticketNews);
    this.slack = new Feed(cx, messages);
    this.filter = "all";
    this.busy = new Set(); // keys of cards whose button was pressed
    this.errors = new Map();
    this.writing = null; // the key of the card being replied to
    this.box = new TextBox(`Write to ${LEAD}`, (cx) => this.reply(cx));
    this.asking = new Asking();
    this.task = new TextBox(`Give ${LEAD} a task`, (cx) => this.give(cx));
    cx.timer.every(5000, (cx) => { if (this.items?.some((i) => i.sending)) cx.notify(); }); // its buttons come back after a while
    this.hold = new Hold(cx, () => page() === "inbox", [this.box, this.task]);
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
        if (result?.failed?.length) this.notice = `Could not open ${result.failed.join(", ")}: ${result.reason} ${LEAD} will be told.`;
        if (this.writing === item.key) this.writing = null;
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
    const words = this.task.value;
    if (this.giving || !words.trim()) return;
    this.giving = true;
    cx.spawn(async (cx) => {
      const kept = await this.asking.send(cx, "task", null, words);
      this.giving = false;
      if (kept && this.task.value === words) this.task.value = "";
      this.notice = kept ? `${LEAD} will answer with a plan or a question here.` : this.asking.notice;
      cx.notify();
    });
  }

  /** Asks the coordinator about a ticket or thread. It leaves the list once the request is kept. */
  hand(item, kind, cx) {
    if (this.busy.has(item.key)) return;
    this.busy.add(item.key);
    this.errors.delete(item.key);
    cx.spawn(async (cx) => {
      if (await this.asking.send(cx, kind, item.ticket ?? item.slack)) {
        this.done(item);
        this.notice = `${LEAD} will answer with a plan or a question here.`;
      } else if (this.asking.notice) this.errors.set(item.key, this.asking.notice);
      this.busy.delete(item.key);
      cx.notify();
    });
  }

  done(item) { if (item.ticket) ticketDone(item.ticket.key); else threadDone(item.slack); }

  reply(cx) {
    const item = this.items.find((i) => i.key === this.writing);
    const text = this.box.value;
    if (item && text.trim()) this.act(item, cx, (a) => a.answer(item, text));
  }

  write(item, cx) {
    this.writing = this.writing === item.key ? null : item.key;
    this.box.value = "";
    if (this.writing) this.box.focus();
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
    if (item.kind === "jira") return [b("do", "Do this ticket", (_e, cx) => this.hand(item, "ticket", cx), true),
      b("open", "Open in Jira", (_e, cx) => openLink(item.ticket.url, cx)), b("done", "Done", (_e, cx) => { this.done(item); cx.notify(); })];
    if (item.slack) return [b("draft", "Draft a reply", (_e, cx) => this.hand(item, "draft", cx), true), b("handoff", "Give to a worker", (_e, cx) => this.hand(item, "handoff", cx)),
      b("open", "Open thread", (_e, cx) => openLink(item.slack.url, cx)), b("done", "Done", (_e, cx) => { this.done(item); cx.notify(); })];
    if (item.broken) return [b("open", "Open file", () => openCard(item.name))];
    if (item.kind === "waiting") return [b("open", "Open", () => {
      const row = crewRows().find((r) => r.address === item.agent.address);
      if (row) openWorker(row.kind === "tab" ? { ...row, kind: "agent" } : row);
    }, true)];
    if (kindOf(item) === "draft") return this.sending(item, b, write, dismiss);
    const more = item.body.length > LONG ? [b("file", "Open file", () => openCard(item.name))] : [];
    if (item.kind === "plan") {
      const n = item.workers.length;
      return [b("start", n === 1 ? "Start 1 worker" : `Start ${n} workers`, (_e, cx) => this.act(item, cx, (a) => a.start(item)), true), write("Change…"), dismiss("Dismiss"), ...more];
    }
    const replies = item.replies.map((r, i) => b(`reply-${i}`, r, answer(r), i === 0));
    return item.kind === "done" ? [...replies, b("ok", "OK", answer("OK"), !replies.length), write("Reply…"), ...more] : [...replies, write("Reply…"), dismiss("Dismiss"), ...more];
  }

  /** The buttons of a text to send. */
  sending(item, b, write, dismiss) {
    const act = (work) => (_e, cx) => this.act(item, cx, work);
    const comment = item.kind === "comment", url = comment ? ticketUrl(item.ticket) : linkOf(item);
    const look = b("look", comment ? "Open in Jira" : "Open thread", url && ((_e, cx) => openLink(url, cx)));
    if (item.sending && Date.now() - item.sending < ONWAY) return [b("sending", "Sending…", null)];
    if (item.sending) return [look, b("arrived", "It arrived", act((a) => a.arrived(item))), b("again", "Send again", act((a) => a.again(item)))];
    const copy = (_e, cx) => { cx.write_to_clipboard(sendText(item)); openLink(url, cx); this.act(item, cx, (a) => a.copied(item)); };
    if (!comment && !canSend(item)) return [b("copy", "Copy and open thread", url && copy, true), write("Change…"), dismiss("Do not send")];
    return [b("send-out", comment ? "Send to Jira" : "Send to Slack", act((a) => a.send(item)), true), write("Change…"), dismiss("Do not send"), look];
  }

  /** A text to send, whole and as it is. */
  draft(item) {
    // Before the first good load it is not known where a reply may go: then its buttons rest.
    const early = item.kind === "reply" && !linkOf(item);
    return v_flex().gap(8).child(div().text_size(12).text_color(C.label).child(item.kind === "comment" ? `Comment on ${item.ticket}, in your name` : early ? "Slack has to load once before this can go out." : canSend(item) ? "Slack reply, in your name" : "Slack reply, for you to paste and send"))
      .child(div().id(`${item.key}-draft`).max_h(320).overflow_y_scrollbar().px(14).py(12).rounded(14).bg(C.soft).text_size(13).child(sendText(item)))
      .when(Boolean(item.sending) && Date.now() - item.sending >= ONWAY, (el) => el.child(div().text_size(12.5).font_medium().child("It is not certain that this arrived. Look there before you send it again.")));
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
    const title = item.broken ? item.name : item.kind === "jira" ? newsTitle(item) : item.slack ? `${item.slack.who} in ${item.slack.channel}` : agent ? `${agent.name} is waiting in its terminal` : item.title ?? "An agent is waiting";
    const text = item.broken ? item.reason : item.slack ? item.slack.text : item.kind === "jira" || kindOf(item) === "draft" ? null : item.kind === "waiting" ? agent?.task : item.body?.trim();
    const error = this.errors.get(item.key);
    return v_flex().id(item.key).flex_none().p(16).gap(12).rounded(22).bg(C.card)
      .child(h_flex().gap(10).items_start()
        .child(h_flex().h(20).px(8).mt(1).flex_none().items_center().rounded_full().bg(color).text_size(11).font_semibold().child(tag))
        .when(Boolean(agent), (el) => el.child(div().mt(3).child(programIcon(agent ?? {}, 15, C.charcoal))))
        .child(div().flex_1().min_w(0).text_size(15).font_semibold().child(title))
        .child(div().flex_none().mt(2).text_size(12).text_color(C.label).child([shownFrom(item.from ?? ""), ago(item.created, now)].filter(Boolean).join(" · "))))
      .when(item.kind === "jira", (el) => el.child(div().text_size(13).child([item.ticket?.title, item.ticket?.type, item.ticket?.priority].filter(Boolean).join(" · "))))
      .when(kindOf(item) === "draft" && !item.broken, (el) => el.child(kindOf(item) === "draft" && !item.broken ? this.draft(item) : div()))
      .when(Boolean(text), (el) => el.child(div().text_size(13).child(prose(`${item.key}-text`, text, LONG))))
      .when(item.workers?.length > 0, (el) => el.child(v_flex().gap(6).children((item.workers ?? []).map((w) => this.worker(w)))))
      .child(h_flex().flex_wrap().gap(8).children(this.buttons(item)))
      .when(this.writing === item.key, (el) => el.child(h_flex().gap(8).items_center()
        .child((this.writing === item.key ? this.box.draw() : div()).flex_1())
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

  /** What to say when Jira or Slack has nothing to show. */
  quiet({ lists, problem }, none) {
    return problem ? ["Not loaded", problem] : lists ? ["Nothing new", none] : ["Loading", "This can take some seconds."];
  }

  render(cx) {
    for (const b of [this.box, this.task]) b.typing.begin();
    this.cards.watch(cx);
    this.items = [...inboxItems(this.cards.list, everyone()), ...newTickets(this.tickets), ...mentions(this.slack)].sort(byAge);
    const others = watched(this.slack); // not among all: a word rule finds them, so many are nothing
    if (this.writing && !this.items.some((i) => i.key === this.writing)) this.writing = null;
    const now = Date.now();
    const pool = this.filter === "watched" ? others : this.items;
    const shown = pool.filter((i) => this.filter === "all" || kindOf(i) === this.filter);
    const pills = Object.entries(FILTERS).map(([key, label]) => {
      const on = key === this.filter;
      const n = key === "all" ? this.items.length : key === "watched" ? others.length : this.items.filter((i) => kindOf(i) === key).length;
      return filterPill(`filter-${key}`, label, n, on, (_e, cx) => { this.filter = key; cx.notify(); });
    });
    const feeds = { all: [this.tickets, this.slack], jira: [this.tickets], slack: [this.slack], watched: [this.slack] }[this.filter] ?? [];
    const from = this.filter === "all" ? null : feeds[0]?.state;
    const outside = outsideState(feeds.map((f) => f.state), this.filter !== "all");
    const age = outside.loading ? "Loading…" : outside.asOf ? `as of ${clock(outside.asOf)}` : "";
    const quiet = from ? this.quiet(from, { jira: "Tickets that are new for you, or that moved, show up here.", slack: "Mentions of you that wait for an answer show up here.", watched: "Messages in your watched channels that match your keywords and that nobody answered show up here." }[this.filter])
      : [this.items.length ? "Nothing here" : "Nothing needs you", "Plans, questions and finished work show up here."];
    const needsSetup = this.cards.state === "unset" || this.cards.state === "missing";
    return v_flex().size_full().min_h(0).gap(12).text_color(C.charcoal).track_focus(this.hold.handle)
      .child(h_flex().flex_none().flex_wrap().gap(6).items_center().children(pills)
        .when(outside.count > 0, (el) => el.child(feedAge(age, outside.loading, (_e, cx) => feeds.forEach((f) => f.refresh(cx))))))
      .when(!needsSetup, (el) => el.child(h_flex().flex_none().gap(8).items_center()
        .child((needsSetup ? div() : this.task.draw(C.card)).flex_1())
        .child(button("task-give", "Send", { strong: true, onClick: (_e, cx) => this.give(cx) }))))
      .when(needsSetup, (el) => el.child(this.setup()))
      .when(this.cards.kept > 0 && !coordinator(), (el) => el.child(h_flex().flex_none().p(16).gap(14).items_center().rounded(22).bg(C.lime)
        .child(div().flex_1().min_w(0).text_size(13).child(`${this.cards.kept === 1 ? "A message waits" : `${this.cards.kept} messages wait`} for ${LEAD}, which is not running.`))
        .child(pill("inbox-kept", `Open ${LEAD}`, { bg: C.charcoal, fg: C.card, hover: C.charcoalRaised, onClick: () => openCoordinator() }))))
      .when(Boolean(this.notice), (el) => el.child(h_flex().id("notice").flex_none().px(16).py(10).rounded(22).bg(C.card).text_size(13).cursor_pointer()
        .on_click((_e, cx) => { this.notice = null; cx.notify(); }).child(this.notice ?? "")))
      .children(outside.says.filter((s) => shown.length || s !== from?.problem).map((s) => h_flex().flex_none().px(16).py(10).rounded(22).bg(C.lime).text_size(13).child(div().min_w(0).child(s))))
      .child(shown.length
        ? v_flex().id("inbox-list").flex_1().min_h(0).gap(12).overflow_y_scrollbar().mode("hover").children(shown.map((i) => this.card(i, now)))
        : v_flex().flex_1().items_center().justify_center().gap(6).rounded(22).bg(C.card)
          .child(div().text_size(18).font_medium().child(quiet[0]))
          .child(div().text_size(13).text_color(C.label).max_w(420).text_center().child(quiet[1]))
          .when(!needsSetup, (el) => el.child(div().pt(10).child(pill("inbox-coordinator", `Talk to ${LEAD}`, { bg: C.charcoal, fg: C.card, hover: C.charcoalRaised, icon: "coordinator", onClick: () => openCoordinator() })))));
  }
}
