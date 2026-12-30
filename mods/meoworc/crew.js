import { agents, checking, exec, machines, panes, run, spaces, terminals, window } from "herdr";
import { ago, helpers, workerRows, workers } from "./model.js";
import { harness } from "./harness.js";
import { openTab, showPage } from "./ui.js";

/** Agents with a pane, and those without: helpers, and agents sent to the background. */
export const everyone = () => [...agents(), ...helpers(terminals(), panes()).filter((h) => h.status)];

export const crewRows = () => {
  const own = panes(), all = spaces();
  return workerRows(all, own, machines(), helpers(terminals(), own), workers(agents(), own, all, harness()?.coordinator));
};

/** Opens one row of the lists at full size. */
export function openWorker(row) {
  if (row.kind === "tab") return openTab(row.id);
  showPage("work");
  if (row.kind === "agent") return run("agent.focus", { terminal: row.address });
  if (row.tab) run("tab.select", { id: row.tab });
  run("terminal.peek", { terminal: row.address });
}

const LOOK_EVERY = 15_000;
const key = (row) => `${row.machine ?? ""}\n${row.cwd}`;

/** The latest commit in each agent's folder. Read-only git, and only for folders on show. */
export class Commits {
  constructor(cx) {
    this.found = new Map(); // key -> { id, subject } or null; missing while unknown
    this.rows = [];
    cx.timer.every(LOOK_EVERY, (cx) => {
      if (window()?.visible === false) return;
      this.look(this.rows, cx);
      cx.notify(); // the times shown grow too
    });
  }

  /** Call from render with the rows shown. Asks git only about folders it has not seen. */
  watch(rows, cx) {
    this.rows = rows.filter((r) => r.status && r.cwd);
    const fresh = this.rows.filter((r) => !this.found.has(key(r)));
    if (fresh.length && !checking()) this.look(fresh, cx);
  }

  look(rows, cx) {
    for (const [k, r] of new Map(rows.map((r) => [key(r), r]))) {
      if (!this.found.has(k)) this.found.set(k, null);
      this.ask(k, r, cx);
    }
  }

  async ask(k, { cwd, machine }, cx) {
    let commit = null;
    try {
      const r = await exec("git", ["--no-optional-locks", "log", "-1", "--no-show-signature", "--format=%h%x09%s"], { cwd, on: machine, timeout: 5000 });
      const [id, ...subject] = r.stdout.trim().split("\t");
      if (r.code === 0 && id) commit = { id, subject: subject.join(" ") };
    } catch { /* no git, no folder, or the machine is away: show none */ }
    if (commit?.id === this.found.get(k)?.id) return;
    this.found.set(k, commit);
    cx.notify();
  }

  of(row) { return row.status && row.cwd ? this.found.get(key(row)) ?? null : null; }
}

/** "a1b2c3d · 4m", with whichever of the two is known. */
export const facts = (row, commit) => [commit?.id, row.status ? ago(row.since, Date.now()) : ""].filter(Boolean).join(" · ");
