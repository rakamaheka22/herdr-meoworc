import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, home, knownAgents, shared, window } from "herdr";
import { C } from "./palette.js";
import { Asking } from "./asking.js";
import { byAge, sendText, withWords } from "./cards-model.js";
import { inboxWaiting } from "./board-todo-model.js";
import { crewRows, everyone, openWorker } from "./crew.js";
import { detailOf } from "./detail-model.js";
import { feedAge } from "./feed-bar.js";
import { cardActions, Cards, harness, openCard, summaryText } from "./harness.js";
import { history, historyName } from "./history.js";
import { Investigate } from "./investigate.js";
import { openReport, problemOf, resultOf } from "./investigations.js";
import { newTickets, ticketDone, ticketNews, ticketUrl } from "./jira.js";
import { Loaded } from "./loaded.js";
import { ago, shortFolder } from "./model.js";
import { outsideState } from "./news.js";
import { coordinator, openCoordinator } from "./coordinator.js";
import { openSetup } from "./setup.js";
import { newest, readSummary, summaryName, summaryState } from "./summary-model.js";
import { canSend, linkOf, mentions, messages, threadDone, watched } from "./slack.js";
import { detail, link, row, section, splitView, turn, WIDE } from "./split.js";
import { Choice } from "./split-model.js";
import { button, clock, filterPill, INBOX_AT, openLink, page, pill, prose, Sized, startSteps, tag, TextBox, waiting, waitingPart } from "./ui.js";
import { SharedView, sharedFeed } from "./shared-feed.js";
import { LEAD } from "./names.js";
import { Hold } from "./watch.js";
import { services } from "./services.js";
import { armProblem, gitProblem, preparePlatform } from "./platform.js";
import { draftButtonsOff, draftLine, filterWhenOff, isOff, offSentence, pageButtonsOff, sendingIn, shownFor } from "./setup-model.js";

const FILTERS = { all: "All", plan: "Plans", question: "Questions", jira: "Jira", slack: "Slack", watched: "Watched", draft: "To send", waiting: "Waiting", done: "Done" };
const TAG = {
  get plan() { return ["Plan", C.second]; }, get question() { return ["Question", C.main]; },
  get jira() { return ["Jira", C.second]; }, get slack() { return ["Slack", C.second]; },
  get watched() { return ["Watched", C.soft]; }, get comment() { return ["To send", C.main]; },
  get reply() { return ["To send", C.main]; }, get waiting() { return ["Waiting", C.main]; },
  get done() { return ["Done", C.soft]; }, get broken() { return ["Cannot read", C.soft]; },
};
const kindOf = (item) => (item.kind === "comment" || item.kind === "reply" ? "draft" : item.kind);
const ONWAY = 60_000; // ms in which a text may still be on its way
const HELD = "This button does not send what you wrote. Send it, or clear the box first.";
const OLD = 180_000; // ms after which an open thread loads again
const LONG = 20_000; // characters of a card's text shown before "Open file"

/** Where threads and tickets are. */
const LINKS = { ticketUrl, threadUrl: (thread) => linkOf({ thread }) };

/** What the list and the detail say of an item (the Board card's rows use the same). */
export function aboutInbox(item) {
  const agent = item.agent && crewRows().find((r) => r.address === item.agent.address);
  return detailOf(agent ? { ...item, worker: agent } : item, LINKS);
}

/** One Inbox item, as a list row: on the page and on the Board's card (the same drawing, `card` adds its line). */
export function inboxRow(item, { id = item.key, on = false, now = Date.now(), onClick, card = false } = {}) {
  const { title, source, note } = aboutInbox(item);
  return row({ id, title, on, facts: item.slack ? item.slack.text.replace(/\s+/g, " ").slice(0, 200) : [source.replace(/^(Worker|Jira) · /, ""), note].filter(Boolean).join(" · "), tags: [TAG[item.broken ? "broken" : item.kind]], age: ago(item.created, now), onClick, card });
}

