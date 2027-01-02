import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, exec, home, readTextFile, window } from "herdr";
import { C } from "./palette.js";
import { face, photoOf } from "./avatar.js";
import { photoSignature, Redraws } from "./photos.js";
import { crewRows } from "./crew.js";
import { harness } from "./harness.js";
import { ask } from "./coordinator.js";
import { gitFacts, Letters, placeOf, sent, who } from "./kanban-model.js";
import { ago, shortFolder } from "./model.js";
import { LEAD } from "./names.js";
import { request } from "./requests.js";
import { runShell, slash } from "./platform.js";
import { factLines, section } from "./split.js";
import { AGENTS, sessionAt, workerLine } from "./stats-model.js";
import { talk } from "./talk.js";
import { conversation } from "./talk-model.js";
import { button, page, prose, statusBadge, TextBox, waitingPart } from "./ui.js";
import { liveAgents, usageFeed } from "./usage.js";

const LOOK_EVERY = 5000;

/** One worker beside the columns: what it does, where, what was said last, and a box to write to it or about it. */
export class WorkerPanel {
  constructor(cx, say) {
    this.photos = new Redraws();
    this.row = null; // the worker it shows
    this.say = say; // tells the page a sentence
    this.letters = new Letters();
    this.to = "worker"; // or "lead": who gets the words
    this.box = new TextBox("Write what to do, or ask something", (cx) => this.send(cx));
    this.usage = usageFeed(cx, { wanted: () => page() === "kanban" && this.row !== null });
    cx.timer.every(LOOK_EVERY, (cx) => { if (this.row && page() === "kanban" && window()?.visible !== false) this.look(cx); });
  }

  shows(row) { return this.row !== null && who(row) === who(this.row); }
  /** The letter in the box: one for each worker and each who gets it. */
  letter(row = this.row, to = this.to) { return { ...row, to }; }
  keep() { if (this.row) this.letters.of(this.letter()).text = this.box.value; }

  address(to, cx) {
    if (to === this.to) return;
    this.keep();
    this.to = to;
    this.box.value = this.letters.of(this.letter()).text;
    cx.notify();
  }

  open(row, cx) {
    if (this.shows(row)) return;
    this.keep();
    this.row = row;
    this.git = this.note = this.place = this.said = null;
    this.to = !row.lead && (row.status === "blocked" || row.machine) ? "lead" : "worker";
    this.box.value = this.letters.of(this.letter()).text;
    cx.notify();
    this.look(cx);
    this.usage.look(cx);
  }

  close() {
    this.keep();
    this.row = this.said = null;
  }

  /** Call from an event or a timer with the rows there are. An agent that ended closes its panel. */
  follow(rows, cx) {
    this.keep();
    const said = this.letters.gone(rows);
    if (this.row) {
      const row = rows.find((r) => r.status && this.shows(r));
      if (row) {
        if (row.status !== this.row.status) cx.notify();
        this.row = this.row.lead ? { ...row, name: this.row.name, lead: true } : row;
        if (this.off()) this.box.typing.leave(); // its box goes away, perhaps not before the next key
      } else {
        if (!said.some((t) => t.startsWith(`${this.row.name} ended.`))) said.push(`${this.row.name} ended.`);
        this.row = this.said = null;
        cx.notify();
      }
    }
    for (const text of said) this.say(text, cx);
  }

  look(cx) {
    if (checking()) return;
    const { row } = this, folder = harness()?.folder;
    const set = (key, value) => {
      if (!this.shows(row) || JSON.stringify(this[key]) === JSON.stringify(value)) return;
      this[key] = value;
      cx.notify();
    };
    const git = (...args) => exec("git", ["--no-optional-locks", ...args], { cwd: row.cwd, timeout: 5000 }), here = row.cwd && !row.machine;
    cx.spawn(async () => {
      await Promise.all([
        this.listen(cx),
        here ? Promise.all([git("rev-parse", "--path-format=absolute", "--show-toplevel", "--git-dir", "--git-common-dir"), git("config", "--get", "remote.origin.url")])
          .then(([at, remote]) => set("place", at.code === 0 ? placeOf(at.stdout, remote.stdout) : null)).catch(() => {}) : null,
        here ? git("status", "--porcelain=v2", "--branch").then((r) => set("git", r.code === 0 ? gitFacts(r.stdout) : null)).catch(() => {}) : null,
        // Names from plans are plain; others might leave the folder.
        folder && /^[\p{L}\p{N}][\p{L}\p{N} ._-]*$/u.test(row.name)
          ? readTextFile(`${folder}/Projects/${row.name}.md`).then((t) => set("note", t === null ? null : `${folder}/Projects/${row.name}.md`)).catch(() => {}) : null,
      ]);
    });
  }

