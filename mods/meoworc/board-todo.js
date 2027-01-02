// The Board's card in place of the sprint when Jira is off: what waits for the person in the Inbox, and
// the pull requests that ask for their review. Its lists are the ones the sidebar and the pages load.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { home } from "herdr";
import { C } from "./palette.js";
import { ago, shortFolder } from "./model.js";
import { detailOf } from "./detail-model.js";
import { Cards } from "./harness.js";
import { crewRows, everyone } from "./crew.js";
import { github } from "./github.js";
import { PULLS, readPulls, readWaiting, WAITING } from "./github-model.js";
import { newTickets, ticketNews, ticketUrl } from "./jira.js";
import { linkOf, mentions, messages } from "./slack.js";
import { jiraOn, services, slackOn } from "./services.js";
import { SharedView, sharedFeed } from "./shared-feed.js";
import { inboxKnown, inboxTodo, kindLabel, knownNumber, reviewCount, reviewList, tabLabel } from "./board-todo-model.js";
import { openInbox, openPull, page, pill, showPage, stop, tag, waiting, lined } from "./ui.js";
import { openSetup } from "./setup.js";

const KIND_COLOR = {
  get Plan() { return C.second; }, get Question() { return C.main; }, get "To send"() { return C.main; },
  get Jira() { return C.second; }, get Slack() { return C.second; }, get Waiting() { return C.main; },
  get Done() { return C.soft; }, get "Cannot read"() { return C.soft; },
};
const LINKS = { ticketUrl, threadUrl: (thread) => linkOf({ thread }) };
const TABS = { inbox: "Inbox", pulls: "Pull requests" };

/** Inbox is chosen first; the choice stays while the app is open. */
let chosen = "inbox";

export class TodoCard {
  constructor(cx) {
    // Polls the notes folder only while this card is on screen: the Board, with Jira known off.
    this.cards = new Cards(cx, { shown: () => page() === "board" && services().jira === false });
    this.focuses = { inbox: cx.focus_handle(), pulls: cx.focus_handle() };
    // The bigger GitHub query (titles) only while the Board shows and Jira is off; the rest share their lists.
    const open = () => page() === "board" && services().jira === false;
    this.tickets = new SharedView(cx, sharedFeed("tickets", ticketNews), { wanted: open, service: () => jiraOn() });
    this.slack = new SharedView(cx, sharedFeed("slack", messages), { wanted: open, service: () => slackOn() });
    this.waiting = new SharedView(cx, sharedFeed("waiting", github(() => WAITING, readWaiting)), { wanted: open });
    this.pulls = new SharedView(cx, sharedFeed("pulls", github(() => PULLS, readPulls)), { wanted: open });
  }

  chooseTab(key, cx) {
    this.focuses[key]?.focus(); // a click takes the keyboard, so Enter and Space work next
    if (chosen === key) return;
    chosen = key;
    cx.notify();
  }

  tabs(labels, cx) {
    const tab = (key, label) => {
      const on = chosen === key;
      return h_flex().id(`todo-tab-${key}`).flex_none().h(26).px(7).items_center().rounded_full().bg(on ? C.main : C.card).text_color(on ? C.mainInk : C.charcoal)
        .text_size(12).font_medium().cursor_pointer().hover((s) => s.bg(on ? C.main : C.soft))
        .role("tab").aria_selected(on).accessibility_label(label)
        .track_focus(this.focuses[key]).tab_index(0)
        .on_mouse_down("left", stop)
        .on_click((_e, cx) => this.chooseTab(key, cx))
        .on_key_down((e, cx) => { if (["enter", "space", " "].includes(e.key)) { this.chooseTab(key, cx); cx.stop_propagation(); } })
        .child(div().flex_none().child(label));
    };
    return h_flex().id("todo-tabs").role("tab_list").self_start().flex_none().p(2).gap(2).rounded_full().bg(C.soft)
      .child(tab("inbox", labels.inbox)).child(tab("pulls", labels.pulls));
  }

  /** One line: its kind, its title cut to the room left, and its age. Five and See more fit the card. */
  lineRow(id, first, title, age, label, onClick) {
    return h_flex().id(id).flex_none().h(28).px(6).gap(6).items_center().rounded(10).cursor_pointer()
      .hover((s) => s.bg(C.soft)).accessibility_label(label).on_mouse_down("left", stop).on_click(onClick)
      .child(first)
      .child(div().flex_1().min_w(0).text_size(12.5).font_medium().truncate().child(title))
      .child(div().flex_none().text_size(11).text_color(C.label).child(age));
  }

  inboxRow(item, now) {
    const worker = item.kind === "waiting" && item.agent ? crewRows().find((r) => r.address === item.agent.address) : null;
    const about = detailOf(worker ? { ...item, worker } : item, LINKS);
    const label = kindLabel(item), title = about.title || item.title || item.key, age = ago(item.created, now);
    return this.lineRow(`todo-inbox-${item.key}`, tag(label, KIND_COLOR[label] ?? C.soft), title, age, [label, title, age].filter(Boolean).join(", "), () => openInbox(item.key));
  }