export class InboxPage extends Sized {
  constructor(cx) {
    super();
    this.cards = new Cards(cx);
    // The lists are shared with the sidebar and the Board's card, so each is loaded once.
    this.tickets = new SharedView(cx, sharedFeed("tickets", ticketNews), { service: () => services().jira !== false });
    this.slack = new SharedView(cx, sharedFeed("slack", messages), { service: () => services().slack !== false });
    this.filter = "all";
    this.busy = new Set(); // keys of cards whose button was pressed
    this.errors = new Map();
    this.choice = new Choice();
    this.past = new Loaded(({ item }) => history(item));
    this.summaries = new Map(); // key -> { summary, asked }: what was read, and when one was asked for here
    this.decided = new Set();
    this.box = new TextBox(`Answer ${LEAD}, or say what to do with this`, (cx) => this.reply(cx));
    this.asking = new Asking();
    this.rca = new Investigate(this.asking, (it) => { this.keep(); return this.within(it) ? this.choice.text : ""; }, (it, notice, words) => {
      const { item } = this.choice;
      if (!notice) { if (this.within(it)) this.errors.set(item.key, this.asking.notice); else this.notice = this.asking.notice; return; }
      this.notice = notice;
      if (!this.within(it)) return;
      this.errors.delete(item.key);
      this.keep();
      this.choice.sent(item.key, words);
      this.box.value = this.choice.text;
    });
    this.task = new TextBox(`Give ${LEAD} a task`, (cx) => this.give(cx));
    cx.timer.every(5000, (cx) => { if (this.items?.some((i) => i.sending)) cx.notify(); }); // its buttons come back after a while
    this.hold = new Hold(cx, () => page() === "inbox", [this.box, this.task, this.rca.space]);
    this.setupAgents = null; // whether any agent is installed, for the starting steps
    this.setupAgentsError = false;
    cx.spawn(async (cx) => {
      if (checking()) return;
      await preparePlatform();
      this.setupAgents = await knownAgents().catch(() => { this.setupAgentsError = true; return []; });
      cx.notify();
    });
    cx.timer.every(300, (cx) => { this.look(cx); this.syncFilter(cx); });
    cx.timer.every(2000, (cx) => this.readSummary(cx));
  }

  turn(change) {
    this.keep();
    const key = this.choice.item?.key, lost = this.choice.lost();
    if (this.errors.get(key) === HELD) this.errors.delete(key);
    if (lost) this.notice = [this.notice, `Not sent, as “${this.about(lost.item).title}” left the Inbox: “${lost.text}”.`].filter(Boolean).join(" ");
    if (lost) this.box.value = "";
    turn(this.box, () => this.choice, change);
  }

  /** Whether words in the box hold back a button that would not send them. */
  holdsBack(item, cx) {
    this.keep();
    if (!this.takesWords(item) || this.choice.item?.key !== item.key || !this.choice.text.trim()) return false;
    this.errors.set(item.key, HELD);
    cx.notify();
    return true;
  }

  /** A filter whose service was turned off becomes All, outside render. Goes through turn(), as a
   *  press on a filter pill does, so words typed for the open card stay with that card. */
  syncFilter(cx) {
    const svc = services();
    const view = shownFor({ jira: svc.jira, slack: svc.slack, words: svc.words, sending: sendingIn(this.items ?? []) });
    const next = filterWhenOff(this.filter, view.filters);
    if (next === this.filter) return;
    this.turn(() => { this.filter = next; if (!this.holds(next)) this.choice.item = null; this.choice.listing = true; });
    cx.notify();
  }

  /** Loads what was said before about the open item, once somebody sees it. */
  look(cx) {
    const { item, listing } = this.choice;
    if (!item || checking() || page() !== "inbox" || window()?.visible === false || (listing && (this.size?.width ?? WIDE) < WIDE) || !historyName(item)) return;
    this.past.want(this.version(item), cx, item.kind === "jira" ? Infinity : OLD);
  }
  /** A ticket says when it changed. A thread and reports do not, so they load again from time to time. */
  version(item) { return { key: item.key, updated: item.ticket?.updated ?? item.created ?? 0, item }; }

  entries(item) { return this.past.of(item)?.value?.entries; }

  /** Reads the open item's summary, if there is one. */
  readSummary(cx) {
    const { item } = this.choice, file = item && summaryName(item);
    if (!file || checking() || page() !== "inbox" || !harness()) return;
    cx.spawn(async (cx) => {
      const text = await summaryText(file), known = this.summaries.get(item.key);
      if (known && known.text === text) return;
      const summary = readSummary(text), came = summary && known?.text !== undefined; // written while this page looked on
      this.summaries.set(item.key, { asked: came ? null : known?.asked ?? null, text, summary });
      cx.notify();
    });
  }

