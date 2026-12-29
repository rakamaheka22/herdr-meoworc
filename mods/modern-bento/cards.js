import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, focused, panes, run, settings, shared } from "herdr";
import { C } from "./palette.js";
import { bubbles, counts, dots, paneName, today } from "./model.js";
import { bubbleChart, dotMatrix, KIND, pillBar } from "./charts.js";
import { HISTORY } from "./sidebar.js";
import { cardHeader, newWorker, pill, programIcon, showPage, icon } from "./ui.js";

const card = () => v_flex().size_full().min_h(0).p(14).text_color(C.charcoal).overflow_hidden();

const metric = (value, unit, size = 38) => h_flex().items_end().gap(6)
  .child(div().text_size(size).line_height(1).font_medium().child(String(value)))
  .child(div().pb(3).text_size(13).text_color(C.label).child(unit));

/** Tracks an element's size in the px it draws with, whatever the zoom. */
class Sized {
  constructor() { this.size = null; }
  measure(el) {
    return el.on_size_change(({ width, height }, cx) => {
      const zoom = settings().zoom ?? 1;
      this.size = { width: width / zoom, height: height / zoom };
      cx.notify();
    });
  }
}

export class AgentsCard extends Sized {
  bar(kind, count) {
    const share = Math.round((count[kind] / count.total) * 100);
    return v_flex().flex_none().gap(7)
      .child(h_flex().items_end().justify_between()
        .child(metric(share, "%", 26))
        .child(h_flex().gap(6).items_center().text_size(12.5).child(`${KIND[kind].label} · ${count[kind]}`)
          .child(div().size(8).rounded_full().bg(KIND[kind].bg))))
      .child(pillBar(count[kind] / count.total, KIND[kind].bg));
  }

  render() {
    const count = counts(agents());
    const body = card().child(cardHeader("Agents", "agents"));
    if (!count.total) {
      return body.child(v_flex().flex_1().items_center().justify_center().gap(14)
        .child(div().text_size(18).font_medium().child("No agents running"))
        .child(div().text_size(13).text_color(C.label).child("Start one and its status shows up here."))
        .child(pill("agents-new", "New worker", { bg: C.charcoal, fg: C.card, hover: C.charcoalRaised, icon: "plus", onClick: newWorker })));
    }
    const { width, height } = this.size ?? { width: 0, height: 0 };
    return body.child(div().px(6).pt(12).child(metric(count.total, count.total === 1 ? "agent" : "agents", 42)))
      .child(this.measure(div().id("bubbles").flex_1().min_h(0).my(10)).child(bubbleChart(bubbles(count, width, height))))
      .child(v_flex().flex_none().px(6).pb(4).gap(14).children(["working", "needs", "idle"].map((k) => this.bar(k, count))));
  }
}

export class ActiveCard {
  render() {
    const count = counts(agents());
    return card().justify_between().child(cardHeader("Active", "bolt"))
      .child(div().px(6).pb(2).child(metric(count.working, `of ${count.total}`)));
  }
}

/** The two recorded cards turn over at midnight even when nothing else changes. */
class Daily extends Sized {
  constructor(cx) {
    super();
    this.day = new Date().getDate();
    cx.timer.every(60_000, (cx) => {
      if (new Date().getDate() === this.day) return;
      this.day = new Date().getDate();
      cx.notify();
    });
  }

  read() {
    const day = today(shared(HISTORY), Date.now());
    return { ...day, empty: day.buckets.every((n) => n === 0) };
  }
}

const COUNTING = "Counts while this layout is open";

export class FinishedCard extends Daily {
  render() {
    const { finished, empty } = this.read();
    return card().justify_between().child(cardHeader("Finished", "check"))
      .child(div().id("finished").px(6).pb(2).tooltip(COUNTING).child(metric(finished, "today"))
        .when(empty, (el) => el.child(div().pt(4).text_size(11.5).text_color(C.label).truncate().child(COUNTING))));
  }
}

export class ActivityCard extends Daily {
  render() {
    const { buckets, empty } = this.read();
    const { width, height } = this.size ?? { width: 0, height: 0 };
    // 12 columns with gaps, 7 rows with thirds between: whichever runs out first.
    const dot = Math.max(4, Math.min(18, Math.floor(Math.min(width / 17, height / 9))));
    return card().child(cardHeader("Activity", "activity"))
      .child(div().px(6).pt(8).text_size(12).text_color(C.label).truncate().child(empty ? COUNTING : "Status changes today"))
      .child(this.measure(v_flex().id("matrix").flex_1().min_h(0).mx(6).justify_end())
        .when(width > 0, (el) => el.child(dotMatrix(dots(buckets), buckets, dot, Math.floor(new Date().getHours() / 2)))))
      .child(h_flex().px(6).pt(8).justify_between().text_size(11).text_color(C.label)
        .children(["00", "06", "12", "18", "24"].map((h) => div().child(h))));
  }
}

const STATUS = { working: ["Working", C.lavender], blocked: ["Needs you", C.lime], done: ["Finished", C.lime], idle: ["Idle", C.muted] };

export class TerminalHead {
  render() {
    const agent = agents().find((a) => a.address === focused()?.agent);
    const row = h_flex().size_full().px(4).gap(10).items_center().text_color(C.card);
    if (!agent) {
      return row.child(div().flex_1().child(cardHeader("No agent running", "terminal", { dark: true })))
        .child(pill("terminal-new", "New worker", { bg: C.charcoalRaised, fg: C.card, hover: "#444448", icon: "plus", onClick: newWorker }));
    }
    const [label, color] = STATUS[agent.status];
    const name = paneName(panes().find((p) => p.pane === agent.pane)) ?? agent.program.name;
    const open = () => {
      showPage("work");
      run("agent.focus", { terminal: agent.address });
    };
    return row
      .child(h_flex().size(32).flex_none().items_center().justify_center().rounded_full().bg(C.charcoalRaised)
        .child(programIcon(agent.program, 16, C.card)))
      .child(div().min_w(0).truncate().text_size(14).font_semibold().child(name))
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(C.muted).child(agent.space_name))
      .child(h_flex().flex_none().gap(6).items_center().text_size(12.5).child(div().size(8).rounded_full().bg(color)).child(label))
      .child(h_flex().id("open-work").size(32).flex_none().items_center().justify_center().rounded_full().bg(C.charcoalRaised)
        .cursor_pointer().hover((s) => s.bg("#444448")).tooltip("Open full size").accessibility_label("Open full size")
        .on_click(open).child(icon("arrow", 16, C.card)));
  }
}
