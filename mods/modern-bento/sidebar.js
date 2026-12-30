import { div, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { openOverlay, run, window } from "herdr";
import { C } from "./palette.js";
import { counts } from "./model.js";
import { inboxItems } from "./cards-model.js";
import { coordinator, openCoordinator } from "./coordinator.js";
import { Cards } from "./harness.js";
import { Feed } from "./feed.js";
import { github } from "./github.js";
import { readWaiting, WAITING } from "./github-model.js";
import { newTickets, ticketNews } from "./jira.js";
import { Commits, crewRows, everyone, facts, openWorker } from "./crew.js";
import { mentions, messages } from "./slack.js";
import { icon, newWorker, page, pill, programIcon, showPage, STATUS, statusBadge, stop } from "./ui.js";

/** The person can hide it, so nothing else may depend on it: see watch.js. */
export class Sidebar {
  constructor(cx) {
    this.commits = new Commits(cx);
    this.cards = new Cards(cx);
    this.reviews = new Feed(cx, github(() => WAITING, readWaiting));
    this.tickets = new Feed(cx, ticketNews);
    this.slack = new Feed(cx, messages);
  }

  row(r) {
    if (r.kind === "machine") {
      return div().px(12).pt(12).pb(2).text_size(11).text_color(C.muted).truncate().child(r.name);
    }
    const menu = (tab, target) => (_e, cx) => {
      cx.stop_propagation();
      openOverlay({ mod: "menu", kind: "popup", width: 200, height: 260, props: { tab, target } });
    };
    if (r.kind === "space") {
      return div().id(`space-${r.id}`).px(12).pt(10).pb(4).text_size(12).font_semibold().text_color(C.muted).truncate()
        .on_mouse_down("right", menu("space", { id: r.id })).child(r.name);
    }
    const tab = r.kind === "tab";
    const shown = tab && r.active && page() === "work";
    const ink = shown ? C.charcoal : C.card;
    const quiet = shown ? C.label : C.muted;
    const commit = this.commits.of(r);
    const meta = facts(r, commit);
    const tall = Boolean(r.task || meta);
    const status = STATUS[r.status]?.[0];
    const line = (text) => div().pl(25).text_size(11.5).text_color(quiet).truncate().child(text);
    return v_flex().id(`${r.kind}-${r.id ?? r.address}`).flex_none().min_h(34).ml((r.depth ?? 0) * 14).px(12).py(tall ? 8 : 0).gap(3).justify_center()
      .rounded(17).cursor_pointer()
      .when(shown, (el) => el.bg(C.card)).when(!shown, (el) => el.hover((s) => s.bg(C.charcoalRaised)))
      .accessibility_label([r.name, status, r.task].filter(Boolean).join(", "))
      .tooltip([r.name, r.task, commit && `${commit.id} ${commit.subject}`].filter(Boolean).join("\n"))
      .on_click(() => openWorker(r)).when(tab, (el) => el.on_mouse_down("right", menu("tab", { id: r.id, space: r.space })))
      .child(h_flex().gap(10).items_center().text_size(13).text_color(ink)
        .child(programIcon(r, 15, ink))
        .child(div().flex_1().min_w(0).truncate().child(r.name))
        .child(statusBadge(r.status, { dark: !shown })))
      .when(Boolean(r.task), (el) => el.child(line(r.task ?? "")))
      .when(Boolean(meta), (el) => el.child(line(meta)));
  }

  /** The coordinator, above the pages. Its own row is left out of the workers below. */
  lead(rows) {
    const agent = coordinator();
    const row = agent && rows.find((r) => r.address === agent.address);
    const on = page() === "work" && row?.active === true;
    const fg = on ? C.charcoal : C.card;
    return h_flex().id("coordinator").h(36).px(14).gap(10).items_center().rounded_full().bg(on ? C.card : C.charcoal).text_color(fg)
      .text_size(13.5).font_medium().cursor_pointer().hover((s) => s.bg(on ? C.card : C.charcoalRaised))
      .accessibility_label("Coordinator").tooltip(row?.task ?? (agent ? "Coordinator" : "Start the coordinator"))
      .on_mouse_down("left", stop).on_click(() => openCoordinator())
      .child(icon("coordinator", 17, fg)).child(div().flex_1().min_w(0).truncate().child("Coordinator"))
      .child(statusBadge(agent?.status, { dark: !on }));
  }

  menu(name, label, waiting) {
    const on = page() === name;
    return pill(`page-${name}`, label, {
      bg: on ? C.card : C.charcoal, fg: on ? C.charcoal : C.card, hover: on ? C.card : C.charcoalRaised,
      icon: name, badge: waiting, height: 36, onClick: () => showPage(name),
    });
  }

  footer(count) {
    const text = count.total === 0 ? "No agents running" : count.needs === 0 ? "All clear"
      : count.needs === 1 ? "1 agent needs you" : `${count.needs} agents need you`;
    const detail = count.total === 0 ? "Start one to see it here." : `${count.working} of ${count.total} working`;
    return v_flex().flex_none().mx(4).mb(4).p(8).gap(12).rounded(22).bg(C.lime).text_color(C.charcoal)
      .on_mouse_down("left", stop)
      .child(h_flex().pl(8).pt(6).items_start()
        .child(v_flex().flex_1().min_w(0).gap(2)
          .child(div().text_size(15).font_semibold().child(text))
          .child(div().text_size(12).opacity(0.75).child(detail)))
        .child(h_flex().id("settings").size(28).flex_none().items_center().justify_center().rounded_full().cursor_pointer()
          .hover((s) => s.bg("#1E1E1E1f")).tooltip("Settings").accessibility_label("Settings")
          .on_click(() => run("app.settings")).child(icon("gear", 16, C.charcoal))))
      .child(pill("new-worker", "New worker", { bg: C.charcoal, fg: C.card, hover: C.charcoalRaised, icon: "plus", onClick: newWorker }));
  }

  render(cx) {
    const rows = crewRows();
    const count = counts(everyone());
    this.commits.watch(rows, cx);
    this.cards.watch(cx);
    const w = window();
    const lights = w?.platform === "macos" && !w.fullscreen;
    return v_flex().size_full().min_h(0)
      .child(h_flex().flex_none().pt(lights ? 38 : 12).px(12).pb(16).gap(10).items_center()
        .child(image("mods/modern-bento/icons/logo.png").w(23).h(26).flex_none())
        .child(div().text_size(18).font_semibold().text_color(C.card).child("mahekaorc.")))
      .child(v_flex().flex_none().px(4).gap(2)
        .child(this.lead(rows))
        .child(this.menu("board", "Board", count.needs))
        .child(this.menu("inbox", "Inbox", inboxItems(this.cards.list, everyone()).length + newTickets(this.tickets).length + mentions(this.slack).length))
        .child(this.menu("pr", "Pull requests", this.reviews.state.lists?.waiting ?? 0))
        .child(this.menu("issue", "Issues"))
        .child(this.menu("kanban", "Kanban"))
        .child(this.menu("stats", "Ringkasan")))
      .child(v_flex().id("workers").flex_1().min_h(0).mt(8).mb(10).px(4).gap(2).overflow_y_scrollbar().mode("hover")
        .on_mouse_down("left", stop).children(rows.filter((r) => !r.address || r.address !== coordinator()?.address).map((r) => this.row(r))))
      .child(this.footer(count));
  }
}