  summarize(item, cx) {
    if (this.busy.has(item.key)) return;
    this.busy.add(item.key);
    this.errors.delete(item.key);
    cx.spawn(async (cx) => {
      const it = item.ticket ?? item.slack;
      await this.past.again(this.version(item), cx); // so that the summary says up to when it is
      if (await this.asking.send(cx, "summary", { ...it, upTo: newest(item, this.entries(item)), file: summaryName(item) }, "", false)) this.summaries.set(item.key, { ...this.summaries.get(item.key), asked: Date.now() });
      else this.errors.set(item.key, this.asking.notice);
      this.busy.delete(item.key);
      cx.notify();
    });
  }

  /** The summary of a ticket or thread, with its decisions, or how to get one. */
  summary(item, now) {
    if (!summaryName(item) || !harness()) return [];
    const known = this.summaries.get(item.key), { summary, asked = null } = known ?? {}, state = summaryState(item, summary, asked, now, this.entries(item), known?.text), checked = this.entries(item) !== undefined;
    const say = { asked: coordinator() ? `${LEAD} is reading it…` : `Asked. ${LEAD} writes it once it runs.`, late: "No summary came yet.", old: "This changed since the summary was written.", broken: "The summary's file cannot be read.", ready: checked ? null : "Not checked yet for anything newer." }[state];
    const ask = this.busy.has(item.key) || state === "asked" || state === "ready" || this.choice.gone ? null
      : this.button(item, "summarize", state === "old" || state === "broken" ? "Summarize again" : "Summarize", { onClick: (_e, cx) => this.summarize(item, cx) });
    const mine = summary && state !== "none" && summary.for === (item.ticket?.key ?? item.slack.key) ? summary : null;
    const decisions = mine && state === "ready" && checked && !this.choice.gone ? mine.decisions : [];
    return [section(`Summary from ${LEAD}`,
      ...(mine ? [prose(`${item.key}-summary`, mine.body, 4000)] : []),
      ...(decisions.length ? [h_flex().flex_wrap().gap(8).pt(4).children(decisions.map((d, i) => { const key = `${item.key}|${d}`, sent = this.decided.has(key);
        return this.button(item, `decide-${i}`, sent ? `Sent: ${d}` : d, { whole: true, strong: i === 0 && !sent, onClick: sent ? null : (_e, cx) => this.hand(item, item.slack ? "aboutThread" : "aboutTicket", cx, d) }); }))] : []),
      ...(say || ask ? [h_flex().gap(10).items_center().when(Boolean(ask), (el) => el.child(ask ?? div())).when(Boolean(say), (el) => el.child(div().flex_1().min_w(0).text_color(C.label).child(say ?? "")))] : []))];
  }

  choose(item, cx) {
    this.turn(() => this.choice.choose(item));
    if (historyName(item) && item.kind !== "jira") this.past.want(this.version(item), cx, 15_000);
    this.look(cx);
    this.readSummary(cx);
    cx.notify();
  }

  /** Goes on after an item was dealt with. In a narrow window that is back to the list. */
  leave(key) {
    if (this.choice.item?.key !== key) return;
    this.choice.gone = true;
    this.turn(() => { this.choice.next(); this.choice.listing = true; });
  }

  /** Another page asked for one item: the filter must not hide it. */
  sent() {
    const want = shared(INBOX_AT);
    if (want && want.at !== this.wantedAt) { this.wantedAt = want.at; if (Date.now() - want.at < 15_000) { this.wanted = want.key; this.filter = "all"; } }
    const item = this.wanted && this.items.find((i) => i.key === this.wanted);
    if (item) { this.wanted = null; this.turn(() => this.choice.choose(item)); }
  }

