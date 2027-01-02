import { div } from "gpui-kit";
import { checking } from "herdr";
import { h_flex, v_flex } from "gpui-base";
import { C, originalLook } from "./palette.js";
import { crewRows, everyone, openWorker } from "./crew.js";
import { Cards, openFile } from "./harness.js";
import { columns } from "./kanban-model.js";
import { ago } from "./model.js";
import { Progress } from "./progress.js";
import { badge, openInbox, page, progressMark, statusBadge, tag, waiting } from "./ui.js";
import { Hold } from "./watch.js";
import { face, photoOf } from "./avatar.js";
import { photoSignature, Redraws } from "./photos.js";
import { coordinator } from "./coordinator.js";
import { LEAD, shownFrom } from "./names.js";
import { WorkerPanel } from "./worker-panel.js";

const TITLES = { queued: "Queued", working: "Working", needs: "Needs you", done: "Done" };
const KIND = {
  get plan() { return ["Plan", C.second]; }, get question() { return ["Question", C.main]; },
  get comment() { return ["To send", C.main]; }, get reply() { return ["To send", C.main]; },
  get done() { return ["Done", C.soft]; },
};

/** Where all work stands. A column says what is true, so nothing here can be dragged. */
export class KanbanPage {
  constructor(cx) {
    this.photos = new Redraws();
    this.cards = new Cards(cx);
    this.progress = new Progress(cx);
    this.notices = []; // each stays until it is clicked: it may hold the only copy of a text
    this.panel = new WorkerPanel(cx, (text, cx) => { this.notices.push(text); cx.notify(); });
    this.hold = new Hold(cx, () => page() === "kanban", [this.panel.box]);
    cx.timer.every(1000, (cx) => { this.panel.follow(crewRows(), cx); });
  }

  /** `mark`: what stands in the lower right corner. */
  box(entry, title, aside, foot, onClick, on, mark = null, task = "") {
    return v_flex().id(entry.key).flex_none().p(12).gap(6).rounded(16).bg(C.card).cursor_pointer().hover((s) => (originalLook() ? s.opacity(0.85) : s.bg(C.soft)))
      .border(2).border_color(on ? C.charcoal : C.card).accessibility_label(title)
      .when(typeof onClick === "function", (el) => el.on_click(onClick))
      .child(h_flex().gap(8).items_start().children(aside)).child(div().text_size(13.5).font_semibold().child(title))
      .when(Boolean(task), (el) => el.child(div().truncate().text_size(12).text_color(C.label).child(task)))
      .when(Boolean(foot || mark), (el) => el.child(h_flex().gap(8).items_center().child(div().flex_1().min_w(0).truncate().text_size(12).text_color(C.label).child(foot))
        .children(mark ? [mark] : [])));
  }

  entry(entry, rows, now) {
    if (entry.card) {
      const c = entry.card, [label, color] = c.broken ? ["Cannot read", C.soft] : KIND[c.kind];
      return this.box(entry, c.broken ? c.name : c.title, [div().flex_1().min_w(0).truncate().text_size(12).text_color(C.label).child(shownFrom(c.from ?? "")), tag(label, color)], ago(c.created, now), () => openInbox(entry.key));
    }
    const a = entry.agent;
    let row = rows.find((r) => r.address === a.address) ?? { address: a.address, name: a.title || a.address, status: a.status, since: a.since };
    const lead = a.address === coordinator()?.address, far = this.progress.of(a);
    if (lead) row = { ...row, name: LEAD };
    return this.box(entry, row.name, [face(a.address, row, 48, { name: row.name }), div().flex_1(), statusBadge(a.status)], (far ? [ago(a.since, now)] : [row.task, ago(a.since, now)]).filter(Boolean).join(" · "),
      (_e, cx) => { this.panel.open({ ...row, status: a.status, lead }, cx); }, this.panel.shows(row), far && progressMark(far), far ? row.task : "");
  }

  render(cx) {
    this.panel.box.typing.begin();
    this.cards.watch(cx);
    const rows = crewRows(), now = Date.now(), all = columns(this.cards.list, everyone());
    // Only the photos this page draws: the entries' faces and the open panel's. A plain terminal row that
    // Kanban shows no picture for must not start a redraw burst.
    const drawn = [...Object.values(all).flat().filter((e) => e.agent).map((e) => photoOf(e.agent.address)), photoOf(this.panel.row?.address)];
    this.photos.changed(photoSignature(drawn), cx, !checking());
    const open = this.panel.row !== null;
    return v_flex().size_full().min_h(0).gap(12).text_color(C.charcoal).track_focus(this.hold.handle)
      .children(this.notices.map((text, i) => h_flex().id(`kanban-notice-${i}`).flex_none().px(16).py(10).rounded(22).bg(C.main).text_color(C.mainInk).text_size(13).cursor_pointer()
        .on_click((_e, cx) => { this.notices.splice(i, 1); cx.notify(); }).child(div().min_w(0).child(text))))
      .child(this.cards.state === "loading" ? waiting() : h_flex().flex_1().min_h(0).gap(12).items_stretch()
        .child(h_flex().id("kanban-columns").flex_1().min_w(0).min_h(0).gap(12).items_stretch().overflow_x_scroll()
          .children(Object.entries(TITLES).map(([key, title]) => v_flex().flex_1().min_w(174).min_h(0).p(8).gap(8).rounded(22).bg(C.column)
            .child(h_flex().flex_none().h(28).px(4).gap(8).items_center().child(div().text_size(14).font_semibold().child(title))
              .child(badge(all[key].length, key === "needs" && all[key].length ? {} : { bg: C.card, fg: C.charcoal })))
            .child(v_flex().id(`column-${key}`).flex_1().min_h(0).gap(8).overflow_y_scrollbar().mode("hover").children(all[key].map((e) => this.entry(e, rows, now)))))))
        .when(open, (el) => el.child(open ? this.panel.render({
          close: (_e, cx) => { this.panel.close(); cx.notify(); },
          openTerminal: () => openWorker(this.panel.row.kind === "tab" ? { ...this.panel.row, kind: "agent" } : this.panel.row),
          openNote: openFile,
        }, cx) : div())));
  }
}