  /** The worker's session as "agent:id", or null when it is not certain which it is. */
  session() {
    const usage = this.usage.state.lists?.usage;
    return usage && !this.row.machine ? sessionAt(usage.data, this.row.address, liveAgents()) : null;
  }

  /** Reads what was said last. Kept for the open panel only. */
  async listen(cx) {
    const { row } = this, key = this.session();
    if (!key || this.reading) return;
    this.reading = true;
    const known = this.said?.key === key ? this.said : null, a = await talk(key, known?.seen).finally(() => { this.reading = false; });
    if (!this.shows(row) || a.same || (a.problem && a.problem === known?.problem)) return;
    this.said = { ...known, problem: null, ...a, key };
    cx.notify();
  }

  /** Why there is no conversation to show. */
  silence() {
    const { row } = this, { state } = this.usage, live = liveAgents().find((l) => l.address === row.address);
    if (row.machine) return "It runs on another machine, so its conversation cannot be read here.";
    if (live && !Object.hasOwn(AGENTS, live.agent)) return `Conversations of ${live.label ?? "this agent"} cannot be read here.`;
    if (!state.lists?.usage) return state.problem ?? "Looking for its session…";
    return "It is not certain which session this is, so none is shown. A new one is found within 5 minutes.";
  }

  /** Why the box is off, or null. */
  off() {
    if (this.to === "lead") return harness() ? null : "Choose where notes go first, on the Inbox page.";
    if (this.row.status === "blocked") return "It waits for you in its terminal. Answer there.";
    if (this.row.machine) return "It runs on another machine. Write to it in its terminal.";
    return harness() ? null : "Choose where notes go first, on the Inbox page.";
  }

  send(cx) {
    this.follow(crewRows(), cx); // the box may still be there for an agent that ended just now
    const { row, to } = this, text = this.box.value;
    if (!row || this.off()) return;
    const letter = this.letter(row, to);
    if (!this.letters.begin(letter, text)) return;
    cx.notify();
    cx.spawn(async (cx) => {
      let result;
      try {
        // tell.sh types nothing where no agent runs. It may wait a minute while someone types there.
        if (to === "worker") result = sent((await runShell([slash(`${harness().folder}/tell.sh`), row.address, text], { timeout: 200_000 })).code);
        else result = { ok: true, text: (await ask(request("worker", row, text)))?.told === false ? `Kept for ${LEAD}, which is not running.` : `${LEAD} has it, and answers in the Inbox.` };
      } catch (e) { result = to === "worker" ? sent(3) : { ok: false, text: e.message }; }
      this.keep();
      const lost = this.letters.end(letter, result);
      if (lost) this.say(lost, cx);
      else if (this.shows(row)) { if (result.ok && this.to === to && this.box.value === text) this.box.value = ""; }
      else if (!result.ok) this.say(`${row.name}: ${result.text} Your message is still in its box.`, cx);
      cx.notify();
    });
  }

  messages(row, now) {
    const key = this.session(), said = conversation(this.said, key);
    if (!said) return [key ? waitingPart() : div().text_color(C.label).child(this.silence())];
    if (said.problem || !said.messages.length) return [div().text_color(C.label).child(said.problem ?? "Nothing was said yet.")];
    return said.messages.toReversed().map((m, i) => v_flex().flex_none().gap(3).px(12).py(9).rounded(14).bg(m.who === "you" ? C.main : C.soft).text_color(m.who === "you" ? C.mainInk : C.charcoal)
      .child(div().text_size(11.5).text_color(m.who === "you" ? C.mainInk : C.label).child([m.who === "you" ? "You" : row.name, ago(m.at, now), m.cut && "shortened"].filter(Boolean).join(" · ")))
      .child(prose(`talk-${said.key}-${m.at}-${i}`, m.text, 4000, { ink: m.who === "you" ? C.mainInk : C.charcoal })));
  }