  /** Runs one button of one card. Its buttons stay off until the card is gone or it failed. */
  act(item, cx, work, words = "") {
    if (this.busy.has(item.key)) return;
    this.keep();
    this.busy.add(item.key);
    this.errors.delete(item.key);
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const result = await work(cardActions());
        if (result?.failed?.length) this.notice = `Could not open ${result.failed.join(", ")}: ${result.reason} ${LEAD} will be told.`;
        this.choice.sent(item.key, words);
        if (this.choice.item?.key === item.key) this.box.value = this.choice.text;
      } catch (e) {
        this.errors.set(item.key, e.message);
      }
      await this.cards.reload(cx);
      const lost = this.errors.get(item.key);
      const listed = this.cards.list.some((c) => c.name === item.name && c.answer === null && c.started === null);
      if (lost && !listed) this.notice = lost;
      if (!listed) this.leave(item.key);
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

  /** Keeps what stands in the box with its item. */
  keep() { this.choice.text = this.box.value; }

  /** Asks the coordinator about a ticket or thread, with the words in the box. It leaves the list once the request is
   *  kept, unless it was only words: then the person decides when it is done. */
  hand(item, kind, cx, decision = null) {
    if (this.busy.has(item.key)) return;
    this.keep();
    const words = decision ?? (this.choice.item?.key === item.key ? this.choice.text : ""), stays = kind.startsWith("about");
    this.busy.add(item.key);
    this.errors.delete(item.key);
    cx.spawn(async (cx) => {
      if (await this.asking.send(cx, kind, item.ticket ?? item.slack, words, !stays)) {
        if (decision) this.decided.add(`${item.key}|${decision}`);
        this.keep();
        this.choice.sent(item.key, words);
        this.box.value = this.choice.text;
        if (!stays) this.done(item);
        this.notice = `${LEAD} will answer with a plan or a question here.`;
      } else if (this.asking.notice) this.errors.set(item.key, this.asking.notice);
      this.busy.delete(item.key);
      cx.notify();
    });
  }

  /** Whether a ticket or thread is the open one. */
  within(it) { const { item } = this.choice; return (item?.ticket ?? item?.slack)?.key === it.key; }

  done(item) {
    if (item.ticket) ticketDone(item.ticket.key); else threadDone(item.slack);
    this.leave(item.key);
  }

  /** The service a card belongs to, when that service is off. Its text stays readable, and cannot be sent. */
  offOf(item) {
    const svc = services();
    if (item?.kind === "comment") return isOff(svc, "jira") ? "jira" : null;
    if (item?.kind === "reply") return isOff(svc, "slack") ? "slack" : null;
    if (item?.ticket && isOff(svc, "jira")) return "jira";
    if (item?.slack && isOff(svc, "slack")) return "slack";
    return null;
  }

  /** Whether words can be sent about an item: an agent's own prompt is answered in its terminal only. */
  takesWords(item) { return !this.choice.gone && !item.broken && item.kind !== "waiting" && !item.sending && !this.offOf(item); }

  reply(cx) {
    const { item } = this.choice, text = this.box.value;
    if (!item || !text.trim() || !this.takesWords(item)) return;
    if (item.ticket?.key || item.slack) this.hand(item, item.slack ? "aboutThread" : "aboutTicket", cx);
    else this.act(item, cx, (a) => a.answer(item, text), text);
  }

  button(item, id, label, { strong, onClick, whole }) {
    return button(`${item.key}-${id}`, label, { strong, whole, onClick: this.busy.has(item.key) ? null : onClick });
  }

