import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, focused, panes, run, shared } from "herdr";
import { C } from "./palette.js";
import { bubbles, byUrgency, counts, dots, paneName, today } from "./model.js";
import { bubbleChart, dotMatrix, KIND, pillBar } from "./charts.js";
import { todayLine } from "./stats-model.js";
import { usageFeed } from "./usage.js";
import { HISTORY } from "./watch.js";
import { Commits, crewRows, everyone, facts, openWorker } from "./crew.js";
import { face } from "./avatar.js";
import { cardHeader, newWorker, page, pill, programIcon, showPage, Sized, STATUS, statusBadge, icon } from "./ui.js";

const card = () => v_flex().size_full().min_h(0).p(14).text_color(C.charcoal).overflow_hidden();

const metric = (value, unit, size = 38) => h_flex().items_end().gap(6)
  .child(div().text_size(size).line_height(1).font_medium().child(String(value)))
  .child(div().pb(3).text_size(13).text_color(C.label).child(unit));

export class AgentsCard extends Sized {
  constructor(cx) {
    super();
    this.commits = new Commits(cx);
    this.feed = usageFeed(cx, () => page() === "board");
  }

  share(kind, count) {
    return v_flex().flex_1().min_w(0).gap(5).accessibility_label(`${KIND[kind].label}: ${count[kind]}`)
      .child(metric(Math.round((count[kind] / count.total) * 100), "%", 22))
      .child(pillBar(count[kind] / count.total, KIND[kind].bg))
      .child(div().text_size(11.5).text_color(C.label).truncate().child(`${KIND[kind].label} · ${count[kind]}`));
  }

  row(r) {
    const commit = this.commits.of(r);
    const meta = [r.place, facts(r, commit)].filter(Boolean).join(" · ");
    return h_flex().id(`worker-${r.kind}-${r.id ?? r.address}`).flex_none().px(8).py(7).gap(10).items_center().rounded(14).cursor_pointer()
      .hover((s) => s.bg(C.soft)).on_click(() => openWorker(r))
      .accessibility_label([r.name, STATUS[r.status]?.[0], r.task].filter(Boolean).join(", "))
      .tooltip([r.name, r.task, commit && `${commit.id} ${commit.subject}`].filter(Boolean).join("\n"))
      .child(r.status && r.address ? face(r.address, r, 48)
        : h_flex().size(48).flex_none().items_center().justify_center().rounded_full().bg(C.charcoal).child(programIcon(r, 20, C.card)))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(h_flex().gap(6).items_center().child(div().flex_1().min_w(0).text_size(13).font_medium().truncate().child(r.name)).child(statusBadge(r.status)))
        .when(Boolean(r.task), (el) => el.child(div().text_size(11.5).truncate().child(r.task ?? "")))
        .when(Boolean(meta), (el) => el.child(div().text_size(11.5).text_color(C.label).truncate().child(meta))));
  }

  render(cx) {
    const count = counts(everyone());
    const rows = byUrgency(crewRows());
    this.commits.watch(rows, cx);
    const list = v_flex().id("board-workers").min_h(0).gap(2).overflow_y_scrollbar().mode("hover").children(rows.map((r) => this.row(r)));
    const usage = this.feed.state.lists?.usage, spent = usage ? todayLine(usage.data, usage.models, Date.now()) : null;
    const body = card().child(h_flex().flex_none().gap(8).items_center().child(div().flex_1().min_w(0).child(cardHeader("Agents", "agents")))
      .when(Boolean(spent), (el) => el.child(div().id("agents-spent").flex_none().px(8).py(5).rounded(10).text_size(12).text_color(C.label).cursor_pointer().hover((s) => s.bg(C.soft))
        .tooltip("Open Overview").accessibility_label(`${spent}. Open Overview`).on_click(() => showPage("stats")).child((spent ?? "").split(" + ")[0]))))
      .when(Boolean(spent?.includes(" + ")), (el) => el.child(div().flex_none().px(8).pb(4).text_size(11.5).text_color(C.label).child(`+ ${spent?.split(" + ").slice(1).join(" + ")}`)));
    if (!count.total) {
      return body.child(v_flex().flex_1().min_h(190).items_center().justify_center().gap(14)
        .child(div().text_size(18).font_medium().child("No agents running"))
        .child(div().text_size(13).text_color(C.label).child("Start one and its status shows up here."))
        .child(pill("agents-new", "New worker", { bg: C.charcoal, fg: C.card, hover: C.charcoalRaised, icon: "plus", onClick: newWorker })))
        .when(rows.length > 0, (el) => el.child(list.flex_1()));
    }
    const { width, height } = this.size ?? { width: 0, height: 0 };
    return body.child(div().flex_none().px(6).pt(12).child(metric(count.total, count.total === 1 ? "agent" : "agents", 42)))
      .child(this.measure(div().id("bubbles").flex_1().min_h(110).max_h(190).my(8)).child(bubbleChart(bubbles(count, width, height))))
      .child(h_flex().flex_none().px(6).pb(10).gap(14).children(["working", "needs", "idle"].map((k) => this.share(k, count))))
      .child(list.flex_1());
  }
}

export class ActiveCard {
  render() {
    const count = counts(everyone());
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

export class TerminalHead {
  render() {
    const agent = agents().find((a) => a.address === focused()?.agent);
    const row = h_flex().size_full().px(4).gap(10).items_center().text_color(C.card);
    if (!agent) {
      const left = panes().find((p) => p.terminal === focused()?.agent); // the shell of an agent that ended
      return row.child(div().flex_1().min_w(0).child(cardHeader(paneName(left) ?? "No agent running", "terminal", { dark: true })))
        .child(pill("terminal-new", "New worker", { bg: C.charcoalRaised, fg: C.card, hover: "#444448", icon: "plus", onClick: newWorker }));
    }
    const [label, color] = STATUS[agent.status];
    const known = crewRows().find((r) => r.address === agent.address);
    const name = known?.name ?? paneName(panes().find((p) => p.pane === agent.pane)) ?? agent.program.name;
    const open = () => {
      showPage("work");
      run("agent.focus", { terminal: agent.address });
    };
    return row
      .child(face(agent.address, agent.program, 40))
      .child(div().min_w(0).truncate().text_size(14).font_semibold().child(name))
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(C.muted).child(known?.task ?? agent.space_name))
      .child(h_flex().flex_none().gap(6).items_center().text_size(12.5).child(div().size(8).rounded_full().bg(color)).child(label))
      .child(h_flex().id("open-work").size(32).flex_none().items_center().justify_center().rounded_full().bg(C.charcoalRaised)
        .cursor_pointer().hover((s) => s.bg("#444448")).tooltip("Open full size").accessibility_label("Open full size")
        .on_click(open).child(icon("arrow", 16, C.card)));
  }
}
