import { div, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, checking, focused, openOverlay, run, setAgentOrder, setShared, shared, window } from "herdr";
import { C } from "./palette.js";
import { agentOrder, counts, pageStep, record, snapshot } from "./model.js";
import { Commits, crewRows, everyone, facts, openWorker } from "./crew.js";
import { icon, newWorker, openTab, page, pill, programIcon, showPage, STATUS, statusBadge, stop } from "./ui.js";

export const HISTORY = "modern-bento.history";

/** Always on screen, so it also keeps the history and follows tab changes. */
export class Sidebar {
  constructor(cx) {
    this.board = cx.focus_handle();
    this.commits = new Commits(cx);
  }

  watch(rows, list, cx) {
    if (checking()) return;

    const order = agentOrder(rows, list);
    if (order.join() !== this.order) {
      this.order = order.join();
      setAgentOrder(order);
    }

    const now = snapshot(everyone());
    if (this.seen) {
      const before = shared(HISTORY);
      const after = record(before, this.seen, now, Date.now());
      if (after !== before) setShared(HISTORY, after);
    }
    this.seen = now;

    const tab = rows.find((r) => r.active)?.id ?? null;
    const agentTab = list.find((a) => a.address === focused()?.agent)?.tab ?? null;
    const step = pageStep(this.step, { page: page(), tab, agentTab });
    this.step = step.state;
    if (step.open) openTab(step.open);

    // Nothing on an agentless Board takes the keyboard, and a hidden shell must not get it.
    // Herdr hands the keyboard to that shell just after the page changes, so take it later.
    const alone = page() === "board" && list.length === 0;
    if (alone && !this.alone) {
      for (const ms of [50, 300]) cx.timer.after(ms, () => { if (this.alone) this.board.focus(); });
    }
    this.alone = alone;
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
    const list = agents();
    const rows = crewRows();
    this.watch(rows, list, cx);
    const count = counts(everyone());
    this.commits.watch(rows, cx);
    const w = window();
    const lights = w?.platform === "macos" && !w.fullscreen;
    const onBoard = page() !== "work";
    return v_flex().size_full().min_h(0).track_focus(this.board)
      .child(h_flex().flex_none().pt(lights ? 38 : 12).px(12).pb(16).gap(10).items_center()
        .child(image("mods/modern-bento/icons/logo.png").w(23).h(26).flex_none())
        .child(div().text_size(18).font_semibold().text_color(C.card).child("mahekaorc.")))
      .child(div().flex_none().px(4).child(pill("page-board", "Board", {
        bg: onBoard ? C.card : C.charcoal, fg: onBoard ? C.charcoal : C.card, hover: onBoard ? C.card : C.charcoalRaised,
        icon: "board", badge: count.needs, onClick: () => showPage("board"),
      })))
      .child(v_flex().id("workers").flex_1().min_h(0).mt(8).mb(10).px(4).gap(2).overflow_y_scrollbar().mode("hover")
        .on_mouse_down("left", stop).children(rows.map((r) => this.row(r))))
      .child(this.footer(count));
  }
}