  buttons(item) {
    const b = (id, label, onClick, strong) => this.button(item, id, label, { strong, onClick });
    const answer = (text) => (_e, cx) => { this.keep(); const words = this.choice.item?.key === item.key ? this.choice.text : ""; this.act(item, cx, (a) => a.answer(item, withWords(text, words)), words); };
    const alone = (work) => (_e, cx) => { if (!this.holdsBack(item, cx)) work(cx); }; // for what cannot carry words
    const dismiss = (label) => b("dismiss", label, alone((cx) => this.act(item, cx, (a) => a.dismiss(item))));
    const off = this.offOf(item);
    if (off) {
      if (kindOf(item) === "draft") {
        // While its sending ended unclear only It arrived can close it: Do not send is refused then.
        if (draftButtonsOff(item).includes("arrived")) return [b("arrived", "It arrived", alone((cx) => this.act(item, cx, (a) => a.arrived(item))))];
        return [b("dismiss", "Do not send", alone((cx) => this.act(item, cx, (a) => a.dismiss(item))))];
      }
      return [b("done", "Done", alone((cx) => { this.done(item); cx.notify(); }))];
    }
    if (item.kind === "jira") return [b("do", "Do this ticket", (_e, cx) => this.hand(item, "ticket", cx), true), this.rca.button(item.ticket, `${item.key}-rca`),
      b("open", "Open in Jira", (_e, cx) => openLink(item.ticket.url, cx)), b("done", "Done", alone((cx) => { this.done(item); cx.notify(); }))];
    if (item.slack) return [b("draft", "Draft a reply", (_e, cx) => this.hand(item, "draft", cx), true), b("handoff", "Give to a worker", (_e, cx) => this.hand(item, "handoff", cx)), this.rca.button(item.slack, `${item.key}-rca`),
      b("open", "Open thread", (_e, cx) => openLink(item.slack.url, cx)), b("done", "Done", alone((cx) => { this.done(item); cx.notify(); }))];
    if (item.broken) return [b("open", "Open file", () => openCard(item.name))];
    if (item.kind === "waiting") return [b("open", "Open", () => {
      const row = crewRows().find((r) => r.address === item.agent.address);
      if (row) openWorker(row.kind === "tab" ? { ...row, kind: "agent" } : row);
    }, true)];
    if (kindOf(item) === "draft") return this.sending(item, b, dismiss);
    const found = resultOf(item);
    if (found) return this.result(item, found, b, answer);
    const more = item.body.length > LONG ? [b("file", "Open file", () => openCard(item.name))] : [];
    if (item.kind === "plan") {
      const n = item.workers.length;
      return [b("start", n === 1 ? "Start 1 worker" : `Start ${n} workers`, alone((cx) => this.act(item, cx, (a) => a.start(item))), true), dismiss("Dismiss"), ...more];
    }
    const replies = item.replies.map((r, i) => this.button(item, `reply-${i}`, r, { whole: true, strong: i === 0, onClick: answer(r) }));
    return item.kind === "done" ? [...replies, b("ok", "OK", answer("OK"), !replies.length), ...more] : [...replies, dismiss("Dismiss"), ...more];
  }

  /** The buttons of an investigation's result. */
  result(item, a, b, answer) {
    const act = (work) => (_e, cx) => { if (!this.holdsBack(item, cx)) this.act(item, cx, work); };
    const open = b("report", "Open report", (_e, cx) => cx.spawn(async (cx) => { try { await openReport(a); this.errors.delete(item.key); } catch (e) { this.errors.set(item.key, e.message); } cx.notify(); }), a.output === "html");
    const jiraOff = services().jira === false;
    if (jiraOff) {
      if (pageButtonsOff(item).includes("arrived")) return [open, b("arrived", "The page is there", act((x) => x.arrived(item)))];
      return [open, b("ok", a.output === "confluence" ? "No page" : "OK", answer("OK"))];
    }
    if (item.sending && Date.now() - item.sending < ONWAY) return [b("sending", "Creating the page…", null)];
    if (item.sending) return [open, b("arrived", "The page is there", act((x) => x.arrived(item))), b("again", "Create it again", act((x) => x.again(item)))];
    return [...(a.output === "confluence" ? [b("page", `Create page in ${a.space}`, act((x) => x.send(item)), true)] : []), open, b("ok", a.output === "confluence" ? "No page" : "OK", answer("OK"))];
  }

  /** The buttons of a text to send. */
  sending(item, b, dismiss) {
    const act = (work) => (_e, cx) => { if (!this.holdsBack(item, cx)) this.act(item, cx, work); };
    if (this.offOf(item)) { // off: its text stays readable, and Send again stays away
      return draftButtonsOff(item).includes("arrived") ? [b("arrived", "It arrived", act((a) => a.arrived(item)))] : [dismiss("Do not send")];
    }
    const comment = item.kind === "comment", url = comment ? ticketUrl(item.ticket) : linkOf(item);
    const look = b("look", comment ? "Open in Jira" : "Open thread", url && ((_e, cx) => openLink(url, cx)));
    if (item.sending && Date.now() - item.sending < ONWAY) return [b("sending", "Sending…", null)];
    if (item.sending) return [look, b("arrived", "It arrived", act((a) => a.arrived(item))), b("again", "Send again", act((a) => a.again(item)))];
    const copy = (_e, cx) => { if (this.holdsBack(item, cx)) return; cx.write_to_clipboard(sendText(item)); openLink(url, cx); this.act(item, cx, (a) => a.copied(item)); };
    if (!comment && !canSend(item)) return [b("copy", "Copy and open thread", url && copy, true), dismiss("Do not send")];
    return [b("send-out", comment ? "Send to Jira" : "Send to Slack", act((a) => a.send(item)), true), dismiss("Do not send"), look];
  }