  render({ openTerminal, openNote, close }, cx) {
    const { row, git, place } = this, off = this.off(), { sending, result } = this.letters.of(this.letter()), now = Date.now(), session = this.session();
    this.photos.changed(photoSignature([photoOf(row?.address)]), cx, !checking());
    const usage = this.usage.state.lists?.usage, used = usage && !row.machine ? workerLine(usage.data, usage.models, row.address, liveAgents()) : null;
    const branch = git && [git.branch, git.ahead ? `${git.ahead} ahead` : "", git.behind ? `${git.behind} behind` : "", git.ahead === null ? "not pushed yet" : ""].filter(Boolean).join(" · ");
    const id = session?.slice(session.indexOf(":") + 1);
    const choice = (to, label) => h_flex().id(`to-${to}`).h(26).px(12).items_center().rounded_full().bg(this.to === to ? C.main : C.soft).text_color(this.to === to ? C.mainInk : C.charcoal).text_size(12).font_medium().cursor_pointer()
      .accessibility_label(`Write to ${label}`).on_click((_e, cx) => this.address(to, cx)).child(label);
    return v_flex().w(360).flex_none().min_h(0).p(16).gap(12).rounded(22).bg(C.card)
      .child(h_flex().flex_none().gap(12).items_center().child(face(row.address, row, 48, { name: row.name }))
        .child(v_flex().flex_1().min_w(0).gap(1).child(div().truncate().text_size(16).font_semibold().child(row.name))
          .when(Boolean(row.task), (el) => el.child(div().id("panel-task").truncate().text_size(12.5).text_color(C.label).tooltip(row.task ?? "").child(row.task ?? ""))))
        .child(statusBadge(row.status))
        .child(button("panel-close", "Close", { onClick: close })))
      .child(v_flex().id("panel-body").flex_1().min_h(60).gap(14).overflow_y_scrollbar().mode("hover").text_size(12.5)
        .child(factLines([["Since", ago(row.since, now)], ["Used", used], ["Repository", place?.repo ?? (row.cwd && shortFolder(row.cwd, home()))], ["Branch", branch],
          ["Worktree", place?.worktree && shortFolder(place.worktree, home())], ["Changes", git && (git.changed ? `${git.changed} file${git.changed === 1 ? "" : "s"}` : "none")],
          ["Session", id && h_flex().id("panel-session").gap(6).items_center().cursor_pointer().tooltip("Copy the session id").accessibility_label("Copy the session id")
            .on_click((_e, cx) => { cx.write_to_clipboard(id); this.copied = id; cx.notify(); })
            .child(div().min_w(0).truncate().child(id)).child(div().flex_none().text_size(11.5).font_semibold().child(this.copied === id ? "Copied" : "Copy"))]]))
        .child(section("Last conversation, newest first", ...this.messages(row, now))))
      .when(!row.lead, (el) => el.child(h_flex().flex_none().gap(6).items_center().child(div().text_size(12).text_color(C.label).child("To")).child(choice("worker", row.name.slice(0, 24))).child(choice("lead", LEAD))))
      .child(off ? div().flex_none().text_size(12.5).text_color(C.label).child(off) : this.box.draw().flex_none())
      .when(Boolean(result), (el) => el.child(div().flex_none().text_size(12.5).child(result?.text ?? "")))
      .child(h_flex().flex_none().flex_wrap().gap(8)
        .when(!off, (el) => el.child(button("panel-send", "Send", { strong: true, onClick: sending !== null ? null : (_e, cx) => this.send(cx) })))
        .child(button("panel-open", "Open session", { strong: Boolean(off), onClick: openTerminal }))
        .when(Boolean(this.note), (el) => el.child(button("panel-note", "Notes", { onClick: () => openNote(this.note) }))));
  }
}