  pullRow(item, now) {
    const repo = `${item.repo} #${item.number}`, title = item.title || repo, age = ago(item.updated, now);
    return this.lineRow(`todo-pr-${item.key}`, div().flex_none().text_size(11).text_color(C.label).child(repo), title, age, [repo, title, age].filter(Boolean).join(", "), () => openPull(item.key));
  }

  inboxBody(cx, todo, svc, now) {
    const missing = this.cards.state === "missing";
    if (this.cards.state === "unset" || missing) {
      return v_flex().id("todo-no-folder").flex_1().min_h(0).items_center().justify_center().gap(6).text_center()
        .child(div().text_size(14).font_semibold().child(missing ? "The notes folder is not where it was" : "Choose where notes go"))
        .child(div().text_size(12).text_color(C.label).child(missing ? `Put it back at ${shortFolder(this.cards.folder, home())}, or choose again.` : "Plans and questions from your agents need a folder in your notes vault."))
        .child(h_flex().flex_none().child(pill("todo-setup", missing ? "Choose again" : "Set up", { bg: C.charcoal, fg: C.card, hover: C.primaryHover, height: 32, onClick: openSetup })));
    }
    if (this.cards.state === "loading") return waiting();
    const problems = [svc.jira !== false && this.tickets.state.problem, svc.slack !== false && this.slack.state.problem].filter(Boolean);
    const known = inboxKnown({ cardsState: this.cards.state, jiraOn: svc.jira !== false, slackOn: svc.slack !== false, tickets: this.tickets.state, slack: this.slack.state });
    if (!known && !problems.length) return waiting();
    if (!known) {
      return v_flex().id("todo-inbox-problem").flex_1().min_h(0).items_center().justify_center().text_center()
        .child(div().text_size(12.5).text_color(C.label).child(problems[0]));
    }
    if (!todo.count) {
      return v_flex().id("todo-inbox-empty").flex_1().min_h(0).items_center().justify_center().gap(4).text_center()
        .child(div().text_size(14).font_medium().child("Nothing waits for you."))
        .when(problems.length > 0, (el) => el.child(div().text_size(11.5).text_color(C.label).child(problems[0])));
    }
    return v_flex().flex_1().min_h(0).gap(6)
      .child(v_flex().id("todo-inbox-list").flex_1().min_h(0).gap(2).overflow_y_scrollbar().mode("hover").children(lined(todo.items.map((i) => this.inboxRow(i, now)))))
      .when(problems.length > 0, (el) => el.child(div().flex_none().text_size(11.5).text_color(C.label).child(problems[0])));
  }

  pullsBody(now, pulls) {
    const problem = this.pulls.state.problem ?? this.waiting.state.problem;
    const loaded = Boolean(this.pulls.state.lists?.review);
    if (!loaded && problem) {
      return v_flex().id("todo-pulls-problem").flex_1().min_h(0).items_center().justify_center().text_center()
        .child(div().text_size(12.5).text_color(C.label).child(problem));
    }
    if (!loaded) return waiting();
    if (!pulls.items.length) {
      return v_flex().id("todo-pulls-empty").flex_1().min_h(0).items_center().justify_center().text_center()
        .child(div().text_size(14).font_medium().child("No pull request waits for your review."))
        .when(Boolean(problem), (el) => el.child(div().text_size(11.5).text_color(C.label).child(problem)));
    }
    return v_flex().flex_1().min_h(0).gap(6)
      .child(v_flex().id("todo-pulls-list").flex_1().min_h(0).gap(2).overflow_y_scrollbar().mode("hover").children(lined(pulls.items.map((i) => this.pullRow(i, now)))))
      .when(Boolean(problem), (el) => el.child(div().flex_none().text_size(11.5).text_color(C.label).child(problem)));
  }

  render(cx) {
    this.cards.watch(cx);
    const now = Date.now(), svc = services();
    const todo = inboxTodo({ cards: this.cards.list, agents: everyone(), tickets: newTickets(this.tickets), mentions: mentions(this.slack) });
    const inboxReady = inboxKnown({ cardsState: this.cards.state, jiraOn: svc.jira !== false, slackOn: svc.slack !== false, tickets: this.tickets.state, slack: this.slack.state });
    const inboxCount = inboxReady ? todo.count : null;
    const review = this.pulls.state.lists?.review;
    const prCount = reviewCount({ waiting: knownNumber(this.waiting.state.lists?.waiting), review });
    const pulls = reviewList(review);
    const labels = { inbox: tabLabel(TABS.inbox, inboxCount), pulls: tabLabel(TABS.pulls, prCount) };
    const body = chosen === "inbox" ? this.inboxBody(cx, todo, svc, now) : this.pullsBody(now, pulls);
    return v_flex().id("todo-card").size_full().min_h(0).p(14).text_color(C.charcoal).overflow_hidden()
      .child(this.tabs(labels, cx))
      .child(body.flex_1().min_h(0).mt(8))
      .child(h_flex().flex_none().pt(6)
        .child(pill(chosen === "inbox" ? "todo-see-inbox" : "todo-see-pulls", "See more", { bg: C.soft, fg: C.charcoal, height: 32, onClick: () => showPage(chosen === "inbox" ? "inbox" : "pr") })));
  }
}