  /** A text to send, whole and as it is. */
  draft(item) {
    // Before the first good load it is not known where a reply may go: then its buttons rest.
    // A service that is off says only that it is off, never that Slack still has to load.
    const off = Boolean(this.offOf(item));
    const early = item.kind === "reply" && !linkOf(item);
    const line = draftLine({ kind: item.kind, ticket: item.ticket, off, early, canSend: canSend(item) });
    return v_flex().gap(8).child(div().text_size(12).text_color(C.label).child(line))
      .child(div().id(`${item.key}-draft`).px(14).py(12).rounded(14).bg(C.soft).text_size(13).child(sendText(item)))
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

  /** An item with what only the window knows. */
  about(item) { return aboutInbox(item); }

  row(item, on, now) {
    return inboxRow(item, { on, now, onClick: (_e, cx) => this.choose(item, cx) });
  }

  /** What was said before. */
  before(item, now) {
    const name = historyName(item), of = this.past.of(item);
    if (!name || (!of && this.choice.gone)) return [];
    const again = button("past-again", "Try again", { onClick: (_e, cx) => this.past.again(this.version(item), cx) });
    if (of?.problem) return [section(name, h_flex().gap(10).items_center().child(div().flex_1().min_w(0).text_color(C.label).child(of.problem)).child(again))];
    if (!of?.value) return [section(name, waitingPart())];
    const jira = item.kind === "jira", { entries } = of.value;
    if (!entries.length) return item.kind === "jira" ? [section(name, div().text_color(C.label).child("None yet."))] : [];
    return [section(name, ...entries.map((e, i) => v_flex().gap(3).px(12).py(9).rounded(14).bg(C.soft)
      .child(div().text_size(11.5).text_color(C.label).child([e.who, e.at && ago(e.at, now)].filter(Boolean).join(" · ")))
      .child(prose(`${item.key}-past-${i}`, e.text, 4000, { jira }))))];
  }

  detail(item, now) {
    const d = this.about(item), [label, color] = TAG[item.broken ? "broken" : item.kind], { gone } = this.choice, error = this.errors.get(item.key) ?? problemOf(item), words = this.takesWords(item);
    const text = d.jira ? this.past.of(item)?.value?.text ?? "" : d.text, mine = kindOf(item) === "draft" && !item.broken;
    return detail({ id: `inbox-text-${item.key}`, title: d.title,
      body: [
        v_flex().flex_none().gap(7)
          .child(h_flex().flex_wrap().gap(8).items_center().child(tag(label, color)).child(div().text_size(12.5).text_color(C.label).child([d.source, ago(item.created, now)].filter(Boolean).join(" · "))))
          .when(Boolean(d.note), (el) => el.child(div().text_size(12.5).child(d.note)))
          .children(d.link ? [link("inbox-link", d.link)] : []),
        ...(d.summary ? [section(`Summary from ${LEAD}`, prose(`${item.key}-summary`, d.summary, 2000))] : []),
        ...this.summary(item, now),
        ...(mine ? [this.draft(item)] : text ? [section("Description", prose(`${item.key}-text`, text, LONG, { jira: d.jira }))] : []),
        ...(item.workers?.length ? [section("Workers", ...item.workers.map((w) => this.worker(w)))] : []),
        ...this.before(item, now),
      ],
      foot: gone ? [div().flex_none().text_size(12.5).text_color(C.label).child(["This is not in the Inbox any more.", this.choice.text.trim() && `Not sent: ${this.choice.text.trim()}`].filter(Boolean).join(" ")), h_flex().flex_none().child(button("inbox-next", "Next", { strong: true, onClick: (_e, cx) => { this.leave(item.key); cx.notify(); } }))] : [
        ...(this.offOf(item) ? [div().flex_none().text_size(12.5).font_medium().child(offSentence(this.offOf(item)))] : []),
        ...(error ? [div().flex_none().text_size(12.5).font_medium().child(error)] : []),
        ...(item.ticket?.key || item.slack ? this.rca.choice(item.ticket ?? item.slack) : []),
        ...(words ? [h_flex().flex_none().gap(8).items_center().child(this.box.draw().flex_1()).child(this.button(item, "send", "Send", { onClick: (_e, cx) => this.reply(cx) }))] : []),
        h_flex().flex_none().flex_wrap().gap(8).children(this.buttons(item)),
      ],
    });
  }

  /** Setup is offered, never done by itself: a missing folder may just be a vault that moved. */
  setup() {
    const missing = this.cards.state === "missing";
    return h_flex().flex_none().p(16).gap(14).items_center().rounded(22).bg(C.main).text_color(C.mainInk)
      .child(v_flex().flex_1().min_w(0).gap(3)
        .child(div().text_size(15).font_semibold().child(missing ? "The notes folder is not where it was" : "Choose where notes go"))
        .child(div().text_size(13).child(missing ? `Put it back at ${shortFolder(this.cards.folder, home())}, or choose again.` : "Plans and questions from your agents need a folder in your notes vault.")))
      .child(pill("inbox-setup", missing ? "Choose again" : "Set up", { bg: C.charcoal, fg: C.card, hover: C.primaryHover, onClick: openSetup }));
  }

  /** Whether the open item is among those of a filter. */
  holds(filter) { return this.choice.item && (filter === "all" ? this.choice.item.kind !== "watched" : kindOf(this.choice.item) === filter); }

  /** What to say when Jira or Slack has nothing to show. */
  quiet({ lists, problem }, none) {
    return problem ? ["Not loaded", problem] : lists ? ["Nothing new", none] : ["Loading", "This can take some seconds."];
  }

  render(cx) {
    for (const b of [this.box, this.task, this.rca.space]) b.typing.begin();
    this.cards.watch(cx);
    this.items = inboxWaiting({ cards: this.cards.list, agents: everyone(), tickets: newTickets(this.tickets), mentions: mentions(this.slack) }).sort(byAge);
    const others = watched(this.slack); // not among all: a word rule finds them, so many are nothing
    this.sent();
    const now = Date.now();
    const svc = services();
    // Filters and feeds name only the services that are on; a filter that disappeared is taken as All
    // (derived here, and written by syncFilter outside render).
    const view = shownFor({ jira: svc.jira, slack: svc.slack, words: svc.words, sending: sendingIn(this.items) });
    const filter = filterWhenOff(this.filter, view.filters);
    const pool = filter === "watched" ? others : this.items;
    const shown = pool.filter((i) => filter === "all" || kindOf(i) === filter);
    const { choice } = this, open = choice.item && [...this.items, ...others].find((i) => i.key === choice.item.key);
    this.keep();
    const before = choice.item?.key;
    choice.items(shown);
    if (choice.gone && open) { choice.item = open; choice.gone = false; } // another filter hides it
    if (choice.item?.key !== before && this.box.value !== choice.text) this.box.value = choice.text;
    const pills = Object.entries(FILTERS).filter(([key]) => view.filters.includes(key)).map(([key, label]) => {
      const on = key === filter;
      const n = key === "all" ? this.items.length : key === "watched" ? others.length : this.items.filter((i) => kindOf(i) === key).length;
      return filterPill(`filter-${key}`, label, n, on, (_e, cx) => { this.turn(() => { this.filter = key; if (!this.holds(key)) this.choice.item = null; this.choice.listing = true; }); cx.notify(); });
    });
    const feeds = {
      all: [svc.jira !== false && this.tickets, svc.slack !== false && this.slack].filter(Boolean),
      jira: svc.jira !== false ? [this.tickets] : [], slack: svc.slack !== false ? [this.slack] : [], watched: svc.slack !== false ? [this.slack] : [],
    }[filter] ?? [];
    const from = filter === "all" ? null : feeds[0]?.state;
    const outside = outsideState(feeds.map((f) => f.state), filter !== "all");
    const age = outside.loading ? "Loading…" : outside.asOf ? `as of ${clock(outside.asOf)}` : "";
    const quiet = from ? this.quiet(from, { jira: "Tickets that are new for you, or that moved, show up here.", slack: "Mentions of you that wait for an answer show up here.", watched: "Messages in your watched channels that match your keywords and that nobody answered show up here." }[filter])
      : [this.items.length ? "Nothing here" : "Nothing needs you", "Plans, questions and finished work show up here."];
    const needsSetup = this.cards.state === "unset" || this.cards.state === "missing";
    return this.measure(v_flex().size_full().min_h(0).gap(12).text_color(C.charcoal).track_focus(this.hold.handle))
      .child(h_flex().flex_none().flex_wrap().gap(6).items_center().children(pills)
        .when(outside.count > 0, (el) => el.child(feedAge(age, outside.loading, (_e, cx) => feeds.forEach((f) => f.refresh(cx))))))
      .when(!needsSetup, (el) => el.child(h_flex().flex_none().gap(8).items_center()
        .child((needsSetup ? div() : this.task.draw(C.card)).flex_1())
        .child(button("task-give", "Send", { strong: true, onClick: (_e, cx) => this.give(cx) }))))
      .when(needsSetup, (el) => el.child(this.setup()))
      .when(Boolean(gitProblem()), (el) => el.child(h_flex().id("no-git").flex_none().p(16).rounded(22).bg(C.main).text_color(C.mainInk).text_size(13)
        .child(div().min_w(0).child(gitProblem() ?? ""))))
      .when(Boolean(armProblem()), (el) => el.child(h_flex().id("no-arm").flex_none().p(16).rounded(22).bg(C.main).text_color(C.mainInk).text_size(13)
        .child(div().min_w(0).child(armProblem() ?? ""))))
      .when(this.cards.kept > 0 && !coordinator(), (el) => el.child(h_flex().flex_none().p(16).gap(14).items_center().rounded(22).bg(C.main).text_color(C.mainInk)
        .child(div().flex_1().min_w(0).text_size(13).child(`${this.cards.kept === 1 ? "A message waits" : `${this.cards.kept} messages wait`} for ${LEAD}, which is not running.`))
        .child(pill("inbox-kept", `Open ${LEAD}`, { bg: C.charcoal, fg: C.card, hover: C.primaryHover, onClick: () => openCoordinator() }))))
      .when(Boolean(this.notice), (el) => el.child(h_flex().id("notice").flex_none().px(16).py(10).rounded(22).bg(C.card).text_size(13).cursor_pointer()
        .on_click((_e, cx) => { this.notice = null; cx.notify(); }).child(this.notice ?? "")))
      .children(outside.says.filter((s) => shown.length || s !== from?.problem).map((s) => h_flex().flex_none().px(16).py(10).rounded(22).bg(C.main).text_color(C.mainInk).text_size(13).child(div().min_w(0).child(s))))
      .child(!shown.length && !choice.item && !needsSetup && (this.cards.state === "loading" || feeds.some((f) => !f.state.lists && !f.state.problem)) ? waiting()
        : shown.length || choice.item
        ? splitView({ id: "inbox", choice, width: this.size?.width, items: shown, row: (i, on) => this.row(i, on, now), open: (i) => this.detail(i, now) })
        : v_flex().flex_1().items_center().justify_center().gap(6).rounded(22).bg(C.card)
          .when(!needsSetup && Boolean(harness()) && !harness().met && this.setupAgents !== null, (el) => el.child(startSteps({
            mode: "inbox",
            install: !this.setupAgentsError && !this.setupAgents.some((a) => a.installed), // an unreadable list is not "none installed"
            onOpen: () => openCoordinator(),
          })))
          .when(needsSetup || !harness() || harness().met || this.setupAgents === null, (el) => el
            .child(div().text_size(18).font_medium().child(quiet[0]))
            .child(div().text_size(13).text_color(C.label).max_w(420).text_center().child(quiet[1]))
            .when(!needsSetup, (el2) => el2.child(div().pt(10).child(pill("inbox-coordinator", `Talk to ${LEAD}`, { bg: C.charcoal, fg: C.card, hover: C.primaryHover, icon: "coordinator", onClick: () => openCoordinator() }))))));
  }
}
