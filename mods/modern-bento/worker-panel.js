import { div } from "gpui-kit";
import { h_flex, Input, InputState, v_flex } from "gpui-base";
import { checking, exec, hc, home, readTextFile, window } from "herdr";
import { C } from "./palette.js";
import { harness } from "./harness.js";
import { gitFacts, lastLines, sent } from "./kanban-model.js";
import { ago, shortFolder } from "./model.js";
import { button, statusBadge } from "./ui.js";

const LOOK_EVERY = 5000, LINES = 12;

/** One worker beside the columns: what it does, where, and a box to write to it. */
export class WorkerPanel {
  constructor(cx, notify) {
    this.address = null;
    this.say = notify; // tells the page a sentence after the panel closed
    this.typing = false;
    this.input = InputState.new({ value: "", placeholder: "Write to this worker" });
    this.input.on("focus", () => { this.typing = true; });
    this.input.on("blur", () => { this.typing = false; });
    this.input.on("submit", (_e, cx) => this.send(cx));
    cx.timer.every(LOOK_EVERY, (cx) => { if (this.address && window()?.visible !== false) this.look(cx); });
  }

  open(row, cx) {
    if (row.address === this.address) return;
    this.address = row.address;
    this.row = row;
    this.git = this.note = this.result = null;
    this.lines = [];
    this.typing = false;
    this.input.set_value("");
    cx.notify();
    this.look(cx);
  }

  close() {
    this.address = null;
    this.typing = false; // the box goes away without a blur event
  }

  /** Call from an event or a timer with the rows there are. An agent that ended closes its panel. */
  follow(rows, cx) {
    if (!this.address) return;
    const row = rows.find((r) => r.address === this.address && r.status);
    if (row) { this.row = row; return; }
    const unsent = this.input.value().trim();
    this.say(`${this.row.name} ended.${unsent ? ` Your message was not sent: ${unsent}` : ""}`);
    this.close();
    cx.notify();
  }

  look(cx) {
    if (checking()) return;
    const { address, row } = this, folder = harness()?.folder;
    const set = (key, value) => {
      if (this.address !== address || JSON.stringify(this[key]) === JSON.stringify(value)) return;
      this[key] = value;
      cx.notify();
    };
    cx.spawn(async () => {
      await Promise.all([
        hc(["read", address]).then((r) => { if (r.code === 0) set("lines", lastLines(r.stdout, LINES)); }).catch(() => {}),
        row.cwd && !row.machine
          ? exec("git", ["--no-optional-locks", "status", "--porcelain=v2", "--branch"], { cwd: row.cwd, timeout: 5000 }).then((r) => set("git", r.code === 0 ? gitFacts(r.stdout) : null)).catch(() => {}) : null,
        // Names from plans are plain; others might leave the folder.
        folder && /^[\p{L}\p{N}][\p{L}\p{N} ._-]*$/u.test(row.name)
          ? readTextFile(`${folder}/Projects/${row.name}.md`).then((t) => set("note", t === null ? null : `${folder}/Projects/${row.name}.md`)).catch(() => {}) : null,
      ]);
    });
  }

  /** Why the box is off, or null. */
  off() {
    if (this.row.status === "blocked") return "It waits for you in its terminal. Answer there.";
    if (this.row.machine) return "It runs on another machine. Write to it in its terminal.";
    return harness() ? null : "Choose where notes go first, on the Inbox page.";
  }

  send(cx) {
    const { address } = this, text = this.input.value();
    if (!address || this.sending || this.off()) return;
    this.sending = true;
    this.result = { ok: true, text: "Sending…" };
    cx.notify();
    cx.spawn(async (cx) => {
      let result;
      // tell.sh types nothing where no agent runs. It may wait a minute while someone types there.
      try { result = sent((await exec("sh", [`${harness().folder}/tell.sh`, address, text], { timeout: 200_000 })).code); } catch { result = sent(3); }
      this.sending = false;
      if (this.address !== address) this.say(result.ok ? null : `${result.text} (${text})`);
      else {
        this.result = result;
        if (result.ok && this.input.value() === text) this.input.set_value("");
      }
      cx.notify();
    });
  }

  render({ openTerminal, openNote, close }) {
    const { row, git } = this, off = this.off();
    const many = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;
    const fact = (label, value) => div().text_size(12.5).when(Boolean(value), (el) => el.child(h_flex().gap(8).items_start()
      .child(div().w(62).flex_none().text_color(C.label).child(label)).child(div().flex_1().min_w(0).child(value ?? ""))));
    const branch = git && [git.branch, git.ahead ? `${git.ahead} ahead` : "", git.behind ? `${git.behind} behind` : "", git.ahead === null ? "not pushed yet" : ""].filter(Boolean).join(" · ");
    return v_flex().w(320).flex_none().min_h(0).p(16).gap(10).rounded(22).bg(C.card)
      .child(h_flex().flex_none().gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(16).font_semibold().child(row.name)).child(statusBadge(row.status))
        .child(button("panel-close", "Close", { onClick: close })))
      .child(v_flex().flex_none().gap(5)
        .child(fact("Task", row.task)).child(fact("Since", ago(row.since, Date.now()))).child(fact("Folder", row.cwd && shortFolder(row.cwd, home())))
        .child(fact("Branch", branch)).child(fact("Changes", git && (git.changed ? many(git.changed, "file") : "none"))))
      .child(v_flex().id("panel-lines").flex_1().min_h(60).p(10).rounded(14).bg(C.charcoal).text_color(C.card).text_size(11).overflow_y_scrollbar().mode("hover")
        .children(this.lines.map((l) => div().flex_none().child(l))))
      .child(off ? div().flex_none().text_size(12.5).text_color(C.label).child(off)
        : Input.new(this.input).flex_none().h(38).px(14).items_center().rounded_full().bg(C.soft).text_size(13).text_color(C.charcoal))
      .when(Boolean(this.result), (el) => el.child(div().flex_none().text_size(12.5).child(this.result?.text ?? "")))
      .child(h_flex().flex_none().flex_wrap().gap(8)
        .when(!off, (el) => el.child(button("panel-send", "Send", { strong: true, onClick: this.sending ? null : (_e, cx) => this.send(cx) })))
        .child(button("panel-open", "Open terminal", { strong: Boolean(off), onClick: openTerminal }))
        .when(Boolean(this.note), (el) => el.child(button("panel-note", "Notes", { onClick: () => openNote(this.note) }))));
  }
}
