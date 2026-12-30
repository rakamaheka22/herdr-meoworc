import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, exec, hc, home, readTextFile, window } from "herdr";
import { C } from "./palette.js";
import { crewRows } from "./crew.js";
import { harness } from "./harness.js";
import { gitFacts, lastLines, Letters, sent, who } from "./kanban-model.js";
import { ago, shortFolder } from "./model.js";
import { workerLine } from "./stats-model.js";
import { button, page, statusBadge, TextBox } from "./ui.js";
import { liveAgents, usageFeed } from "./usage.js";

const LOOK_EVERY = 5000, LINES = 12;

/** One worker beside the columns: what it does, where, and a box to write to it. */
export class WorkerPanel {
  constructor(cx, say) {
    this.row = null; // the worker it shows
    this.say = say; // tells the page a sentence
    this.letters = new Letters();
    this.box = new TextBox("Write to this worker", (cx) => this.send(cx));
    this.usage = usageFeed(cx, () => page() === "kanban" && this.row !== null);
    cx.timer.every(LOOK_EVERY, (cx) => { if (this.row && window()?.visible !== false) this.look(cx); });
  }

  shows(row) { return this.row !== null && who(row) === who(this.row); }
  keep() { if (this.row) this.letters.of(this.row).text = this.box.value; }

  open(row, cx) {
    if (this.shows(row)) return;
    this.keep();
    this.row = row;
    this.git = this.note = null;
    this.lines = [];
    this.box.value = this.letters.of(row).text;
    cx.notify();
    this.look(cx);
    this.usage.look(cx);
  }

  close() {
    this.keep();
    this.row = null;
  }

  /** Call from an event or a timer with the rows there are. An agent that ended closes its panel. */
  follow(rows, cx) {
    this.keep();
    const said = this.letters.gone(rows);
    if (this.row) {
      const row = rows.find((r) => r.status && this.shows(r));
      if (row) {
        if (row.status !== this.row.status) cx.notify();
        this.row = row;
        if (this.off()) this.box.typing.leave(); // its box goes away, perhaps not before the next key
      } else {
        if (!said.some((t) => t.startsWith(`${this.row.name} ended.`))) said.push(`${this.row.name} ended.`);
        this.row = null;
        cx.notify();
      }
    }
    for (const text of said) this.say(text, cx);
  }

  look(cx) {
    if (checking()) return;
    const { row } = this, { address } = row, folder = harness()?.folder;
    const set = (key, value) => {
      if (!this.shows(row) || JSON.stringify(this[key]) === JSON.stringify(value)) return;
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
    this.follow(crewRows(), cx); // the box may still be there for an agent that ended just now
    const { row } = this, text = this.box.value;
    if (!row || this.off() || !this.letters.begin(row, text)) return;
    cx.notify();
    cx.spawn(async (cx) => {
      let result;
      // tell.sh types nothing where no agent runs. It may wait a minute while someone types there.
      try { result = sent((await exec("sh", [`${harness().folder}/tell.sh`, row.address, text], { timeout: 200_000 })).code); } catch { result = sent(3); }
      this.keep();
      const lost = this.letters.end(row, result);
      if (lost) this.say(lost, cx);
      else if (this.shows(row)) { if (result.ok && this.box.value === text) this.box.value = ""; }
      else if (!result.ok) this.say(`${row.name}: ${result.text} Your message is still in its box.`, cx);
      cx.notify();
    });
  }

  render({ openTerminal, openNote, close }) {
    const { row, git } = this, off = this.off(), { sending, result } = this.letters.of(row);
    const usage = this.usage.state.lists?.usage, used = usage && !row.machine ? workerLine(usage.data, usage.models, row.address, liveAgents()) : null;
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
        .child(fact("Branch", branch)).child(fact("Changes", git && (git.changed ? many(git.changed, "file") : "none"))).child(fact("Used", used)))
      .child(v_flex().id("panel-lines").flex_1().min_h(60).p(10).rounded(14).bg(C.charcoal).text_color(C.card).text_size(11).overflow_y_scrollbar().mode("hover")
        .children(this.lines.map((l) => div().flex_none().child(l))))
      .child(off ? div().flex_none().text_size(12.5).text_color(C.label).child(off)
        : this.box.draw().flex_none())
      .when(Boolean(result), (el) => el.child(div().flex_none().text_size(12.5).child(result?.text ?? "")))
      .child(h_flex().flex_none().flex_wrap().gap(8)
        .when(!off, (el) => el.child(button("panel-send", "Send", { strong: true, onClick: sending !== null ? null : (_e, cx) => this.send(cx) })))
        .child(button("panel-open", "Open terminal", { strong: Boolean(off), onClick: openTerminal }))
        .when(Boolean(this.note), (el) => el.child(button("panel-note", "Notes", { onClick: () => openNote(this.note) }))));
  }
}
