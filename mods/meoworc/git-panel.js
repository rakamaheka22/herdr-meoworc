// The Git panel's reading part: head card, tabs with counts, the commit graph with lanes, the detail card
// (commit or uncommitted) and its changed files, and one file's changes with hunks, word marks and a wide
// view. Nothing here writes or runs a git command of its own: git.js does the reading, git-model.js the
// parsing. Reading happens only while the panel is on show and the window is active, one scan at a time,
// following the folder with watchFolder and a slow poll.
import { PathBuilder, div, list } from "gpui-kit";
import { Input, InputState, Scrollbar, h_flex, v_flex } from "gpui-base";
import { agents, checking, focused, home, layout, panes, run, settings, spaces, watchFolder, window } from "herdr";
import { C, isDark, seriesOn } from "./palette.js";
import { crewRows } from "./crew.js";
import { coordinator } from "./coordinator.js";
import { LEAD_TITLE } from "./names.js";
import { faceColour, initialsFor } from "./initials.js";
import { paneName, shortFolder, stamp } from "./model.js";
import { ageWords, aheadBehind, countText, countWord, diffHeadline, diffNote, diffRows, fileTotals, fileWords, filterNote, lanes, shortParent } from "./git-model.js";
import { branches, checkTimedOut, commitCount, commitFiles, commonDirOf, counts, fetchRemote, fileDiff, log, planPush, probe, pullFastForward, pushBranch, stashFileDiff, stashFiles, stashPop, stashPush, stashes, switchBranch, timedOutWrite, uncommittedFiles, unlockTimedOut, worktrees, writeRunning } from "./git.js";
import { pathInside, pushQuestion } from "./git-write-model.js";
import { findNode, icon, pill, scriptPx, stop } from "./ui.js";

export const PAGE = 40; // commits a page
export const LINES = 300; // diff rows shown at first; Show more adds this many
export const LANE_W = 12;
export const LANE_MAX = 5; // lanes drawn; more are capped so the title always has room
export const ROW_NARROW = 32; // one-line graph rows at a narrow panel
export const ROW_WIDE = 46; // graph rows at a wide panel: title on the first line, author and age below
export const WIDE_AT = 520; // panel width from which graph rows show the author's name on a quiet second line
export const POLL_MS = 8000; // slow poll while the panel shows
export const STILL_AFTER = 10_000; // after about 10 s the panel says Still running with the time
export const DETAIL_MIN = 150;
export const DETAIL_MAX = 620;
/** The chrome around the graph at a narrow panel, for the room left at a window height (tests use it). */
export const CHROME = { panel: 48, head: 64, tabs: 30, gap: 10 };
export const graphRowsAt = (windowHeight, detailHeight = 330) =>
  Math.floor((windowHeight - CHROME.panel - CHROME.head - CHROME.tabs - CHROME.gap * 3 - detailHeight) / ROW_NARROW);
export const LANE_COLOURS = ["#3563C9", "#1F7A5C", "#B4522A", "#7C4A93", "#7A5B0F", "#2C7C8A", "#9B3F5E"];

/** Diff colours for the look drawn now: added and removed grounds and inks, the stronger word marks, and
 *  the plain inks of + and − counts. All pairs are tested for 4.5:1 in light and dark pages. */
export function diffColours() {
  return isDark()
    ? { addGround: "#1E3A2C", delGround: "#3D2326", wordAddGround: "#2F6B4C", wordDelGround: "#7A3B3B", addInk: "#C8F0D8", delInk: "#F7C9C9" }
    : { addGround: "#E6F4EA", delGround: "#FCE8E6", wordAddGround: "#A6DDB9", wordDelGround: "#F2B2AE", addInk: "#0B5A2B", delInk: "#8A1C1C" };
}
export const laneColour = (i) => seriesOn(LANE_COLOURS[((i % LANE_COLOURS.length) + LANE_COLOURS.length) % LANE_COLOURS.length], C.surface);

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
// Event handlers and timers start async work through cx.spawn, so a notify after an await redraws the panel.
const anyway = (cx, work) => { if (typeof cx?.spawn === "function") cx.spawn((c) => work(c)); else work(cx); };
const wait = (cx, ms) => new Promise((resolve) => cx.timer.after(ms, () => resolve()));
const mono = () => String(layout()?.font ?? settings()?.font_family ?? settings()?.font ?? "JetBrains Mono");
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const UP = ["up", "arrowup", "arrow-up"], DOWN = ["down", "arrowdown", "arrow-down"];
const LEFT = ["left", "arrowleft", "arrow-left"], RIGHT = ["right", "arrowright", "arrow-right"];

// Each worker keeps a place (tab, chosen commit, file, scrolling) while the app runs; scans are shared per folder
// and machine, so two workers in one folder share the scan and not the place.
const PLACE_FIELDS = ["chosenFolder", "selected", "entries", "stagedCount", "stagedFiles", "unstagedFiles", "untrackedTotal", "untrackedCapped", "untrackedTimeout", "file", "fileIndex", "fileCursor", "fileState", "linesLimit", "detailHeight", "cursor", "copied", "filesLoading", "filesError", "showDetails", "repos", "candsKey", "detailToken", "fileToken", "writeError", "writeDone", "writeShowDetails", "tab", "branches", "branchesLoading", "branchesError", "branchesKey", "stashes", "stashesLoading", "stashesError", "stashesKey", "stashSelected", "stashFiles", "stashFilesLoading", "stashFilesError", "stashFile", "stashFileIndex", "stashFileCursor", "stashFileState", "stashFileToken", "stashUntracked"];
const SCAN_FIELDS = ["loading", "problem", "repo", "commits", "graph", "laneWidth", "commitCount", "counts", "hasMore", "moreLoading", "moreError", "uncommittedCount", "uncommittedCapped", "scannedAt"];
const newPlace = () => ({
  chosenFolder: null, selected: null, entries: [], stagedCount: 0, stagedFiles: [], unstagedFiles: [], untrackedTotal: 0,
  untrackedCapped: false, untrackedTimeout: false,
  file: null, fileIndex: -1, fileCursor: null, fileState: null, linesLimit: LINES, detailHeight: 330, cursor: null,
  copied: null, filesLoading: false, filesError: null, showDetails: false, repos: [], candsKey: null,
  detailToken: null, fileToken: null,
  writeError: null, writeDone: null, writeShowDetails: false,
  tab: "graph", branches: null, branchesLoading: false, branchesError: null, branchesKey: null,
  stashes: null, stashesLoading: false, stashesError: null, stashesKey: null,
  stashSelected: null, stashFiles: null, stashFilesLoading: false, stashFilesError: null,
  stashFile: null, stashFileIndex: -1, stashFileCursor: null, stashFileState: null, stashFileToken: null, stashUntracked: true,
});
// One source for the uncommitted number: the same probe counts the changed files and the untracked files that
// the changed-files view lists, so the row, its label, the detail's counts and the list always agree.
const uncommittedOf = (p) => ({ uncommittedCount: (p?.staged ?? 0) + (p?.unstaged ?? 0) + (p?.untracked ?? 0), uncommittedCapped: Boolean(p?.untrackedCapped) });
const folderBase = (f) => String(f ?? "").replaceAll("\\", "/").replace(/\/+$/, "").split("/").pop() ?? "";
const newScan = (key, folder, machine) => ({
  key, folder, machine, loading: false, problem: null, repo: null, commits: [], graph: [], laneWidth: 0,
  commitCount: 0, counts: { branches: 0, stashes: 0 }, hasMore: false, moreLoading: false, moreError: "",
  uncommittedCount: 0, uncommittedCapped: false, scannedAt: 0,
});
const folderLabel = (name) => `${name || "This worker"}'s folder`;

export class GitPanel {
  constructor(cx) {
    this.focus = cx.focus_handle();
    this.closed = false;
    this.scans = new Map(); // key folder+machine -> shared scan
    this.places = new Map(); // worker key -> its own place
    this.activeScans = new Set();
    this.againKeys = new Set();
    this.workerKey = null; this.context = null; this.ctxSig = null; this.epoch = 0;
    this.workerSlots = new Map(); this.nextSlot = 0; this.workerSlot = 0;
    this.scanRef = null; this.scanKey = null; this.machine = null; this.scanning = false;
    Object.assign(this, newPlace(), newScan("", null, null));
    this.wrap = true; this.wide = false; this.drag = null; this.height = null; this.width = null;
    this.busy = null; // the write this panel started: { what, worker }
    this.confirm = null; // a question waiting for the person: push, or a worker at work in this folder
    this.branchSearch = InputState.new({ value: "", placeholder: "Search branches" });
    this.branchSearch.on("change", (_e, cx) => { this.notify(cx); });
    this.stashMessage = InputState.new({ value: "", placeholder: "Message (optional)" });
    this.stashMessage.on("change", (_e, cx) => { this.notify(cx); });
    this.detailToken = null; this.fileToken = null;
    this.watch = null; this.watchFor = null;
    if (checking()) return;
    cx.spawn((cx) => this.watchLoop(cx));
    cx.timer.every(1000, () => this.tick(cx));
  }

  close() { this.closed = true; this.stopWatch(); }

  /** Redraws the panel, never after it was closed (a late answer then rests in the worker's place only). */
  notify(cx) { if (!this.closed) cx?.notify?.(); }

  /** Graph rows show the author on a second line only when the panel is wide; at 368 px they are one line. */
  wideRows() { return (this.width ?? 0) >= WIDE_AT; }
  graphRowH() { return this.wideRows() ? ROW_WIDE : ROW_NARROW; }
  laneAreaWidth() { return Math.min(Math.max(this.laneWidth || 1, 1), LANE_MAX) * LANE_W + 10; }

  /** The panel is on show and the window is active: only then is anything read. */
  shown() {
    if (checking()) return false;
    const w = window();
    if (w && (w.visible === false || w.active === false)) return false;
    const root = layout();
    const panel = findNode(root, "panel"), body = findNode(root, "panel-body");
    return panel !== null && panel.hidden !== true && body?.active === "git";
  }

  /** What the panel is showing: the focused pane's worker, its live folder (Herdr's cwd of the pane) and name. */
  currentContext() {
    const space = spaces().find((s) => s.active) ?? null;
    const f = focused();
    const tabs = space?.tabs ?? [];
    const own = panes().filter((p) => !space || tabs.some((t) => t.id === p.tab));
    const pane = (f?.pane ? panes().find((p) => p.pane === f.pane) : null) ?? panes().find((p) => p.focused) ?? own.find((p) => p.focused) ?? own[0] ?? null;
    const tab = pane ? tabs.find((t) => t.id === pane.tab) ?? null : tabs.find((t) => t.active) ?? tabs[0] ?? null;
    const machine = f?.pane === null && f?.terminal?.includes("/") ? f.terminal.split("/")[0] : space?.machine ?? null;
    const folder = pane ? pane.cwd || null : space?.folder || null;
    const key = pane ? `pane:${pane.pane ?? pane.terminal ?? pane.tab}` : space ? `space:${space.id}` : "none";
    return { key, pane, tab, space, folder, machine, name: this.workerNameFor(pane, tab) };
  }

  /** The worker's name, as the top bar names it: C.A.T, the worker's own name, or the tab's name. */
  workerNameFor(pane, tab) {
    if (!pane) return (tab?.named ? tab.name : tab?.name) || "This worker";
    try {
      const rows = crewRows();
      const agent = agents().find((a) => a.pane === pane.pane);
      if (agent && agent.address === coordinator()?.address) return LEAD_TITLE;
      const row = agent ? rows.find((r) => r.address === agent.address) : rows.find((r) => r.kind === "tab" && r.id === pane.tab);
      return row?.name || (tab?.named ? tab.name : paneName(pane)) || "This worker";
    } catch { return (tab?.named ? tab.name : paneName(pane)) || "This worker"; }
  }

  workerLabel() { return folderLabel(this.context?.name); }

  /** Names the repository and its folder in every question and result. */
  repoTag(folder = this.repo?.folder) {
    const r = this.repo && this.repo.folder === folder ? this.repo : null;
    const base = String(folder ?? "").replaceAll("\\", "/").replace(/\/+$/, "").split("/").pop() ?? "";
    const name = r?.repoName || base || "repository";
    const short = folder ? (shortFolder(folder, home()) || folder) : "";
    return short ? `${name} (${short})` : name;
  }

  /** The repository's identity a question belongs to: compared again when the person presses yes. */
  repoIdentity() {
    return JSON.stringify([this.repo?.folder ?? null, this.repo?.repoName ?? null, this.repo?.branch ?? null, this.machine ?? null]);
  }

  /** Sets a waiting question, carrying the repository's identity and naming the repository and folder. */
  confirmFor({ kind, what, yesLabel, question, run }) {
    this.confirm = {
      kind, what, yesLabel, run,
      question: `${this.repoTag()}: ${question}`,
      repoId: this.repoIdentity(),
    };
    return this.confirm;
  }

  /** A plain error result for this repository, naming it, kept in this worker's place. */
  setWriteError(sentence, kind = "git", detail = "") {
    this.writeError = { sentence: `${this.repoTag()}: ${sentence}`, detail, kind };
    this.writeDone = null; this.writeShowDetails = false;
    this.savePlace();
  }

  /** A write is running (this panel's or another's), or this repository is locked after a timeout: the write
   *  buttons rest and cannot be pressed. */
  locked() {
    if (this.busy || writeRunning()) return true;
    return Boolean(this.repo && timedOutWrite(this.repo.folder, this.machine));
  }

  agentPhrase(w) {
    const join = (xs) => (xs.length === 1 ? xs[0] : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);
    const bits = [];
    if (w?.inside?.length) bits.push(`${join(w.inside)} ${w.inside.length === 1 ? "is" : "are"} working in this repository or one of its worktrees.`);
    if (w?.unknown?.length) bits.push(`${join(w.unknown)} ${w.unknown.length === 1 ? "has" : "have"} no folder known yet and may be working in this repository.`);
    return bits.join(" ");
  }

  hasAgents(w) { return Boolean(w && ((w.inside?.length ?? 0) > 0 || (w.unknown?.length ?? 0) > 0)); }

  agentConfirm(w, what, verb, yesLabel, run) {
    return this.confirmFor({
      kind: "agent", what, yesLabel,
      question: `${this.agentPhrase(w)} ${verb} anyway?`,
      run,
    });
  }

  /** Workers (agents) on this machine whose live folder lies in this repository or any of its worktrees, plus
   *  those whose folder is not known yet (said rather than staying silent). Agents on another machine are skipped
   *  even when their path reads the same. */
  async workingAgents(folder, timer = null) {
    let roots = [folder];
    try {
      const wt = await worktrees(folder, { on: this.machine, timer });
      if (wt.ok && wt.worktrees.length) roots = wt.worktrees.map((w) => w.path);
    } catch { /* keep the shown folder */ }
    const common = this.repo?.commonDir ?? await commonDirOf(folder, { on: this.machine, timer });
    const inside = [], unknown = [];
    for (const a of agents()) {
      const space = spaces().find((sp) => sp.id === a.space) ?? this.context?.space ?? null;
      const machine = space?.machine ?? null;
      if (machine !== (this.machine ?? null)) continue; // another machine: its paths can read the same
      const pane = panes().find((p) => p.pane === a.pane) || panes().find((p) => p.terminal && a.address && p.terminal === a.address);
      const cwd = pane?.cwd || null;
      const tab = pane ? (this.context?.space?.tabs?.find((t) => t.id === pane.tab) ?? null) : null;
      let name = "";
      try { if (pane) name = this.workerNameFor(pane, tab); } catch { name = ""; }
      if (!name) name = tab?.name || a.tab_name || "A worker";
      if (!pane || !cwd) { unknown.push(name); continue; }
      // Inside one of the worktree folders, or (when a path is a link to another spelling) the same common git folder.
      let here = roots.some((root) => pathInside(cwd, root));
      if (!here && common) here = (await commonDirOf(cwd, { on: this.machine, timer })) === common;
      if (here) inside.push(name);
    }
    return { inside: [...new Set(inside.filter(Boolean))], unknown: [...new Set(unknown.filter(Boolean))] };
  }

  /** Keeps a write's answer in the place it belongs to (and redraws), or in that worker's resting place. Every
   *  result names the repository and folder. A timeout is shown by the repository's timeout card instead. */
  finishWrite(result, { worker, epoch, folder, cx, tag = null }) {
    this.busy = null;
    if (this.closed) return;
    if (result.kind === "timeout") {
      if (this.workerKey === worker && this.epoch === epoch && this.repo?.folder === folder) {
        this.writeError = null; this.writeDone = null; this.writeShowDetails = false;
        this.savePlace(); this.notify(cx);
      }
      return;
    }
    const label = tag ?? this.repoTag(folder);
    const sentence = `${label}: ${result.sentence || (result.ok ? "Done." : "Git could not do that.")}`;
    const patch = result.ok
      ? { writeDone: { sentence }, writeError: null, writeShowDetails: false }
      : { writeError: { sentence, detail: result.detail ?? "", kind: result.kind ?? "git" }, writeDone: null, writeShowDetails: false };
    if (this.workerKey === worker && this.epoch === epoch && this.repo?.folder === folder) {
      Object.assign(this, patch);
      this.savePlace();
      this.notify(cx);
      if (result.ok) anyway(cx, (c) => this.scan(c, { force: true }));
    } else {
      const place = this.places.get(worker);
      if (place && place.placeFolder === folder) Object.assign(place, patch);
    }
  }

  /** Checks a repository locked after a timeout; unlocks when the repository reads and no lock is left. */
  async recheckTimeout(cx) {
    if (!this.repo || this.closed) return;
    if (this.busy || writeRunning()) return;
    const folder = this.repo.folder, on = this.machine, worker = this.workerKey, epoch = this.epoch;
    let r;
    try { r = await checkTimedOut(folder, { on, timer: cx.timer }); } catch { r = { ok: false, blocked: true }; }
    if (this.closed) return;
    if (this.workerKey !== worker || this.epoch !== epoch || this.repo?.folder !== folder) return;
    if (!r.blocked) {
      const remote = r.remoteText ? ` ${r.remoteText}` : "";
      this.writeError = null;
      this.writeDone = { sentence: `${this.repoTag()}: Git looks clear — no lock is left and the repository reads normally.${remote} A hook, filter or SSH from the timed-out write may still be running — check git status (and the remote after a push). Writes are unlocked.` };
      this.savePlace();
    }
    this.notify(cx);
  }

  /** Unlocks a timed-out push at the person's request, after they have read that the remote is not known yet. */
  async unlockAnyway(cx) {
    if (!this.repo || this.closed) return;
    const folder = this.repo.folder, on = this.machine, worker = this.workerKey, epoch = this.epoch;
    let r;
    try { r = await unlockTimedOut(folder, { on, timer: cx.timer }); } catch { r = { ok: false, unlocked: false }; }
    if (this.closed || this.workerKey !== worker || this.epoch !== epoch) return;
    if (r.unlocked) {
      const remote = r.report?.remoteText ? ` ${r.report.remoteText}` : "";
      const why = [];
      if (r.push && !r.report?.remoteArrived) why.push("before the remote showed the branch");
      if (r.report?.locksOk === false) why.push("before the lock files could be checked");
      this.writeError = null;
      this.writeDone = { sentence: `${this.repoTag()}: Unlocked anyway ${why.length ? why.join(" and ") : "at your request"}.${remote} A hook, filter or SSH from the timed-out write may still be running — check git status (and the remote after a push). Writes are unlocked.` };
      this.savePlace();
    }
    this.notify(cx);
  }

  async doFetch(cx) {
    if (this.locked() || !this.repo) return;
    const folder = this.repo.folder, on = this.machine, worker = this.workerKey, epoch = this.epoch, tag = this.repoTag();
    this.busy = { what: "fetch", worker, since: Date.now(), folder };
    this.writeError = null; this.writeDone = null; this.confirm = null;
    this.notify(cx);
    let r;
    try { r = await fetchRemote(folder, { on, timer: cx.timer }); } catch (e) { r = { ok: false, sentence: "Git could not do that.", detail: String(e?.message ?? e) }; }
    this.finishWrite(r, { worker, epoch, folder, cx, tag });
  }

  async askPull(cx) {
    if (this.locked() || !this.repo) return;
    const folder = this.repo.folder, on = this.machine, worker = this.workerKey, epoch = this.epoch;
    const expected = { branch: this.repo.branch, head: this.repo.head };
    this.confirm = null; this.writeDone = null;
    if (!this.repo.branch) { this.setWriteError("You are not on a branch. Switch to a branch before pulling."); this.notify(cx); return; }
    if (this.repo.upstreamGone) { this.setWriteError(`The upstream branch ${this.repo.upstream} is gone; push to create it again, or set another upstream in the terminal.`, "upstream-gone"); this.notify(cx); return; }
    if (!this.repo.upstream) { this.setWriteError("This branch has no upstream branch yet. Push it first, then pull.", "no-upstream"); this.notify(cx); return; }
    this.writeError = null; this.notify(cx);
    const workers = await this.workingAgents(folder, cx.timer);
    if (this.closed || this.workerKey !== worker || this.epoch !== epoch || this.locked() || this.confirm) return;
    if (this.hasAgents(workers)) {
      this.agentConfirm(workers, "pull", "Pull --ff-only", "Pull anyway", (c) => this.doPull(folder, on, expected, worker, epoch, c));
      this.notify(cx);
      return;
    }
    await this.doPull(folder, on, expected, worker, epoch, cx);
  }

  async doPull(folder, on, expected, worker, epoch, cx) {
    if (this.closed || this.locked()) return;
    const tag = this.repoTag();
    this.busy = { what: "pull", worker, since: Date.now(), folder };
    this.writeError = null; this.writeDone = null; this.confirm = null;
    this.notify(cx);
    let r;
    try { r = await pullFastForward(folder, { on, expected, timer: cx.timer }); } catch (e) { r = { ok: false, sentence: "Git could not do that.", detail: String(e?.message ?? e) }; }
    this.finishWrite(r, { worker, epoch, folder, cx, tag });
  }

  async askPush(cx) {
    if (this.locked() || !this.repo) return;
    const folder = this.repo.folder, on = this.machine, worker = this.workerKey, epoch = this.epoch;
    this.confirm = null; this.writeError = null; this.writeDone = null;
    this.notify(cx);
    let plan;
    try { plan = await planPush(folder, { on, timer: cx.timer }); } catch (e) { plan = { ok: false, sentence: "Git could not do that.", detail: String(e?.message ?? e) }; }
    if (this.closed || this.workerKey !== worker || this.epoch !== epoch || this.locked() || this.confirm) return;
    if (!plan.ok) {
      if (this.repo?.folder === folder) { this.writeError = { sentence: `${this.repoTag()}: ${plan.sentence}`, detail: plan.detail ?? "", kind: plan.kind ?? "git" }; this.writeDone = null; this.savePlace(); this.notify(cx); }
      return;
    }
    this.confirmFor({
      kind: "push", what: "push", yesLabel: `Push ${plan.branch}`,
      question: pushQuestion(plan),
      run: (c) => this.doPush(plan, on, worker, epoch, c),
    });
    this.notify(cx);
  }

  async doPush(plan, on, worker, epoch, cx) {
    if (this.closed || this.locked()) return;
    const tag = this.repoTag();
    this.busy = { what: "push", worker, since: Date.now(), folder: plan.folder };
    this.writeError = null; this.writeDone = null; this.confirm = null;
    this.notify(cx);
    let r;
    try { r = await pushBranch(plan, { on, timer: cx.timer }); } catch (e) { r = { ok: false, sentence: "Git could not do that.", detail: String(e?.message ?? e) }; }
    this.finishWrite(r, { worker, epoch, folder: plan.folder, cx, tag });
  }

  loadPlace(place) {
    const d = newPlace();
    for (const k of PLACE_FIELDS) this[k] = place && place[k] !== undefined ? place[k] : d[k];
  }

  savePlace() {
    if (!this.workerKey) return;
    const p = this.places.get(this.workerKey) ?? newPlace();
    for (const k of PLACE_FIELDS) p[k] = this[k];
    p.placeFolder = this.repo?.folder ?? this.context?.folder ?? null;
    this.places.set(this.workerKey, p);
  }

  applyScan(scan) {
    for (const k of SCAN_FIELDS) this[k] = scan[k];
    this.machine = scan.machine;
    // A waiting question belongs to one repository and branch: another repository or branch clears it.
    if (this.confirm && this.confirm.repoId !== this.repoIdentity()) this.confirm = null;
  }

  scanFor(folder, machine) {
    const key = `${machine ?? ""}|${folder ?? ""}`;
    let scan = this.scans.get(key);
    if (!scan) { scan = newScan(key, folder, machine); this.scans.set(key, scan); }
    return scan;
  }

  /** Switches to the focused worker (or follows its folder when the agent moved): its own place and the shared
   *  scan of its folder. Runs before drawing, so the old repository never shows under the new name. */
  ensureWorker() {
    const ctx = this.currentContext();
    const sig = JSON.stringify([ctx.key, ctx.folder, ctx.machine, ctx.name]);
    if (this.workerKey === ctx.key && this.ctxSig === sig) return false;
    const changedWorker = this.workerKey !== ctx.key;
    const moved = !changedWorker && this.context && (this.context.folder !== ctx.folder || this.context.machine !== ctx.machine);
    if (changedWorker) this.savePlace();
    if (changedWorker || moved) { this.confirm = null; if (changedWorker && typeof this.branchSearch?.set_value === "function") this.branchSearch.set_value(""); if (changedWorker && typeof this.stashMessage?.set_value === "function") this.stashMessage.set_value(""); }
    this.epoch++;
    if (changedWorker) {
      this.workerKey = ctx.key;
      if (!this.workerSlots.has(ctx.key)) this.workerSlots.set(ctx.key, this.nextSlot++);
      this.workerSlot = this.workerSlots.get(ctx.key);
      if (!this.places.has(ctx.key)) this.places.set(ctx.key, newPlace());
      this.loadPlace(this.places.get(ctx.key));
    } else if (moved) {
      // The agent works in another folder now: this worker's place there starts anew.
      this.loadPlace(newPlace());
      this.places.set(ctx.key, newPlace());
    }
    this.context = ctx; this.ctxSig = sig;
    this.drag = null;
    const folder = this.chosenFolder ?? ctx.folder;
    if (!folder) {
      const scan = newScan("none", null, ctx.machine);
      scan.problem = { kind: "unknown", sentence: `${folderLabel(ctx.name)} is not known yet.`, detail: "", folder: "" };
      this.scanRef = scan; this.scanKey = null; this.applyScan(scan);
      this.stopWatch();
      return true;
    }
    const scan = this.scanFor(folder, ctx.machine);
    this.scanRef = scan; this.scanKey = scan.key;
    this.applyScan(scan);
    const wanted = !ctx.machine && scan.repo?.folder && scan.repo.folder !== home() ? scan.repo.folder : null;
    if (this.watchFor && this.watchFor !== wanted) this.stopWatch();
    if (wanted && !this.watchFor) { /* the watcher loop picks it up */ }
    return true;
  }

  /** The folders the space could show: the focused worker's first, then the other panes of the space. */
  candidates(ctx = this.context) {
    if (!ctx || !ctx.folder) return [];
    const out = [{ folder: ctx.folder, machine: ctx.machine, focused: true }];
    for (const p of panes()) {
      if (!p.cwd) continue;
      if (ctx.space?.tabs && !ctx.space.tabs.some((t) => t.id === p.tab)) continue;
      if (!out.some((c) => c.folder === p.cwd && c.machine === ctx.machine)) out.push({ folder: p.cwd, machine: ctx.machine, focused: false });
    }
    return out;
  }

  maybeScan(cx) {
    if (!this.shown() || !this.scanKey || this.closed) return;
    const scan = this.scanRef;
    const every = scan.problem ? POLL_MS * 4 : POLL_MS;
    if (!this.activeScans.has(this.scanKey) && (!scan.scannedAt || Date.now() - scan.scannedAt >= every)) anyway(cx, (c) => this.scan(c));
  }

  tick(cx) {
    if (this.closed) return;
    if (!this.shown()) { this.stopWatch(); return; }
    this.ensureWorker();
    this.maybeScan(cx);
    if (this.busy) this.notify(cx); // the Still running time counts up each second
  }

  stopWatch() {
    try { this.watch?.cancel?.(); } catch { /* already gone */ }
    this.watch = null; this.watchFor = null;
  }

  /** Follows the shown repository's folder with watchFolder; another machine or the home folder only polls. */
  async watchLoop(cx) {
    while (!this.closed) {
      if (!this.shown() || !this.repo || this.machine || this.repo.folder === home()) {
        this.stopWatch();
        await wait(cx, 400);
        continue;
      }
      const folder = this.repo.folder;
      if (this.watchFor !== folder) {
        this.stopWatch();
        this.watchFor = folder;
        this.watch = watchFolder(folder);
      }
      let paths = [];
      try { paths = await this.watch; } catch { paths = []; }
      if (this.closed) return;
      if (this.watchFor !== folder) continue;
      this.watch = null; this.watchFor = null;
      if (paths?.length && this.shown()) await this.scan(cx);
      else await wait(cx, 300);
    }
  }

  resetSelection() {
    this.selected = null; this.detailToken = null; this.filesLoading = false; this.filesError = null;
    this.entries = []; this.stagedCount = 0; this.stagedFiles = []; this.unstagedFiles = [];
    this.file = null; this.fileIndex = -1; this.fileCursor = null; this.fileToken = null; this.fileState = null;
    this.cursor = null; this.copied = null; this.drag = null;
  }

  /** Reads the repository shown (and the space's other repositories for the chooser). One scan per folder. */
  async scan(cx, { force = false } = {}) {
    if (this.closed) return;
    this.ensureWorker();
    const key = this.scanKey;
    if (!key) return;
    if (this.activeScans.has(key)) { this.againKeys.add(key); return; }
    const scan = this.scans.get(key);
    const epoch = this.epoch, ctx = this.context;
    const current = () => epoch === this.epoch && key === this.scanKey && !this.closed;
    this.activeScans.add(key);
    if (current()) {
      this.scanning = true;
      if (!scan.repo && !scan.problem) scan.loading = true;
      this.applyScan(scan);
    }
    try {
      const p = await probe(scan.folder, { on: scan.machine, timer: cx.timer });
      if (!current()) return; // a late answer of an old worker is thrown away
      if (!p.ok) {
        // A timed-out repository that is gone (folder removed or no longer a repository) is no longer locked here.
        if (timedOutWrite(scan.folder, scan.machine)) {
          try { await checkTimedOut(scan.folder, { on: scan.machine, timer: cx.timer }); } catch { /* the entry stays until it can be read */ }
          if (!current()) return;
        }
        Object.assign(scan, {
          repo: null, loading: false, commits: [], graph: [], laneWidth: 0, hasMore: false, moreError: "", commitCount: 0,
          counts: { branches: 0, stashes: 0 }, ...uncommittedOf(p), scannedAt: Date.now(),
          problem: { sentence: p.sentence, detail: p.detail ?? "", kind: p.kind ?? "git", folder: scan.folder },
        });
        this.applyScan(scan);
        return;
      }
      // Other repositories of the space, for the chooser.
      const cands = this.candidates(ctx);
      const ck = JSON.stringify(cands);
      if (cands.length > 1 && (force || ck !== this.candsKey || !this.repos.length)) {
        const unique = [];
        for (const c of cands) if (!unique.some((u) => u.folder === c.folder && u.machine === c.machine)) unique.push(c);
        const probed = await Promise.all(unique.slice(0, 6).map(async (c) => ({
          ...c, probe: c.folder === scan.folder && c.machine === scan.machine ? p : await probe(c.folder, { on: c.machine, timer: cx.timer }),
        })));
        if (!current()) return;
        this.repos = probed.filter((x) => x.probe.ok).map((x) => ({ folder: x.probe.folder, machine: x.machine, probe: x.probe }));
        this.candsKey = ck;
        this.savePlace();
      } else if (cands.length <= 1 && (this.repos.length !== 1 || this.repos[0]?.folder !== p.folder)) {
        this.repos = [{ folder: p.folder, machine: scan.machine, probe: p }];
        this.candsKey = ck;
        this.savePlace();
      }
      const [page, total, tabs] = await Promise.all([
        p.empty ? Promise.resolve({ ok: true, commits: [], more: false }) : log(p.folder, { skip: 0, count: PAGE, on: scan.machine, timer: cx.timer }),
        commitCount(p.folder, { on: scan.machine, timer: cx.timer }),
        counts(p.folder, { on: scan.machine, timer: cx.timer }),
      ]);
      if (!current()) return; // a late answer of an old worker is thrown away
      if (!page.ok) {
        Object.assign(scan, {
          repo: p, loading: false, commits: [], graph: [], laneWidth: 0, hasMore: false, moreError: "", commitCount: 0,
          counts: { branches: 0, stashes: 0 }, ...uncommittedOf(p), scannedAt: Date.now(),
          problem: { sentence: page.sentence, detail: page.detail ?? "", kind: page.kind, folder: p.folder },
        });
        this.applyScan(scan);
        return;
      }
      const g = lanes(page.commits);
      Object.assign(scan, {
        repo: p, problem: null, loading: false, commits: page.commits, graph: g.rows, laneWidth: g.width,
        hasMore: page.more, moreError: "", commitCount: total, counts: tabs,
        ...uncommittedOf(p), scannedAt: Date.now(),
      });
      this.applyScan(scan);
    } catch (e) {
      if (current()) {
        Object.assign(scan, { repo: null, loading: false, problem: { sentence: "The repository could not be read. Try again in a moment.", detail: String(e?.message ?? e), kind: "git", folder: scan.folder }, scannedAt: Date.now() });
        this.applyScan(scan);
      }
    } finally {
      this.activeScans.delete(key);
      if (key === this.scanKey && epoch === this.epoch) {
        this.scanning = this.activeScans.has(key);
        this.applyScan(scan);
      }
      if (!this.closed) this.notify(cx);
      if (this.againKeys.delete(key) && key === this.scanKey && !this.closed) anyway(cx, (c) => this.scan(c));
    }
  }

  /** The chooser picked another repository or worktree of the space (kept in this worker's place). */
  async pickRepo(folder, cx) {
    this.ensureWorker();
    // A chooser row is the resolved repository root: the same repository under another spelling is not a change.
    if (this.chosenFolder === folder || (this.repo?.folder ?? null) === folder) return;
    // The shown repository changes: any question and result for the old one go.
    this.confirm = null; this.writeError = null; this.writeDone = null; this.writeShowDetails = false;
    this.chosenFolder = folder;
    this.savePlace();
    this.resetSelection();
    const scan = this.scanFor(folder, this.context?.machine ?? null);
    this.scanRef = scan; this.scanKey = scan.key;
    this.applyScan(scan);
    const wanted = !this.machine && scan.repo?.folder && scan.repo.folder !== home() ? scan.repo.folder : null;
    if (this.watchFor && this.watchFor !== wanted) this.stopWatch();
    this.notify(cx);
    await this.scan(cx, { force: true });
  }

  async loadMore(cx) {
    this.ensureWorker();
    const scan = this.scanRef, key = this.scanKey;
    if (!scan || this.moreLoading || !this.hasMore || !this.repo) return;
    const epoch = this.epoch, repo = this.repo, on = this.machine, skip = this.commits.length;
    scan.moreLoading = true; this.moreLoading = true; this.moreError = ""; scan.moreError = "";
    this.notify(cx);
    const page = await log(repo.folder, { skip, count: PAGE, on, timer: cx.timer });
    scan.moreLoading = false;
    if (page.ok) {
      const commits = [...scan.commits, ...page.commits];
      const g = lanes(commits);
      Object.assign(scan, { commits, hasMore: page.more, graph: g.rows, laneWidth: g.width });
    } else scan.moreError = page.sentence;
    if (epoch === this.epoch && key === this.scanKey) this.applyScan(scan);
    this.notify(cx);
  }

  async openUncommitted(cx) {
    this.confirm = null;
    if (!this.repo || this.repo.bare || this.uncommittedCount === 0) return;
    const epoch = this.epoch, worker = this.workerKey, token = {};
    this.detailToken = token;
    this.selected = { kind: "uncommitted" }; this.cursor = 0;
    this.file = null; this.fileState = null; this.fileIndex = -1; this.fileCursor = null;
    this.entries = []; this.stagedFiles = []; this.unstagedFiles = []; this.stagedCount = 0;
    this.filesLoading = true; this.filesError = null; this.copied = null;
    this.notify(cx);
    const res = await uncommittedFiles(this.repo.folder, null, { on: this.machine, timer: cx.timer });
    const entries = res.ok ? [
      ...res.staged.map((f) => ({ file: f, staged: true, untracked: false, key: `s:${f.path}` })),
      ...res.unstaged.map((f) => ({ file: f, staged: false, untracked: Boolean(f.untracked), key: `u:${f.path}` })),
    ] : null;
    const rest = (target) => {
      target.filesLoading = false;
      if (res.ok) {
        target.stagedFiles = res.staged; target.unstagedFiles = res.unstaged; target.untrackedTotal = res.untrackedTotal;
        target.untrackedCapped = Boolean(res.untrackedCapped); target.untrackedTimeout = Boolean(res.untrackedTimeout);
        target.stagedCount = res.staged.length; target.entries = entries;
      } else target.filesError = { sentence: res.sentence, detail: res.detail ?? "" };
    };
    if (epoch !== this.epoch || this.detailToken !== token) {
      const place = this.places.get(worker);
      if (place && place.detailToken === token && place.selected?.kind === "uncommitted" && !place.file) rest(place);
      return;
    }
    this.filesLoading = false;
    if (!res.ok) { this.filesError = { sentence: res.sentence, detail: res.detail ?? "" }; this.notify(cx); return; }
    this.stagedFiles = res.staged; this.unstagedFiles = res.unstaged; this.untrackedTotal = res.untrackedTotal;
    this.untrackedCapped = Boolean(res.untrackedCapped);
    this.untrackedTimeout = Boolean(res.untrackedTimeout);
    this.stagedCount = res.staged.length;
    this.entries = entries;
    this.notify(cx);
  }

  async openCommit(row, cx) {
    this.confirm = null;
    const c = row?.commit;
    if (!c || !this.repo) return;
    const epoch = this.epoch, worker = this.workerKey, token = {};
    this.detailToken = token;
    this.selected = { kind: "commit", hash: c.hash, commit: c, parents: c.parents };
    const at = this.graph.findIndex((r) => r.commit.hash === c.hash);
    if (at >= 0) this.cursor = at + 1;
    this.file = null; this.fileState = null; this.fileIndex = -1; this.fileCursor = null;
    this.entries = []; this.filesLoading = true; this.filesError = null; this.copied = null;
    this.notify(cx);
    const res = await commitFiles(this.repo.folder, c.hash, { parents: c.parents, on: this.machine, timer: cx.timer });
    const base = c.parents.length > 1 ? c.parents[0] : null;
    const entries = res.ok ? res.files.map((f) => ({ file: f, staged: false, untracked: false, key: f.path, commit: c.hash, base })) : null;
    if (epoch !== this.epoch || this.detailToken !== token) {
      const place = this.places.get(worker);
      if (place && place.detailToken === token && place.selected?.kind === "commit" && place.selected.hash === c.hash && !place.file) {
        place.filesLoading = false;
        if (entries) place.entries = entries; else place.filesError = { sentence: res.sentence, detail: res.detail ?? "" };
      }
      return;
    }
    this.filesLoading = false;
    if (!res.ok) { this.filesError = { sentence: res.sentence, detail: res.detail ?? "" }; this.notify(cx); return; }
    this.entries = entries;
    this.notify(cx);
  }

  async openFileAt(i, cx) {
    const entry = this.entries[i], sel = this.selected, repo = this.repo;
    if (!entry || !sel || !repo) return;
    const epoch = this.epoch, worker = this.workerKey, token = {};
    this.fileIndex = i; this.fileCursor = i; this.file = entry.file; this.linesLimit = LINES;
    this.fileState = { loading: true };
    this.fileToken = token;
    this.notify(cx);
    const target = sel.kind === "commit"
      ? { commit: sel.hash, base: entry.base, path: entry.file.path, origPath: entry.file.origPath }
      : { staged: Boolean(entry.staged), untracked: Boolean(entry.untracked), path: entry.file.path, origPath: entry.file.origPath };
    const res = await fileDiff(repo.folder, target, { on: this.machine, timer: cx.timer });
    let state;
    if (!res.ok) state = { loading: false, error: { sentence: res.sentence, detail: res.detail ?? "" } };
    else {
      const cut = Boolean(res.cut);
      const parsed = res.diff;
      const rows = cut ? [] : diffRows(parsed).rows;
      const longest = cut ? 0 : parsed.hunks.reduce((m, h) => h.lines.reduce((n, l) => Math.max(n, (l.text ?? "").length), m), 0);
      state = {
        loading: false, diff: parsed, rows, longest, cut, filter: res.filter ?? null,
        note: cut ? null : diffNote(parsed, entry.file),
        headline: cut ? null : diffHeadline(parsed, entry.file),
      };
    }
    if (epoch !== this.epoch || this.fileToken !== token) {
      const place = this.places.get(worker);
      if (place && place.fileToken === token && place.file === entry.file && place.fileIndex === i) place.fileState = state;
      return;
    }
    this.fileState = state;
    this.notify(cx);
  }

  backToFiles(cx) {
    this.fileCursor = this.fileIndex >= 0 ? this.fileIndex : null;
    this.file = null; this.fileState = null; this.fileToken = null;
    this.notify(cx);
  }

  toggleWide(cx) {
    this.wide = !this.wide;
    run("layout.resize", { id: "panel", px: this.wide ? 760 : 368 });
    this.notify(cx);
  }

  detailMax() {
    const h = this.height ?? 700;
    return clamp(h - 210, DETAIL_MIN + 20, DETAIL_MAX);
  }

  dragStart(e, cx) {
    cx.stop_propagation();
    this.focus.focus();
    this.drag = { y: scriptPx(e.position?.y ?? 0), h: this.detailHeight };
  }

  dragMove(e, cx) {
    if (!this.drag) return;
    const y = scriptPx(e.position?.y ?? this.drag.y);
    this.detailHeight = clamp(this.drag.h + (this.drag.y - y), DETAIL_MIN, this.detailMax());
    this.notify(cx);
  }

  dragEnd() { this.drag = null; }

  keyDown(e, cx) {
    const k = String(e.key ?? "").toLowerCase();
    const enter = k === "enter" || k === "space" || k === " ";
    if (this.tab === "stashes" && this.repo) {
      if (this.stashFile) {
        if (LEFT.includes(k) && this.stashFileIndex > 0) { anyway(cx, (c) => this.openStashFile(this.stashFileIndex - 1, c)); cx.stop_propagation(); }
        else if (RIGHT.includes(k) && this.stashFileIndex >= 0 && this.stashFileIndex < (this.stashFiles?.length ?? 0) - 1) { anyway(cx, (c) => this.openStashFile(this.stashFileIndex + 1, c)); cx.stop_propagation(); }
        else if (k === "escape") { this.backToStashDetail(cx); cx.stop_propagation(); }
        return;
      }
      if (this.stashSelected && k === "escape") { this.backToStashes(cx); cx.stop_propagation(); return; }
    }
    if (k === "escape") {
      if (this.file) { this.backToFiles(cx); cx.stop_propagation(); return; }
      if (this.selected) { this.selected = null; this.detailToken = null; this.entries = []; this.fileCursor = null; this.notify(cx); cx.stop_propagation(); return; }
      return;
    }
    if (this.file) {
      if (LEFT.includes(k) && this.fileIndex > 0) { anyway(cx, (c) => this.openFileAt(this.fileIndex - 1, c)); cx.stop_propagation(); }
      else if (RIGHT.includes(k) && this.fileIndex >= 0 && this.fileIndex < this.entries.length - 1) { anyway(cx, (c) => this.openFileAt(this.fileIndex + 1, c)); cx.stop_propagation(); }
      return;
    }
    if (this.selected) {
      const total = this.entries.length;
      if (total && UP.includes(k)) {
        this.fileCursor = this.fileCursor == null ? total - 1 : clamp(this.fileCursor - 1, 0, total - 1);
        this.notify(cx); cx.stop_propagation();
      } else if (total && DOWN.includes(k)) {
        this.fileCursor = this.fileCursor == null ? 0 : clamp(this.fileCursor + 1, 0, total - 1);
        this.notify(cx); cx.stop_propagation();
      } else if (total && enter) {
        const at = this.fileCursor ?? 0;
        this.fileCursor = at;
        anyway(cx, (c) => this.openFileAt(at, c)); cx.stop_propagation();
      }
      return;
    }
    const max = this.graph.length;
    const first = this.uncommittedCount > 0 ? 0 : Math.min(1, max);
    if (UP.includes(k) || DOWN.includes(k)) {
      let next;
      if (this.cursor == null) next = first;
      else {
        next = clamp(this.cursor + (DOWN.includes(k) ? 1 : -1), 0, max);
        if (next === 0 && this.uncommittedCount === 0 && max > 0) next = 1;
      }
      this.cursor = next; this.notify(cx); cx.stop_propagation();
    } else if (enter) {
      const cur = this.cursor ?? first;
      if (cur === 0) { anyway(cx, (c) => this.openUncommitted(c)); cx.stop_propagation(); }
      else if (this.graph[cur - 1]) { anyway(cx, (c) => this.openCommit(this.graph[cur - 1], c)); cx.stop_propagation(); }
    }
  }

  // ---------------------------------------------------------------- pieces of the view

  chip(id, text, { bg = C.card, fg = C.ink, tooltip: tip = null } = {}) {
    return h_flex().id(id).h(20).px(7).flex_none().items_center().rounded_full().bg(bg).text_color(fg)
      .text_size(10.5).font_semibold().when(Boolean(tip), (el) => el.tooltip(tip)).child(text);
  }

  roundButton(id, label, glyph, onClick, { disabled = false, on = false, size = 28, iconSize = 14 } = {}) {
    const usable = typeof onClick === "function" && !disabled;
    return h_flex().id(id).size(size).flex_none().items_center().justify_center().rounded_full().bg(on ? C.charcoal : C.soft)
      .accessibility_label(label).tooltip(label)
      .when(usable, (el) => el.cursor_pointer().hover((s) => s.bg(on ? C.charcoal : C.line)).on_mouse_down("left", stop).on_click(onClick))
      .when(!usable, (el) => el.opacity(0.45))
      .child(icon(glyph, iconSize, on ? C.card : C.ink));
  }

  /** A small text button: a tooltip and screen-reader words, no press while disabled. */
  actionButton(id, label, tip, onClick, { disabled = false } = {}) {
    const usable = typeof onClick === "function" && !disabled;
    return h_flex().id(id).h(26).px(10).flex_none().items_center().rounded_full().bg(C.soft).text_size(12).font_medium().text_color(usable ? C.ink : C.label)
      .accessibility_label(tip).tooltip(tip)
      .when(usable, (el) => el.cursor_pointer().hover((s) => s.bg(C.line)).on_mouse_down("left", stop).on_click(onClick))
      .when(!usable, (el) => el.opacity(0.55))
      .child(label);
  }

  /** A question waiting for the person: a push, or a worker at work in this folder. */
  confirmCard() {
    const c = this.confirm;
    const locked = this.locked();
    const yes = (_e, cx) => {
      const run = c.run, id = c.repoId;
      this.confirm = null;
      // The question belongs to one repository and branch: compare its identity again at yes.
      if (id !== this.repoIdentity()) {
        this.writeError = { sentence: `${this.repoTag()}: That question was for another repository or branch; nothing was done.`, detail: "", kind: "changed" };
        this.writeDone = null; this.writeShowDetails = false; this.savePlace(); this.notify(cx);
        return;
      }
      anyway(cx, (cc) => run(cc));
    };
    return v_flex().id("git-confirm").flex_none().gap(8).rounded(16).bg(C.surface).p(10)
      .child(div().id("git-confirm-question").text_size(12.5).text_color(C.ink).whitespace_normal().child(c.question))
      .child(h_flex().id("git-confirm-buttons").flex_none().gap(6).items_center()
        .child(this.actionButton("git-confirm-yes", c.yesLabel ?? "Continue", c.yesLabel ?? "Continue", locked ? undefined : yes, { disabled: locked }))
        .child(this.actionButton("git-confirm-no", "Cancel", "Cancel: nothing is done", locked ? undefined : (_e, cx) => { this.confirm = null; this.notify(cx); })));
  }

  /** After a time limit: what was found and what the person can do; writes stay locked until Check again. */
  timeoutCard(entry) {
    const r = entry.report;
    const unreadable = r.locksOk === false || Boolean(r.unchecked?.length);
    const canUnlock = (Boolean(entry.context?.push) && !r.remoteArrived) || unreadable;
    return v_flex().id("git-write-timeout").flex_none().gap(6).rounded(14).bg(C.card).border(1).border_color(C.line).p(10)
      .child(div().id("git-write-timeout-text").text_size(12.5).text_color(C.ink).whitespace_normal().child(`${this.repoTag()}: ${r.sentence}`))
      .child(h_flex().id("git-write-timeout-buttons").flex_none().gap(8).items_center().flex_wrap()
        .child(this.actionButton("git-write-recheck", "Check again", "Check whether git has finished, any lock is gone and (after a push) the remote has the branch", (_e, cx) => anyway(cx, (c) => this.recheckTimeout(c))))
        .when(canUnlock, (el) => el.child(this.actionButton("git-write-unlock", "Unlock anyway", "Unlock writes although the remote has not shown the branch or the lock files could not be checked", (_e, cx) => anyway(cx, (c) => this.unlockAnyway(c)))))
        .when(Boolean(r.detail), (el) => el.child(pill("git-write-timeout-details", this.writeShowDetails ? "Hide details" : "Details", { bg: C.soft, fg: C.ink, height: 26, onClick: (_e, cx) => { this.writeShowDetails = !this.writeShowDetails; this.notify(cx); } })))
        .when(this.writeShowDetails && Boolean(r.detail), (el) => el.child(div().id("git-write-timeout-detail").flex_1().min_w(0).text_size(11).text_color(C.label).whitespace_normal().child(r.detail))));
  }

  /** A write still running after about 10 s: says so with the time; no Stop button for folder-changing writes. */
  stillCard(busy, secs) {
    const verb = { fetch: "Fetch", pull: "Pull --ff-only", push: "Push", switch: "Switch", stashPush: "Stash changes", stashPop: "Pop the stash" }[busy.what] ?? "Git action";
    return h_flex().id("git-write-still").flex_none().gap(8).items_center().rounded(14).bg(C.surface).p(10)
      .child(icon("refresh", 14, C.label))
      .child(div().id("git-write-still-text").flex_1().min_w(0).text_size(12).text_color(C.ink).whitespace_normal()
        .child(`Still running: ${verb} — ${secs} s. You can keep reading the panel; writes wait until it finishes.`));
  }

  /** The status cards under the head: a timeout report, the Still running note after 10 s, and the last result. */
  writeCards() {
    const out = [];
    const to = this.repo ? timedOutWrite(this.repo.folder, this.machine) : null;
    if (to) out.push(this.timeoutCard(to));
    if (this.busy) {
      const secs = Math.max(0, Math.floor((Date.now() - (this.busy.since ?? Date.now())) / 1000));
      if (secs >= Math.round(STILL_AFTER / 1000)) out.push(this.stillCard(this.busy, secs));
    }
    const msg = this.writeMessageCard();
    if (msg) out.push(msg);
    return out;
  }

  /** The last write's plain sentence (with git's words under Details) or the done note. */
  writeMessageCard() {
    const e = this.writeError;
    if (e) {
      return v_flex().id("git-write-error").flex_none().gap(6).rounded(14).bg(C.card).border(1).border_color(C.line).p(10)
        .child(div().id("git-write-error-text").text_size(12.5).text_color(C.ink).whitespace_normal().child(e.sentence))
        .child(h_flex().flex_none().gap(8).items_center().items_start().flex_wrap()
          .when(e.kind === "dirty", (el) => el.child(this.actionButton("git-write-stash", "Stash changes", "Open Stashes to stash your changes", (_e, cx) => { this.writeError = null; this.writeDone = null; this.tab = "stashes"; this.savePlace(); this.notify(cx); })))
          .when(Boolean(e.detail), (el) => el.child(pill("git-write-details", this.writeShowDetails ? "Hide details" : "Details", { bg: C.soft, fg: C.ink, height: 26, onClick: (_e, cx) => { this.writeShowDetails = !this.writeShowDetails; this.notify(cx); } })))
          .when(this.writeShowDetails && Boolean(e.detail), (e2) => e2.child(div().id("git-write-detail").flex_1().min_w(0).text_size(11).text_color(C.label).whitespace_normal().child(e.detail))));
    }
    if (this.writeDone) {
      return h_flex().id("git-write-done").flex_none().gap(8).items_center().rounded(14).bg(C.surface).p(10)
        .child(icon("check", 14, C.ink))
        .child(div().id("git-write-done-text").flex_1().min_w(0).text_size(12.5).text_color(C.ink).whitespace_normal().child(this.writeDone.sentence));
    }
    return null;
  }

  branchBadge(r) {
    return r.branch
      ? h_flex().id("git-branch").h(20).px(7).flex_none().max_w(140).gap(4).items_center().rounded_full().bg(C.main).text_color(C.mainInk)
          .text_size(11).font_semibold().tooltip(r.branch).child(icon("branch", 11, C.mainInk)).child(div().min_w(0).truncate().child(r.branch))
      : h_flex().id("git-branch").h(20).px(7).flex_none().gap(4).items_center().rounded_full().bg(C.second).text_color(C.secondInk)
          .text_size(11).font_semibold().child(`Detached at ${r.headShort ?? "HEAD"}`);
  }

  /** Two lines at most: the name with the branch badge beside it; then the folder and when it was last fetched. */
  headCard() {
    const r = this.repo, now = Date.now();
    const ab = aheadBehind(r.ahead, r.behind);
    const fetch = r.fetchAt ? `Fetched ${ageWords(r.fetchAt, now)}` : r.remote ? "Not fetched yet" : "No remote";
    const states = [];
    if (r.state.merge) states.push("Merging");
    if (r.state.rebase) states.push("Rebasing");
    if (r.state.cherryPick) states.push("Cherry-pick");
    if (r.state.revert) states.push("Revert");
    if (r.state.bisect) states.push("Bisecting");
    if (r.state.am) states.push("Applying patches");
    const flags = [];
    if (r.bare) flags.push(["git-bare", "Bare"]);
    if (r.upstreamGone) flags.push(["git-upstream-gone", "Upstream gone"]);
    if (r.worktree) flags.push(["git-worktree", "Worktree"]);
    if (r.shallow) flags.push(["git-shallow", "Shallow clone"]);
    if (r.empty) flags.push(["git-empty-chip", "No commits yet"]);
    return v_flex().id("git-head").flex_none().gap(4).rounded(16).bg(C.surface).p(10)
      .child(h_flex().flex_none().w_full().gap(6).items_center()
        .child(div().id("git-repo-name").flex_1().max_w(220).min_w(0).truncate().text_size(15.5).font_semibold().text_color(C.ink).child(r.repoName || "Repository"))
        .child(this.branchBadge(r)))
      // States and flags wrap on their own line, so a long name or branch never cuts them off at 368 px.
      .when(states.length + flags.length > 0, (el) => el.child(h_flex().id("git-head-flags").flex_none().w_full().flex_wrap().gap(5).items_center()
        .children(states.map((s, i) => this.chip(`git-state-${i}`, s, { bg: C.main, fg: C.mainInk })))
        .children(flags.map(([id, text]) => this.chip(id, text)))))
      .child(h_flex().id("git-head-line2").flex_none().gap(5).items_center()
        .child(div().id("git-worker").flex_none().max_w(150).truncate().text_size(11.5).font_medium().text_color(C.label).tooltip(this.workerLabel()).child(this.workerLabel()))
        .child(div().id("git-repo-folder").flex_1().min_w(0).truncate().text_size(11.5).text_color(C.label)
          .tooltip(`${this.context?.folder ?? ""} — Herdr's cwd of this pane, live`).child(`· ${shortFolder(this.context?.folder ?? "", home()) || "folder not known"}`))
        .when(Boolean(ab), (el) => el.child(this.chip("git-ahead-behind", ab)))
        .child(h_flex().id("git-fetch-row").flex_none().gap(4).items_center()
          .child(icon("refresh", 11, C.label))
          .child(div().id("git-fetch-at").flex_none().text_size(11.5).text_color(C.label)
            .when(Boolean(r.fetchAt), (el) => el.tooltip(stamp(r.fetchAt, now))).child(fetch))))
      // Fetch, Pull --ff-only and Push, with the behind and ahead counts. Rest while a write runs; none in a bare
      // repository (there is no working tree to pull or switch).
      .when(!r.bare, (el) => el.child(h_flex().id("git-actions").flex_none().w_full().gap(6).items_center().flex_wrap()
        .child(this.actionButton("git-fetch", this.busyOn("fetch") ? "Fetching…" : "Fetch",
          r.remote ? `Fetch from ${r.remote}` : "No remote to fetch from",
          this.locked() ? undefined : (_e, cx) => anyway(cx, (c) => this.doFetch(c)), { disabled: this.locked() }))
        .child(this.actionButton("git-pull", this.busyOn("pull") ? "Pulling…" : (r.behind > 0 ? `Pull ${r.behind}` : "Pull"),
          r.upstream ? `Pull --ff-only from ${r.upstream}${r.behind > 0 ? ` (${r.behind} behind)` : ""}` : "Pull --ff-only: needs an upstream branch",
          this.locked() ? undefined : (_e, cx) => anyway(cx, (c) => this.askPull(c)), { disabled: this.locked() }))
        .child(this.actionButton("git-push", this.busyOn("push") ? "Pushing…" : (r.ahead > 0 ? `Push ${r.ahead}` : "Push"),
          r.upstream ? `Push ${r.branch ?? "this branch"} to ${r.upstream}` : `Push ${r.branch ?? "this branch"} (a new upstream will be made)`,
          this.locked() ? undefined : (_e, cx) => anyway(cx, (c) => this.askPush(c)), { disabled: this.locked() }))
        .when(Boolean(this.busy) || Boolean(writeRunning()), (el) => el.child(div().id("git-write-busy").text_size(11).text_color(C.label).child("A git action is running…")))))
      .when(this.repos.length > 1, (el) => el.child(h_flex().id("git-repo-chooser").flex_none().w_full().flex_wrap().gap(6).items_center()
        .child(div().text_size(11.5).text_color(C.label).child("Repositories"))
        .children(this.repos.map((repo, i) => pill(`git-repo-choice-${i}`, this.repoChoiceLabel(repo), {
          bg: repo.folder === this.chosenFolder ? C.charcoal : C.soft,
          fg: repo.folder === this.chosenFolder ? C.card : C.ink,
          height: 26, onClick: (_e, cx) => { anyway(cx, (c) => this.pickRepo(repo.folder, c)); },
        })))));
  }

  busyOn(what) { return Boolean(this.busy && this.busy.what === what && this.busy.worker === this.workerKey); }

  /** A chooser pill's words: the repository's name and, when it differs or is a worktree, its folder or branch, so
   *  two checkouts (worktrees) of one repository can be told apart. */
  repoChoiceLabel(repo) {
    const name = repo.probe.repoName || folderBase(repo.folder) || repo.folder;
    const base = folderBase(repo.folder);
    const extra = base && base !== name ? base : repo.probe.worktree && repo.probe.branch ? repo.probe.branch : "";
    return extra ? `${name} · ${extra}` : name;
  }

  /** In a file's changes the head card shrinks to one line: the repository and its branch. */
  compactHead() {
    const r = this.repo;
    return h_flex().id("git-head-compact").h(34).w_full().flex_none().gap(6).items_center().rounded(14).bg(C.surface).px(10)
      .tooltip(`${this.workerLabel()} · ${r.branch ?? "HEAD"}`)
      .child(div().id("git-repo-name-compact").flex_none().max_w(240).min_w(0).truncate().text_size(13.5).font_semibold().text_color(C.ink).child(r.repoName || "Repository"))
      .child(div().flex_none().text_size(12).text_color(C.label).child("·"))
      .child(this.branchBadge(r));
  }

  tabs() {
    const tab = (id, label, n, active, ready, words, onClick) => h_flex().id(id).h(30).px(10).flex_none().gap(6).items_center().rounded_full()
      .bg(active ? C.charcoal : C.card).text_color(active ? C.card : C.ink).text_size(12.5).font_medium()
      .accessibility_label(ready ? words : `${words}, not in this step`).when(!ready, (el) => el.tooltip(`${label} come in the next step.`))
      .when(ready && typeof onClick === "function", (el) => el.cursor_pointer().on_mouse_down("left", stop).on_click(onClick))
      .child(label)
      .child(h_flex().h(17).min_w(17).px(5).flex_none().items_center().justify_center().rounded_full().bg(active ? C.card : C.soft)
        .text_color(active ? C.charcoal : C.ink).text_size(10.5).font_semibold().child(String(n)));
    return h_flex().id("git-tabs").flex_none().gap(6).items_center()
      .child(tab("git-tab-graph", "Graph", this.commitCount, this.tab === "graph", true, `Graph, ${countWord(this.commitCount, "commit")}`, (_e, cx) => this.selectTab("graph", cx)))
      .child(tab("git-tab-branches", "Branches", this.counts.branches, this.tab === "branches", true, `Branches, ${this.counts.branches}`, (_e, cx) => this.selectTab("branches", cx)))
      .child(tab("git-tab-stashes", "Stashes", this.counts.stashes, this.tab === "stashes", true, `Stashes, ${this.counts.stashes}`, (_e, cx) => this.selectTab("stashes", cx)));
  }

  selectTab(tab, cx) {
    if (this.tab === tab) return;
    this.tab = tab;
    this.confirm = null;
    this.savePlace();
    this.notify(cx);
  }

  /** The Branches tab's rows, read when the tab is shown and the repository has moved since. */
  maybeLoadBranches(cx) {
    if (this.tab !== "branches" || !this.repo || this.branchesLoading) return;
    const key = `${this.repo.folder}|${this.repo.head ?? ""}|${this.repo.branch ?? ""}|${this.scannedAt ?? 0}`;
    if (this.branchesKey === key) return;
    this.branchesLoading = true;
    const worker = this.workerKey, epoch = this.epoch, folder = this.repo.folder, on = this.machine;
    anyway(cx, async (c) => {
      let res;
      try { res = await branches(folder, { on, timer: c.timer }); } catch (e) { res = { ok: false, sentence: "The branches could not be read.", detail: String(e?.message ?? e) }; }
      if (this.closed) return;
      const patch = res.ok
        ? { branchesLoading: false, branches: { locals: res.locals, remotes: res.remotes }, branchesError: null, branchesKey: key }
        : { branchesLoading: false, branchesError: { sentence: res.sentence, detail: res.detail ?? "" }, branchesKey: key };
      if (this.workerKey === worker && this.epoch === epoch) {
        Object.assign(this, patch); this.savePlace(); this.notify(c);
      }
    });
  }

  branchRow(b, i, kind, now) {
    const id = `git-branch-${kind}-${i}`;
    const sw = `git-branch-switch-${kind}-${i}`;
    const tip = b.current ? `You are already on ${b.name}`
      : b.worktree ? `Open in another worktree: ${b.worktree}`
      : kind === "remote" && b.localExists ? `A local branch ${b.local} already exists; switch to it instead`
      : kind === "remote" ? `Switch to a new local branch ${b.local}, tracking ${b.name}`
      : `Switch to ${b.name}`;
    const disabled = Boolean(b.current || b.worktree || (kind === "remote" && b.localExists)) || this.locked();
    const onClick = disabled ? undefined : (_e, cx) => anyway(cx, (c) => this.askSwitch(b, c));
    const counts = kind === "local" && (b.ahead > 0 || b.behind > 0) ? aheadBehind(b.ahead, b.behind) : "";
    return h_flex().id(id).flex_none().gap(8).items_center().px(6).py(6).rounded(10).min_w(0)
      .when(Boolean(b.current), (el) => el.bg(C.soft))
      .child(v_flex().flex_1().min_w(0).gap(3)
        .child(h_flex().flex_none().gap(5).items_center().min_w(0)
          .child(div().id(`${id}-name`).flex_none().max_w_full().truncate().text_size(12.5).font_medium().text_color(C.ink).child(b.name))
          .when(Boolean(b.current), (el) => el.child(this.chip(`${id}-current`, "Current", { bg: C.main, fg: C.mainInk })))
          .when(Boolean(counts), (el) => el.child(this.chip(`${id}-counts`, counts)))
          .when(kind === "local" && b.gone, (el) => el.child(this.chip(`${id}-gone`, "Upstream gone")))
          .when(kind === "remote" && b.localExists, (el) => el.child(this.chip(`${id}-local-exists`, "Local branch exists"))))
        .child(div().id(`${id}-last`).flex_none().min_w(0).truncate().text_size(11.5).text_color(C.label)
          .child(`${b.subject || "(no commit yet)"} · ${ageWords(b.at, now)}`))
        .when(Boolean(b.worktree), (el) => el.child(div().id(`${id}-worktree`).flex_none().min_w(0).truncate().text_size(11).text_color(C.label).tooltip(b.worktree)
          .child(`In another worktree: ${shortFolder(b.worktree, home()) || b.worktree}`))))
      .child(this.actionButton(sw, b.current ? "Current" : "Switch", tip, onClick, { disabled }))
      .accessibility_label(`${b.name}${b.current ? ", current" : ""}${counts ? `, ${counts}` : ""}`);
  }

  branchesView(cx) {
    this.maybeLoadBranches(cx);
    const now = Date.now();
    const query = String(this.branchSearch?.value?.() ?? "").trim().toLowerCase();
    if (this.branchesLoading && !this.branches) {
      return v_flex().id("git-branches").flex_1().min_h(0).rounded(18).bg(C.surface).p(14)
        .child(div().id("git-branches-loading").text_size(12.5).text_color(C.label).child("Reading the branches…"));
    }
    if (this.branchesError) {
      return v_flex().id("git-branches").flex_1().min_h(0).gap(8).rounded(18).bg(C.surface).p(14)
        .child(div().id("git-branches-error").text_size(12.5).text_color(C.ink).whitespace_normal().child(this.branchesError.sentence))
        .when(Boolean(this.branchesError.detail), (el) => el.child(div().text_size(11).text_color(C.label).whitespace_normal().child(this.branchesError.detail)))
        .child(pill("git-branches-retry", "Try again", { bg: C.soft, fg: C.ink, height: 28, onClick: (_e, c) => { this.branchesKey = null; this.branchesError = null; this.notify(c); } }));
    }
    const all = this.branches ?? { locals: [], remotes: [] };
    const match = (b) => !query || b.name.toLowerCase().includes(query) || (b.kind === "remote" && b.local.toLowerCase().includes(query));
    const locals = all.locals.filter(match), remotes = all.remotes.filter(match);
    return v_flex().id("git-branches").flex_1().min_h(0).gap(8).rounded(18).bg(C.surface).p(10)
      .child(h_flex().id("git-branches-search").flex_none().w_full().gap(6).items_center()
        .child(Input.new(this.branchSearch).id("git-branch-search").h(32).flex_1().min_w(0).px(10).items_center().rounded(10).bg(C.soft).text_size(12.5).text_color(C.ink)))
      .child(v_flex().id("git-branches-list").flex_1().min_h(0).gap(2).overflow_y_scrollbar().mode("hover")
        .when(locals.length === 0 && remotes.length === 0, (el) => el.child(div().id("git-branches-none").p(8).text_size(12.5).text_color(C.label).child(query ? "No branches match." : "No branches yet.")))
        .when(locals.length > 0, (el) => el.child(div().id("git-branches-local-head").flex_none().px(4).py(2).text_size(11).font_semibold().text_color(C.label).child(`Local branches · ${locals.length}`)))
        .children(locals.map((b, i) => this.branchRow(b, i, "local", now)))
        .when(remotes.length > 0, (el) => el.child(div().id("git-branches-remote-head").flex_none().px(4).py(2).text_size(11).font_semibold().text_color(C.label).child(`Remote branches · ${remotes.length}`)))
        .children(remotes.map((b, i) => this.branchRow(b, i, "remote", now))));
  }

  async askSwitch(item, cx) {
    if (this.locked() || !this.repo) return;
    const folder = this.repo.folder, on = this.machine, worker = this.workerKey, epoch = this.epoch;
    const expected = { branch: this.repo.branch, head: this.repo.head };
    this.confirm = null; this.writeError = null; this.writeDone = null; this.notify(cx);
    const target = item.kind === "remote"
      ? { kind: "remote", remote: item.remote, branch: item.branch, local: item.local }
      : { kind: "local", name: item.name };
    const workers = await this.workingAgents(folder, cx.timer);
    if (this.closed || this.workerKey !== worker || this.epoch !== epoch || this.locked() || this.confirm) return;
    const go = (cc) => this.doSwitch(folder, on, target, expected, worker, epoch, cc);
    if (item.kind === "remote") {
      const clause = this.agentPhrase(workers);
      const base = `Switch to a new local branch ${item.local}, tracking ${item.name}?`;
      this.confirmFor({ kind: "switch", what: "switch", yesLabel: "Create and switch", question: clause ? `${base} ${clause}` : base, run: go });
      this.notify(cx); return;
    }
    if (this.hasAgents(workers)) {
      this.agentConfirm(workers, "switch", `Switch to ${item.name}`, "Switch anyway", go);
      this.notify(cx); return;
    }
    await this.doSwitch(folder, on, target, expected, worker, epoch, cx);
  }

  async doSwitch(folder, on, target, expected, worker, epoch, cx) {
    if (this.closed || this.locked()) return;
    const tag = this.repoTag(folder);
    this.busy = { what: "switch", worker, since: Date.now(), folder };
    this.writeError = null; this.writeDone = null; this.confirm = null;
    this.notify(cx);
    let r;
    try { r = await switchBranch(folder, target, { on, expected, timer: cx.timer }); } catch (e) { r = { ok: false, sentence: "Git could not do that.", detail: String(e?.message ?? e) }; }
    if (r.ok && this.workerKey === worker && this.epoch === epoch && this.repo?.folder === folder) {
      this.resetSelection();
      this.branches = null; this.branchesKey = null;
    }
    this.finishWrite(r, { worker, epoch, folder, cx, tag });
  }

  /** The Stashes tab: the list and the Stash changes form, one stash's files, or one file's changes. */
  stashesView(cx) {
    if (this.stashFile) {
      return this.changesView({
        file: this.stashFile, state: this.stashFileState, entries: this.stashFiles ?? [], index: this.stashFileIndex,
        back: (c) => this.backToStashDetail(c), open: (i, c) => this.openStashFile(i, c),
        backLabel: "Back to the stash's files",
      });
    }
    if (this.stashSelected) return this.stashDetailView(cx);
    this.maybeLoadStashes(cx);
    if (this.stashesLoading && !this.stashes) {
      return v_flex().id("git-stashes").flex_1().min_h(0).rounded(18).bg(C.surface).p(14)
        .child(div().id("git-stashes-loading").text_size(12.5).text_color(C.label).child("Reading the stashes…"));
    }
    if (this.stashesError) {
      return v_flex().id("git-stashes").flex_1().min_h(0).gap(8).rounded(18).bg(C.surface).p(14)
        .child(div().id("git-stashes-error").text_size(12.5).text_color(C.ink).whitespace_normal().child(this.stashesError.sentence))
        .when(Boolean(this.stashesError.detail), (el) => el.child(div().text_size(11).text_color(C.label).whitespace_normal().child(this.stashesError.detail)))
        .child(pill("git-stashes-retry", "Try again", { bg: C.soft, fg: C.ink, height: 28, onClick: (_e, c) => { this.stashesKey = null; this.stashesError = null; this.notify(c); } }));
    }
    const now = Date.now();
    const list = this.stashes ?? [];
    return v_flex().id("git-stashes").flex_1().min_h(0).gap(8).rounded(18).bg(C.surface).p(10)
      .child(this.stashForm())
      .child(v_flex().id("git-stashes-list").flex_1().min_h(0).gap(2).overflow_y_scrollbar().mode("hover")
        .when(list.length === 0, (el) => el.child(div().id("git-stashes-none").p(6).text_size(12.5).text_color(C.label).child("No stashes.")))
        .children(list.map((st, i) => this.stashRow(st, i, now))));
  }

  stashForm() {
    const locked = this.locked();
    return v_flex().id("git-stash-form").flex_none().gap(6)
      .child(Input.new(this.stashMessage).id("git-stash-message").h(32).w_full().px(10).items_center().rounded(10).bg(C.soft).text_size(12.5).text_color(C.ink))
      .child(h_flex().id("git-stash-options").flex_none().gap(8).items_center().flex_wrap()
        .child(h_flex().id("git-stash-untracked").flex_none().gap(6).items_center().cursor_pointer().on_mouse_down("left", stop)
          .on_click((_e, cx) => { this.stashUntracked = !this.stashUntracked; this.savePlace(); this.notify(cx); })
          .accessibility_label(`Include untracked files: ${this.stashUntracked ? "on" : "off"}`)
          .tooltip("Include untracked files (ignored files are never taken)")
          .child(h_flex().size(18).flex_none().items_center().justify_center().rounded(5)
            .when(this.stashUntracked, (el) => el.bg(C.charcoal))
            .when(!this.stashUntracked, (el) => el.bg(C.soft).border(1).border_color(C.line))
            .when(this.stashUntracked, (el) => el.child(icon("check", 12, C.card))))
          .child(div().id("git-stash-untracked-label").text_size(12).text_color(C.ink).child("Include untracked files")))
        .child(h_flex().flex_1())
        .child(this.actionButton("git-stash-push", this.busyOn("stashPush") ? "Stashing…" : "Stash changes", "Stash your uncommitted changes",
          locked ? undefined : (_e, cx) => anyway(cx, (c) => this.askStash(c)), { disabled: locked })));
  }

  stashRow(st, i, now) {
    const locked = this.locked();
    const filesText = st.files == null ? "" : ` · ${countWord(st.files, "file")}`;
    const meta = `${st.branch ? `On ${st.branch}` : "Stash"} · ${ageWords(st.at, now)}${filesText}`;
    return h_flex().id(`git-stash-${i}`).flex_none().gap(8).items_center().px(6).py(6).rounded(10).min_w(0)
      .cursor_pointer().hover((s) => s.bg(C.soft)).on_mouse_down("left", stop)
      .on_click((_e, cx) => { this.focus.focus(); anyway(cx, (c) => this.openStash(st, c)); })
      .accessibility_label(`stash@{${st.number}}, ${st.message || st.subject}, ${meta}`)
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().id(`git-stash-${i}-message`).min_w(0).truncate().text_size(12.5).font_medium().text_color(C.ink).child(st.message || st.subject || "(no message)"))
        .child(div().id(`git-stash-${i}-meta`).flex_none().min_w(0).truncate().text_size(11.5).text_color(C.label).child(meta)))
      .child(this.actionButton(`git-stash-pop-${i}`, this.busyOn("stashPop") ? "Popping…" : "Pop", "Pop this stash (git keeps it if there is a conflict)",
        locked ? undefined : (_e, cx) => anyway(cx, (c) => this.askPop(st, c)), { disabled: locked }));
  }

  maybeLoadStashes(cx) {
    if (this.tab !== "stashes" || this.stashSelected || this.stashFile || !this.repo || this.stashesLoading) return;
    const key = `${this.repo.folder}|${this.scannedAt ?? 0}`;
    if (this.stashesKey === key) return;
    this.stashesLoading = true;
    const worker = this.workerKey, epoch = this.epoch, folder = this.repo.folder, on = this.machine;
    anyway(cx, async (c) => {
      let res;
      try { res = await stashes(folder, { on, timer: c.timer }); } catch (e) { res = { ok: false, sentence: "The stashes could not be read.", detail: String(e?.message ?? e) }; }
      if (this.closed) return;
      const patch = res.ok
        ? { stashesLoading: false, stashes: res.stashes, stashesError: null, stashesKey: key }
        : { stashesLoading: false, stashesError: { sentence: res.sentence, detail: res.detail ?? "" }, stashesKey: key };
      if (this.workerKey === worker && this.epoch === epoch) { Object.assign(this, patch); this.savePlace(); this.notify(c); }
      else { const place = this.places.get(worker); if (place && place.placeFolder === folder) Object.assign(place, patch); }
    });
  }

  openStash(st, cx) {
    if (!this.repo) return;
    const folder = this.repo.folder, on = this.machine, worker = this.workerKey, epoch = this.epoch, hash = st.hash;
    this.stashSelected = st; this.stashFiles = null; this.stashFilesError = null; this.stashFilesLoading = true;
    this.stashFile = null; this.stashFileState = null; this.stashFileIndex = -1; this.stashFileCursor = null; this.stashFileToken = null;
    this.savePlace(); this.notify(cx);
    anyway(cx, async (c) => {
      let res;
      try { res = await stashFiles(folder, hash, { on, timer: c.timer }); } catch (e) { res = { ok: false, sentence: "The stash's files could not be read.", detail: String(e?.message ?? e) }; }
      if (this.closed) return;
      const patch = res.ok
        ? { stashFilesLoading: false, stashFiles: res.files.map((f) => ({ file: f, staged: false, untracked: Boolean(f.untracked), stashUntracked: Boolean(f.untracked), key: f.path })), stashFilesError: null }
        : { stashFilesLoading: false, stashFilesError: { sentence: res.sentence, detail: res.detail ?? "" } };
      if (this.workerKey === worker && this.epoch === epoch && this.stashSelected?.hash === hash) { Object.assign(this, patch); this.savePlace(); this.notify(c); }
      else { const place = this.places.get(worker); if (place && place.placeFolder === folder && place.stashSelected?.hash === hash) Object.assign(place, patch); }
    });
  }

  backToStashes(cx) {
    this.stashSelected = null; this.stashFiles = null; this.stashFilesError = null; this.stashFilesLoading = false;
    this.stashFile = null; this.stashFileState = null; this.stashFileIndex = -1; this.stashFileCursor = null; this.stashFileToken = null;
    this.savePlace(); this.notify(cx);
  }

  backToStashDetail(cx) {
    this.stashFileCursor = this.stashFileIndex >= 0 ? this.stashFileIndex : null;
    this.stashFile = null; this.stashFileState = null; this.stashFileToken = null;
    this.savePlace(); this.notify(cx);
  }

  stashFileRow(entry, i) {
    const f = entry.file;
    const cursor = this.stashFileCursor === i;
    const counts = f.binary ? "binary" : `${f.added ?? 0} added, ${f.removed ?? 0} removed`;
    const label = `${f.path}, ${f.word}, ${counts}${entry.stashUntracked ? ", untracked" : ""}`;
    return h_flex().id(`git-stash-file-${i}`).flex_none().gap(8).items_center().px(6).py(3).rounded(8).min_w(0)
      .when(cursor, (el) => el.bg(C.soft).border(1).border_color(C.line))
      .cursor_pointer().hover((s) => s.bg(C.soft)).on_mouse_down("left", stop)
      .on_click((_e, cx) => { this.focus.focus(); this.stashFileCursor = i; anyway(cx, (c) => this.openStashFile(i, c)); })
      .accessibility_label(label)
      .child(h_flex().size(18).flex_none().items_center().justify_center().rounded(5).bg(C.soft).text_size(10.5).font_semibold().text_color(C.ink)
        .tooltip(f.word).child(f.letter))
      .child(v_flex().flex_1().min_w(0).gap(0)
        .child(h_flex().flex_1().min_w(0).gap(4).items_center()
          .child(div().min_w(0).truncate().text_size(12.5).font_medium().text_color(C.ink).child(f.name))
          .when(Boolean(f.folder), (el) => el.child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(C.label).child(f.folder))))
        .when(Boolean(f.origPath), (el) => el.child(div().text_size(11).text_color(C.label).truncate().child(`from ${f.origPath}`))))
      .when(f.binary, (el) => el.child(div().text_size(11).text_color(C.label).child("binary")))
      .when(!f.binary && f.added > 0, (el) => el.child(div().text_size(11.5).font_medium().text_color(diffColours().addInk).child(`+${f.added}`)))
      .when(!f.binary && f.removed > 0, (el) => el.child(div().text_size(11.5).font_medium().text_color(diffColours().delInk).child(`−${f.removed}`)));
  }

  stashDetailView(cx) {
    const s = this.stashSelected, now = Date.now();
    const head = h_flex().id("git-stash-detail-head").flex_none().gap(6).items_center()
      .child(this.roundButton("git-stash-back-to-list", "Back to the stashes", "back", (_e, cx) => this.backToStashes(cx)))
      .child(v_flex().flex_1().min_w(0).gap(0)
        .child(div().id("git-stash-title").truncate().text_size(13).font_semibold().text_color(C.ink).child(s.message || s.subject || "Stash"))
        .child(div().id("git-stash-sub").truncate().text_size(11).text_color(C.label).child(`${s.branch ? `On ${s.branch}` : "Stash"} · ${ageWords(s.at, now)}`)))
      .child(this.actionButton("git-stash-pop", this.busyOn("stashPop") ? "Popping…" : "Pop", "Pop this stash (git keeps it if there is a conflict)",
        this.locked() ? undefined : (_e, cx) => anyway(cx, (c) => this.askPop(s, c)), { disabled: this.locked() }));
    const out = [];
    if (this.stashFilesLoading) out.push(div().id("git-stash-files-loading").flex_none().text_size(12).text_color(C.label).child("Reading the stash's files…"));
    else if (this.stashFilesError) {
      out.push(v_flex().id("git-stash-files-error").flex_none().gap(4)
        .child(div().text_size(12.5).text_color(C.ink).whitespace_normal().child(this.stashFilesError.sentence))
        .when(Boolean(this.stashFilesError.detail), (el) => el.child(div().text_size(11).text_color(C.label).whitespace_normal().child(this.stashFilesError.detail))));
    } else {
      const entries = this.stashFiles ?? [];
      if (!entries.length) out.push(div().id("git-stash-files-none").flex_none().text_size(12).text_color(C.label).child("This stash has no file changes."));
      else {
        const totals = fileTotals(entries.map((e) => e.file));
        out.push(h_flex().id("git-stash-total").flex_none().gap(8).items_center()
          .child(div().text_size(11.5).font_semibold().text_color(C.label).child(countWord(entries.length, "file")))
          .child(div().text_size(11.5).font_medium().text_color(diffColours().addInk).child(`+${totals.added}`))
          .child(div().text_size(11.5).font_medium().text_color(diffColours().delInk).child(`−${totals.removed}`)));
        out.push(...entries.map((e, i) => this.stashFileRow(e, i)));
      }
    }
    return v_flex().id("git-stashes").flex_1().min_h(0).gap(8).rounded(18).bg(C.surface).p(10).child(head).children(out);
  }

  openStashFile(i, cx) {
    const entries = this.stashFiles ?? [];
    const entry = entries[i], st = this.stashSelected;
    if (!entry || !st || !this.repo) return;
    const folder = this.repo.folder, on = this.machine, worker = this.workerKey, epoch = this.epoch, hash = st.hash, token = {};
    this.stashFileIndex = i; this.stashFileCursor = i; this.stashFile = entry.file; this.linesLimit = LINES;
    this.stashFileState = { loading: true }; this.stashFileToken = token;
    this.savePlace(); this.notify(cx);
    anyway(cx, async (c) => {
      let res;
      try { res = await stashFileDiff(folder, hash, entry.file, { on, timer: cx.timer }); } catch (e) { res = { ok: false, sentence: "The changes could not be read.", detail: String(e?.message ?? e) }; }
      let state;
      if (!res.ok) state = { loading: false, error: { sentence: res.sentence, detail: res.detail ?? "" } };
      else {
        const cut = Boolean(res.cut), parsed = res.diff;
        const rows = cut ? [] : diffRows(parsed).rows;
        const longest = cut ? 0 : parsed.hunks.reduce((m, h) => h.lines.reduce((n, l) => Math.max(n, (l.text ?? "").length), m), 0);
        state = { loading: false, diff: parsed, rows, longest, cut, filter: null, note: cut ? null : diffNote(parsed, entry.file), headline: cut ? null : diffHeadline(parsed, entry.file) };
      }
      if (this.closed) return;
      if (this.workerKey === worker && this.epoch === epoch && this.stashFileToken === token && this.stashFile === entry.file) {
        this.stashFileState = state; this.savePlace(); this.notify(c);
      } else {
        const place = this.places.get(worker);
        if (place && place.placeFolder === folder && place.stashFileToken === token) place.stashFileState = state;
      }
    });
  }

  async askStash(cx) {
    if (this.locked() || !this.repo) return;
    const folder = this.repo.folder, on = this.machine, worker = this.workerKey, epoch = this.epoch;
    const expected = { branch: this.repo.branch, head: this.repo.head };
    this.confirm = null; this.writeError = null; this.writeDone = null; this.notify(cx);
    const workers = await this.workingAgents(folder, cx.timer);
    if (this.closed || this.workerKey !== worker || this.epoch !== epoch || this.locked() || this.confirm) return;
    const go = (cc) => this.doStash(folder, on, expected, worker, epoch, cc);
    if (this.hasAgents(workers)) { this.agentConfirm(workers, "stashPush", "Stash changes", "Stash anyway", go); this.notify(cx); return; }
    await this.doStash(folder, on, expected, worker, epoch, cx);
  }

  async doStash(folder, on, expected, worker, epoch, cx) {
    if (this.closed || this.locked()) return;
    const tag = this.repoTag(folder);
    this.busy = { what: "stashPush", worker, since: Date.now(), folder };
    this.writeError = null; this.writeDone = null; this.confirm = null;
    this.notify(cx);
    const message = String(this.stashMessage?.value?.() ?? "");
    const untracked = Boolean(this.stashUntracked);
    let r;
    try { r = await stashPush(folder, { on, message, untracked, expected, timer: cx.timer }); } catch (e) { r = { ok: false, sentence: "Git could not do that.", detail: String(e?.message ?? e) }; }
    if (r.ok && this.workerKey === worker && this.epoch === epoch && this.repo?.folder === folder) {
      if (typeof this.stashMessage?.set_value === "function") this.stashMessage.set_value("");
      this.stashUntracked = true;
      this.stashes = null; this.stashesKey = null; this.stashSelected = null; this.stashFiles = null;
      this.stashFile = null; this.stashFileState = null; this.stashFileIndex = -1; this.stashFileCursor = null;
    }
    this.finishWrite(r, { worker, epoch, folder, cx, tag });
  }

  async askPop(st, cx) {
    if (this.locked() || !this.repo) return;
    const folder = this.repo.folder, on = this.machine, worker = this.workerKey, epoch = this.epoch;
    const expected = { branch: this.repo.branch, head: this.repo.head };
    this.confirm = null; this.writeError = null; this.writeDone = null; this.notify(cx);
    const workers = await this.workingAgents(folder, cx.timer);
    if (this.closed || this.workerKey !== worker || this.epoch !== epoch || this.locked() || this.confirm) return;
    const go = (cc) => this.doPop(folder, on, st, expected, worker, epoch, cc);
    if (this.hasAgents(workers)) { this.agentConfirm(workers, "stashPop", "Pop the stash", "Pop anyway", go); this.notify(cx); return; }
    await this.doPop(folder, on, st, expected, worker, epoch, cx);
  }

  async doPop(folder, on, st, expected, worker, epoch, cx) {
    if (this.closed || this.locked()) return;
    const tag = this.repoTag(folder);
    this.busy = { what: "stashPop", worker, since: Date.now(), folder };
    this.writeError = null; this.writeDone = null; this.confirm = null;
    this.notify(cx);
    let r;
    try { r = await stashPop(folder, st.hash, { on, expected, timer: cx.timer }); } catch (e) { r = { ok: false, sentence: "Git could not do that.", detail: String(e?.message ?? e) }; }
    if (r.ok && this.workerKey === worker && this.epoch === epoch && this.repo?.folder === folder) {
      this.stashSelected = null; this.stashFiles = null; this.stashFilesError = null; this.stashFilesLoading = false;
      this.stashFile = null; this.stashFileState = null; this.stashFileIndex = -1; this.stashFileCursor = null;
      this.stashes = null; this.stashesKey = null;
    }
    this.finishWrite(r, { worker, epoch, folder, cx, tag });
  }

  avatar(c, size = 20) {
    const name = c.author || "Unknown author";
    const { bg, ink } = faceColour(name);
    return h_flex().size(size).flex_none().items_center().justify_center().rounded_full().bg(bg).text_color(ink)
      .text_size(size <= 20 ? 9.5 : 10).font_semibold().tooltip(name).accessibility_label(name).child(initialsFor(c.author || "", name));
  }

  /** The lane graph of one row, painted with paths: straight lines, merge curves, and the node (a ring at HEAD).
   *  Every row has the same height and lanes keep their x, so the lines run unbroken from row to row. */
  laneGraph(row, isHead, H, dashFromTop, key) {
    const shown = (lane) => Math.min(Math.max(lane, 0), LANE_MAX - 1);
    const x = (lane) => 5 + shown(lane) * LANE_W + LANE_W / 2;
    const width = this.laneAreaWidth();
    const paths = [];
    const paint = (builder, colour) => {
      const p = globalThis.window?.paint_path;
      if (typeof p !== "function") return;
      const el = p(builder.build(), colour);
      if (el) paths.push(el);
    };
    // The dashed line from the uncommitted changes ring comes in at the top of the HEAD row only.
    if (dashFromTop && isHead) paint(PathBuilder.stroke(2).dash_array([3, 3]).move_to(x(0), 0).line_to(x(0), H / 2), laneColour(0));
    for (let j = 0; j < row.before.length && j < LANE_MAX; j++) {
      if (j === row.lane || row.before[j] == null) continue;
      paint(PathBuilder.stroke(2).move_to(x(j), 0).line_to(x(j), H), laneColour(j));
    }
    if (row.incoming && row.lane < LANE_MAX) paint(PathBuilder.stroke(2).move_to(x(row.lane), 0).line_to(x(row.lane), H / 2), laneColour(row.lane));
    for (const edge of row.edges) {
      const from = shown(edge.from), to = shown(edge.to);
      const colour = laneColour(edge.kind === "straight" ? edge.from : edge.to);
      if (from === to && (edge.kind === "straight" || edge.from === edge.to)) {
        paint(PathBuilder.stroke(2).move_to(x(edge.from), H / 2).line_to(x(edge.from), H), colour);
      } else {
        paint(PathBuilder.stroke(2).move_to(x(edge.from), H / 2).cubic_bezier_to(x(edge.to), H, x(edge.from), H * 0.75, x(edge.to), H * 0.75), colour);
      }
    }
    const cx = x(row.lane), cy = H / 2;
    const node = isHead
      ? h_flex().id("git-head-ring").absolute().left(cx - 7).top(cy - 7).size(14).rounded_full().border(2).border_color(C.ink).bg(C.surface)
          .child(h_flex().absolute().left(2).top(2).size(6).rounded_full().bg(laneColour(row.lane)))
      : h_flex().absolute().left(cx - 4).top(cy - 4).size(8).rounded_full().bg(laneColour(row.lane));
    return div().id(`git-lanes-${key}`).relative().w(width).h(H).flex_none()
      .when(row.width > LANE_MAX, (el) => el.tooltip(`Lanes capped at ${LANE_MAX}; this graph has ${row.width} in all.`))
      .children(paths).child(node);
  }

  labelsOf(c) {
    const labels = c.labels ?? [];
    const shown = [];
    for (const l of labels) {
      if (l.kind === "head") continue;
      shown.push(l);
    }
    if (!shown.some((l) => l.kind === "branch" && l.head) && labels.some((l) => l.kind === "head" && l.name === "HEAD")) {
      shown.unshift({ kind: "head", name: "HEAD" });
    }
    return shown;
  }

  labelChip(l, i, k) {
    const [bg, fg] = l.kind === "tag" ? [C.second, C.secondInk]
      : l.kind === "head" ? [C.main, C.mainInk]
      : l.kind === "branch" && l.head ? [C.main, C.mainInk]
      : l.kind === "remote" ? [C.soft, C.label]
      : [C.soft, C.ink];
    return h_flex().id(`git-label-${i}-${k}`).h(18).px(6).flex_none().items_center().rounded_full().bg(bg).text_color(fg)
      .text_size(10.5).font_semibold().child(l.name);
  }

  /** A row's background: the row under the mouse is soft grey, the chosen row a distinct wash and edge. */
  rowPaint(el, { selected, cursor }) {
    const hoverBg = selected ? C.linkWash : C.soft;
    let out = el.rounded(8).px(4).hover((s) => s.bg(hoverBg));
    if (selected) out = out.bg(C.linkWash).border(1).border_color(C.link);
    else if (cursor) out = out.border(1).border_color(C.ink);
    return out;
  }

  uncommittedRow() {
    const n = this.uncommittedCount;
    const selected = this.selected?.kind === "uncommitted" && !this.file;
    const cursor = this.cursor === 0 && n > 0;
    const H = this.graphRowH();
    const x0 = 5 + LANE_W / 2;
    // The dashed line starts at this row's ring and runs down to the HEAD ring; nothing is drawn above it.
    const dashed = typeof globalThis.window?.paint_path === "function"
      ? globalThis.window.paint_path(PathBuilder.stroke(2).dash_array([3, 3]).move_to(x0, H / 2).line_to(x0, H).build(), laneColour(0))
      : null;
    const lanes = div().relative().w(this.laneAreaWidth()).h(H).flex_none().when(Boolean(dashed), (el) => el.child(dashed))
      .child(div().absolute().left(x0 - 5).top(H / 2 - 5).size(10).rounded_full().border(2).border_color(C.label).bg(C.surface));
    const capped = Boolean(this.uncommittedCapped);
    const label = n > 0 ? `Uncommitted changes · ${countText(n, capped)}` : "No uncommitted changes";
    let row = h_flex().id("git-uncommitted").h(H).flex_none().gap(5).items_center()
      .on_mouse_down("left", stop)
      .accessibility_label(n > 0 ? `Uncommitted changes, ${fileWords(n, capped)}` : "No uncommitted changes")
      .child(lanes)
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).when(n > 0, (el) => el.font_medium()).text_color(n > 0 ? C.ink : C.label).child(label))
      .when(n > 0 && this.repo && !this.repo.bare, (el) => el.child(pill("git-open-changes-row", "Changes", {
        bg: C.soft, fg: C.ink, height: 26, onClick: (_e, cx) => { cx.stop_propagation(); this.openChangesPanel(); },
      })));
    if (n > 0) row = row.cursor_pointer().on_click((_e, cx) => { this.focus.focus(); this.cursor = 0; anyway(cx, (c) => this.openUncommitted(c)); });
    return this.rowPaint(row, { selected, cursor });
  }

  openChangesPanel() {
    run("layout.select", { stack: "panel-body", child: "changes" });
    run("layout.show", { id: "panel" });
  }

  commitRow(row, i) {
    const c = row.commit, now = Date.now();
    const H = this.graphRowH(), wide = this.wideRows();
    const selected = this.selected?.kind === "commit" && this.selected.hash === c.hash && !this.file;
    const cursor = this.cursor === i + 1;
    const isHead = Boolean(this.repo?.headShort) && c.hash.startsWith(this.repo.headShort);
    const labels = this.labelsOf(c);
    const when = ageWords(c.time, now);
    const labelText = `${c.subject || "(no subject)"}, by ${c.author || "unknown"}, ${when}${labels.length ? `, ${labels.map((l) => l.name).join(", ")}` : ""}`;
    const labelsRow = h_flex().id(`git-labels-${i}`).flex_none().gap(4).items_center()
      .children(labels.slice(0, 2).map((l, k) => this.labelChip(l, i, k)))
      .when(labels.length > 2, (el) => el.child(div().text_size(10).text_color(C.label).child(`+${labels.length - 2}`)));
    const title = () => div().id(`git-title-${i}`).min_w(0).truncate().text_size(12.5).font_medium().text_color(C.ink).child(c.subject || "(no subject)");
    const age = () => div().flex_none().text_size(11).text_color(C.label).tooltip(stamp(c.time, now)).child(when);
    const rowEl = h_flex().id(`git-row-${i}`).h(H).flex_none().gap(5).items_center()
      .cursor_pointer().on_mouse_down("left", stop)
      .on_click((_e, cx) => { this.focus.focus(); this.cursor = i + 1; anyway(cx, (c2) => this.openCommit(row, c2)); })
      .accessibility_label(labelText)
      .child(this.laneGraph(row, isHead, H, i === 0 && !this.repo?.bare, `c${i}`))
      .when(wide, (el) => el.child(v_flex().flex_1().min_w(0).gap(0)
        .child(h_flex().flex_none().gap(5).items_center().min_w(0).child(labelsRow).child(title().flex_1()))
        .child(h_flex().flex_none().gap(5).items_center()
          .child(div().text_size(11).text_color(C.label).truncate().child(c.author || "Unknown"))
          .child(age()))))
      .when(!wide, (el) => el.child(labelsRow).child(title().flex_1()).child(this.avatar(c, 20)).child(age()));
    return this.rowPaint(rowEl, { selected, cursor });
  }

  graphArea() {
    const card = (children) => v_flex().id("git-graph-card").flex_1().min_h(0).rounded(18).bg(C.surface).overflow_hidden().children(children);
    if (this.loading && !this.commits.length) {
      return card([v_flex().id(`git-graph-${this.workerSlot}`).flex_1().min_h(0).items_center().justify_center()
        .child(div().text_size(12.5).text_color(C.label).child("Reading the commits…"))]);
    }
    const empty = !this.commits.length;
    return card([v_flex().id(`git-graph-${this.workerSlot}`).flex_1().min_h(0).gap(0).overflow_y_scrollbar().mode("hover").p(4)
      .when(!this.repo?.bare, (el) => el.child(this.uncommittedRow()))
      .when(this.repo?.bare, (el) => el.child(div().id("git-bare-note").flex_none().px(6).py(8).text_size(12).text_color(C.label).child("A bare repository: no working tree to show changes in.")))
      .when(empty, (el) => el.child(v_flex().id("git-graph-empty").flex_none().p(10).gap(6).items_start()
        .child(div().text_size(12.5).text_color(C.label).child(this.repo?.empty ? "No commits yet. Make the first commit in the Changes panel." : "No commits to show."))
        .child(pill("git-empty-open-changes", "Open the Changes panel", { bg: C.soft, fg: C.ink, height: 30, onClick: (_e, cx) => this.openChangesPanel() }))))
      .children(this.graph.map((row, i) => this.commitRow(row, i)))
      .when(this.hasMore || this.moreLoading || Boolean(this.moreError), (el) => el.child(h_flex().id("git-more-row").flex_none().py(6).px(4).justify_center().items_center()
        .child(pill("git-graph-more", this.moreLoading ? "Loading…" : "Show more commits", {
          bg: C.soft, fg: C.ink, height: 30, onClick: this.moreLoading ? undefined : (_e, cx) => { anyway(cx, (c) => this.loadMore(c)); },
        }))))
      .when(Boolean(this.moreError), (el) => el.child(div().text_size(11.5).text_color(C.label).px(6).py(4).child(this.moreError)))]);
  }

  detailCard() {
    const h = clamp(this.detailHeight, DETAIL_MIN, this.detailMax());
    return v_flex().id("git-detail").flex_none().h(h).rounded(18).border(1).border_color(C.line).bg(C.card).overflow_hidden()
      .child(h_flex().id("git-detail-grip").h(10).flex_none().w_full().justify_center().items_center().cursor_row_resize().accessibility_label("Drag to resize the detail card")
        .on_mouse_down("left", (e, cx) => this.dragStart(e, cx))
        .child(div().w(36).h(3).rounded_full().bg(C.line)))
      .child(v_flex().id(`git-detail-body-${this.workerSlot}`).flex_1().min_h(0).gap(6).px(12).pb(8).overflow_y_scrollbar().mode("hover")
        .children(this.detailBody()));
  }

  detailBody() {
    const sel = this.selected;
    if (!sel) return [];
    if (sel.kind === "commit") {
      const c = sel.commit, now = Date.now();
      const out = [];
      out.push(div().id("git-detail-subject").flex_none().text_size(13.5).font_semibold().text_color(C.ink).whitespace_normal().child(c.subject || "(no subject)"));
      const extra = String(c.message ?? "").split("\n").slice(1);
      const bodyLines = [];
      let started = false;
      for (const line of extra) {
        if (!started && line.trim() === "") continue;
        started = true;
        bodyLines.push(line);
      }
      while (bodyLines.length && bodyLines[bodyLines.length - 1].trim() === "") bodyLines.pop();
      if (bodyLines.length) out.push(v_flex().id("git-detail-message").flex_none().gap(1)
        .children(bodyLines.map((line, i) => (line.trim() === "" ? div().h(6) : div().whitespace_normal().text_size(12.5).text_color(C.ink).child(line)))));
      // id, the copy icon, author and age on one line; e-mail, full date and parents in a quiet line below,
      // so the changed files stand higher.
      out.push(h_flex().id("git-detail-id-row").flex_none().gap(6).items_center()
        .child(div().id("git-detail-id").flex_none().font_family(mono()).text_size(12).text_color(C.ink).child(c.short))
        .child(this.roundButton("git-copy-id", this.copied === c.hash ? "Copied" : "Copy the commit id", this.copied === c.hash ? "check" : "copy",
          (_e, cx) => { cx.write_to_clipboard(c.hash); this.copied = c.hash; this.notify(cx); }, { size: 24, iconSize: 13 }))
        .child(h_flex().flex_1().min_w(0).gap(5).items_center().justify_end()
          .child(div().id("git-detail-author").min_w(0).truncate().text_size(12).font_medium().text_color(C.ink).child(c.author || "Unknown author"))
          .child(div().id("git-detail-age").flex_none().text_size(11.5).text_color(C.label).tooltip(stamp(c.time, now)).child(ageWords(c.time, now)))));
      const quiet = [c.email, stamp(c.time, now), c.parents?.length ? `Parents ${c.parents.map(shortParent).join(", ")}` : null].filter(Boolean).join(" · ");
      out.push(div().id("git-detail-quiet").flex_none().text_size(11).text_color(C.label).truncate()
        .tooltip(c.parents?.length ? `${c.email ? `${c.email} · ` : ""}${stamp(c.time, now)} · Parents ${c.parents.join(", ")}` : quiet)
        .child(quiet));
      out.push(...this.filesSection());
      return out;
    }
    // uncommitted
    const r = this.repo ?? {};
    const notStaged = (r.unstaged ?? 0) + (r.untracked ?? 0);
    const out = [];
    out.push(div().id("git-uncommitted-head").flex_none().text_size(13.5).font_semibold().text_color(C.ink).child("Uncommitted changes"));
    out.push(h_flex().id("git-uncommitted-bar").flex_none().flex_wrap().gap(8).items_center()
      .child(div().id("git-uncommitted-counts").flex_1().min_w(0).text_size(11.5).text_color(C.label)
        .child(`Staged: ${fileWords(r.staged ?? 0)} · Not staged: ${fileWords(notStaged, Boolean(r.untrackedCapped))}${r.conflicted ? ` · Conflicts: ${r.conflicted}` : ""}`))
      .child(pill("git-open-changes", "Open the Changes panel", { bg: C.soft, fg: C.ink, height: 28, onClick: (_e, cx) => this.openChangesPanel() })));
    if (this.filesLoading) { out.push(div().id("git-files-loading").flex_none().text_size(12).text_color(C.label).child("Reading the changed files…")); return out; }
    if (this.filesError) { out.push(v_flex().id("git-files-error").flex_none().gap(4)
      .child(div().text_size(12.5).text_color(C.ink).child(this.filesError.sentence))
      .when(Boolean(this.filesError.detail), (el) => el.child(div().text_size(11).text_color(C.label).child(this.filesError.detail)))); return out; }
    if (!this.entries.length) { out.push(div().id("git-files-none").flex_none().text_size(12).text_color(C.label).child("No changed files.")); return out; }
    const n = this.stagedCount;
    const staged = this.entries.slice(0, n), unstaged = this.entries.slice(n);
    if (staged.length) {
      out.push(div().id("git-staged-head").flex_none().text_size(11.5).font_semibold().text_color(C.label).child(`Staged · ${staged.length}`));
      out.push(...staged.slice(0, 200).map((e, i) => this.fileRow(e, i)));
      if (staged.length > 200) out.push(div().text_size(11).text_color(C.label).child(`Showing the first 200 of ${staged.length} staged files`));
    }
    if (unstaged.length) {
      out.push(div().id("git-unstaged-head").flex_none().text_size(11.5).font_semibold().text_color(C.label).child(`Not staged · ${unstaged.length}`));
      out.push(...unstaged.slice(0, 200).map((e, i) => this.fileRow(e, n + i)));
      if (unstaged.length > 200) out.push(div().text_size(11).text_color(C.label).child(`Showing the first 200 of ${unstaged.length} not staged files`));
      const shownUntracked = this.unstagedFiles.filter((f) => f.untracked).length;
      const moreUntracked = Math.max(0, (this.untrackedTotal ?? 0) - shownUntracked);
      const atLeast = Boolean(this.untrackedCapped);
      if (moreUntracked > 0) out.push(div().id("git-untracked-more").flex_none().text_size(11).text_color(C.label)
        .child(moreUntracked === 1 ? `${atLeast ? "At least 1" : "1"} more untracked file is not listed.` : `${atLeast ? "At least " : ""}${moreUntracked} more untracked files are not listed.`));
      if (this.untrackedTimeout) out.push(div().id("git-untracked-timeout").flex_none().text_size(11).text_color(C.label)
        .child("The untracked files took too long to list; the count above is 1,000+."));
    }
    return out;
  }

  filesSection() {
    if (this.filesLoading) return [div().id("git-files-loading").flex_none().text_size(12).text_color(C.label).child("Reading the changed files…")];
    if (this.filesError) {
      return [v_flex().id("git-files-error").flex_none().gap(4)
        .child(div().text_size(12.5).text_color(C.ink).child(this.filesError.sentence))
        .when(Boolean(this.filesError.detail), (el) => el.child(div().text_size(11).text_color(C.label).child(this.filesError.detail)))];
    }
    if (!this.entries.length) return [div().id("git-files-none").flex_none().text_size(12).text_color(C.label).child("No files changed in this commit.")];
    const totals = fileTotals(this.entries.map((e) => e.file));
    const out = [h_flex().id("git-files-total").flex_none().gap(8).items_center()
      .child(div().text_size(11.5).font_semibold().text_color(C.label).child(countWord(this.entries.length, "file")))
      .child(div().text_size(11.5).font_medium().text_color(diffColours().addInk).child(`+${totals.added}`))
      .child(div().text_size(11.5).font_medium().text_color(diffColours().delInk).child(`−${totals.removed}`))];
    out.push(...this.entries.slice(0, 200).map((e, i) => this.fileRow(e, i)));
    if (this.entries.length > 200) out.push(div().id("git-files-more").text_size(11).text_color(C.label).child(`Showing the first 200 of ${this.entries.length} files`));
    return out;
  }

  fileRow(entry, i) {
    const f = entry.file;
    const cursor = this.fileCursor === i;
    const counts = f.binary ? "binary" : `${f.added ?? 0} added, ${f.removed ?? 0} removed`;
    const label = `${f.path}, ${f.word}, ${counts}${f.origPath ? `, renamed from ${f.origPath}` : ""}${entry.untracked ? ", untracked" : entry.staged ? ", staged" : ""}`;
    return h_flex().id(`git-file-${i}`).flex_none().gap(8).items_center().px(6).py(3).rounded(8).min_w(0)
      .when(cursor, (el) => el.bg(C.soft).border(1).border_color(C.line))
      .cursor_pointer().hover((s) => s.bg(C.soft)).on_mouse_down("left", stop)
      .on_click((_e, cx) => { this.focus.focus(); this.fileCursor = i; anyway(cx, (c) => this.openFileAt(i, c)); })
      .accessibility_label(label)
      .child(h_flex().size(18).flex_none().items_center().justify_center().rounded(5).bg(C.soft).text_size(10.5).font_semibold().text_color(C.ink)
        .tooltip(f.word).child(f.letter))
      .child(v_flex().flex_1().min_w(0).gap(0)
        .child(h_flex().flex_1().min_w(0).gap(4).items_center()
          .child(div().min_w(0).truncate().text_size(12.5).font_medium().text_color(C.ink).child(f.name))
          .when(Boolean(f.folder), (el) => el.child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(C.label).child(f.folder))))
        .when(Boolean(f.origPath), (el) => el.child(div().text_size(11).text_color(C.label).truncate().child(`from ${f.origPath}`))))
      .when(f.binary, (el) => el.child(div().text_size(11).text_color(C.label).child("binary")))
      .when(!f.binary && f.added > 0, (el) => el.child(div().text_size(11.5).font_medium().text_color(diffColours().addInk).child(`+${f.added}`)))
      .when(!f.binary && f.removed > 0, (el) => el.child(div().text_size(11.5).font_medium().text_color(diffColours().delInk).child(`−${f.removed}`)));
  }

  changesView(view = null) {
    const f = view?.file ?? this.file;
    const st = (view?.state ?? this.fileState) ?? {}, d = st.diff;
    const entries = view?.entries ?? this.entries;
    const index = view?.index ?? this.fileIndex;
    const onBack = view?.back ?? ((cx) => this.backToFiles(cx));
    const onOpen = view?.open ?? ((i, cx) => this.openFileAt(i, cx));
    const backLabel = view?.backLabel ?? "Back to the changed files";
    const cols = diffColours();
    // A cut diff's numbers are only of the piece that came: say nothing about totals we do not know.
    const totals = st.cut ? { added: 0, removed: 0 } : d ? { added: d.added, removed: d.removed } : { added: f.added ?? 0, removed: f.removed ?? 0 };
    const rows = st.rows ?? [];
    const shown = rows.slice(0, this.linesLimit);
    const more = Math.max(0, rows.length - shown.length);
    const entry = entries[index];
    const total = entries.length, pos = index >= 0 ? index + 1 : 0;
    const head = h_flex().id("git-file-head").flex_none().gap(6).items_center()
      .child(this.roundButton("git-back", backLabel, "back", (_e, cx) => onBack(cx)))
      .child(v_flex().flex_1().min_w(0).gap(0)
        .child(div().id("git-file-title").truncate().text_size(13).font_semibold().text_color(C.ink).child(f.name))
        .when(Boolean(f.folder), (el) => el.child(div().id("git-file-folder").truncate().text_size(11).text_color(C.label).child(f.folder))))
      .child(this.roundButton("git-prev-file", "Previous file", "chevron-left", index > 0 ? (_e, cx) => anyway(cx, (c) => onOpen(index - 1, c)) : undefined, { disabled: index <= 0 }))
      .child(div().id("git-file-count").flex_none().text_size(11.5).text_color(C.label).child(`${pos} / ${total}`))
      .child(this.roundButton("git-next-file", "Next file", "chevron-right", index >= 0 && index < total - 1 ? (_e, cx) => anyway(cx, (c) => onOpen(index + 1, c)) : undefined, { disabled: index >= total - 1 }));
    const tools = h_flex().id("git-file-tools").flex_none().gap(6).items_center()
      .child(this.chip("git-file-kind", f.word, { bg: C.soft, fg: C.ink }))
      .when(!f.binary && totals.added > 0, (el) => el.child(div().id("git-diff-add").text_size(12).font_medium().text_color(cols.addInk).child(`+${totals.added}`)))
      .when(!f.binary && totals.removed > 0, (el) => el.child(div().id("git-diff-remove").text_size(12).font_medium().text_color(cols.delInk).child(`−${totals.removed}`)))
      .when(f.binary, (el) => el.child(div().id("git-diff-binary").text_size(12).text_color(C.label).child("binary")))
      .when(Boolean(entry?.untracked || entry?.stashUntracked), (el) => el.child(this.chip("git-file-untracked", "Untracked", { bg: C.soft, fg: C.ink })))
      .when(Boolean(entry?.staged), (el) => el.child(this.chip("git-file-staged", "Staged", { bg: C.soft, fg: C.ink })))
      .child(h_flex().flex_1())
      .child(this.roundButton("git-wide-panel", this.wide ? "Make the panel narrow again" : "Widen the panel for the diff", this.wide ? "narrow" : "wide", (_e, cx) => this.toggleWide(cx)))
      .child(this.roundButton("git-wrap", this.wrap ? "Wrap lines: on. Press to scroll long lines sideways" : "Wrap lines: off. Press to wrap long lines", "wrap",
        (_e, cx) => { this.wrap = !this.wrap; this.notify(cx); }, { on: this.wrap }));
    const body = [];
    if (st.loading) {
      body.push(div().id("git-diff-loading").flex_none().text_size(12.5).text_color(C.label).child("Reading the changes…"));
    } else if (st.error) {
      body.push(v_flex().id("git-diff-error").flex_none().gap(4)
        .child(div().text_size(12.5).text_color(C.ink).child(st.error.sentence))
        .when(Boolean(st.error.detail), (el) => el.child(div().text_size(11).text_color(C.label).child(st.error.detail))));
    } else if (st.diff) {
      if (st.cut) {
        body.push(div().id("git-diff-cut").flex_none().text_size(12.5).text_color(C.ink).whitespace_normal()
          .child("This diff is too large to show: Herdr returns at most 8 MB of output and the rest would be cut. Open the file or its changes in the terminal."));
      } else {
        if (st.headline) body.push(div().id("git-diff-headline").flex_none().text_size(12).text_color(C.label).whitespace_normal().child(st.headline));
        if (st.note) body.push(div().id("git-diff-note").flex_none().text_size(12.5).text_color(C.ink).whitespace_normal().child(st.note));
        if (st.filter) body.push(div().id("git-diff-filter").flex_none().text_size(12).text_color(C.label).whitespace_normal().child(filterNote(st.filter)));
      }
      if (!st.cut && rows.length) {
        const listEl = (() => {
          const listId = `git-diff-rows-${this.workerSlot}`;
          const items = list(listId, shown.length, (i) => `r${i}`, (i) => this.diffLine(shown[i], i));
          if (this.wrap) {
            return v_flex().flex_1().min_h(0).relative().child(items).child(Scrollbar.vertical(listId).absolute().inset_0());
          }
          const width = clamp((st.longest ?? 0) * 8 + 150, 420, 20000);
          return h_flex().flex_1().min_h(0).overflow_x_scroll()
            .child(v_flex().flex_none().h_full().min_h(0).w(width).relative()
              .child(items).child(Scrollbar.vertical(listId).absolute().inset_0()));
        })();
        body.push(v_flex().id("git-diff-body").flex_1().min_h(0).overflow_hidden()
          .when(this.wrap, (el) => el.child(listEl))
          .when(!this.wrap, (el) => el.child(listEl)));
        if (more > 0) {
          body.push(h_flex().id("git-diff-more-row").flex_none().justify_center().pt(4)
            .child(pill("git-diff-more", `Show more lines (${more} more)`, {
              bg: C.soft, fg: C.ink, height: 30, onClick: (_e, cx) => { this.linesLimit += LINES; this.notify(cx); },
            })));
        }
      }
    }
    return v_flex().id("git-changes").flex_1().min_h(0).gap(8).rounded(18).bg(C.surface).p(10)
      .child(head).child(tools)
      .when(body.length === 0, (el) => el.child(div().id("git-diff-empty").flex_none().text_size(12.5).text_color(C.label).child("No lines differ.")))
      .children(body);
  }

  /** One row of the diff. No handlers or state here: the virtual list rebuilds rows as it scrolls. */
  diffLine(row, at = null) {
    const cols = diffColours();
    if (!row) return div();
    if (row.kind === "hunk") {
      return div().id(at != null ? `git-line-h-${at}` : `git-line-${row.oldNo ?? "h"}`).w_full().px(8).py(4).bg(C.soft).text_color(C.label)
        .font_family(mono()).text_size(12).when(this.wrap, (el) => el.whitespace_normal()).when(!this.wrap, (el) => el.whitespace_nowrap())
        .child(row.text);
    }
    if (row.kind === "mark") {
      return div().w_full().px(8).py(2).text_color(C.label).font_family(mono()).text_size(11.5).whitespace_nowrap().child(row.text);
    }
    const add = row.kind === "add", del = row.kind === "del";
    const ground = add ? cols.addGround : del ? cols.delGround : null;
    const sign = add ? "+" : del ? "−" : " ";
    const signInk = add ? cols.addInk : del ? cols.delInk : C.label;
    const text = (() => {
      if (!row.words) {
        return div().font_family(mono()).text_size(12.5).text_color(C.ink).min_w(0)
          .when(this.wrap, (el) => el.whitespace_normal()).when(!this.wrap, (el) => el.whitespace_nowrap()).child(row.text || " ");
      }
      const mark = add ? cols.wordAddGround : cols.wordDelGround;
      const chunks = [];
      for (const seg of row.words) {
        // Split into words and the spaces after them, so a wrapped line breaks at spaces and never leaves
        // a changed segment hanging: every changed chunk keeps its own stronger ground.
        const pieces = String(seg.text).match(/\s+|\S+/gu) ?? [];
        for (const piece of pieces) {
          chunks.push(div().font_family(mono()).text_size(12.5).text_color(C.ink).whitespace_nowrap()
            .when(seg.changed, (el) => el.bg(mark).font_weight(700))
            .child(piece === " " ? "\u00A0" : piece));
        }
      }
      return h_flex().min_w(0).items_start().when(this.wrap, (el) => el.flex_wrap()).when(!this.wrap, (el) => el.flex_nowrap()).children(chunks);
    })();
    return h_flex().w_full().items_start().when(Boolean(ground), (el) => el.bg(ground))
      .child(div().w(14).flex_none().text_center().font_family(mono()).text_size(12).font_semibold().text_color(signInk).child(sign))
      .child(div().w(27).flex_none().text_right().font_family(mono()).text_size(11).text_color(C.label).child(row.oldNo != null ? String(row.oldNo) : ""))
      .child(div().w(27).flex_none().text_right().font_family(mono()).text_size(11).text_color(C.label).child(row.newNo != null ? String(row.newNo) : ""))
      .child(h_flex().flex_1().min_w(0).pl(8).pr(6).py(1).children([text]));
  }

  noRepoView() {
    const p = this.problem;
    const friendly = !p || p.kind === "none" || p.kind === "unknown";
    if (friendly) {
      const sentence = !p ? `Looking in ${this.workerLabel()}…`
        : p.kind === "unknown" ? `${this.workerLabel()} is not known yet.`
        : `No git repository in ${this.workerLabel()}.`;
      return v_flex().id("git-waiting").flex_1().min_h(0).rounded(18).bg(C.surface).items_center().justify_center().gap(8).p(16)
        .child(icon("git", 26, C.label))
        .child(div().id("git-problem").text_size(13).font_medium().text_color(C.ink).text_center().whitespace_normal().child(sentence));
    }
    const folder = p.folder ? shortFolder(p.folder, home()) : "";
    return v_flex().id("git-problem-view").flex_1().min_h(0).rounded(18).bg(C.surface).justify_center().gap(8).p(16)
      .child(icon("git", 26, C.label))
      .child(div().id("git-worker-problem").text_size(11.5).text_color(C.label).child(this.workerLabel()))
      .child(div().id("git-problem").text_size(13).font_medium().text_color(C.ink).text_center().whitespace_normal().child(p.sentence))
      .when(Boolean(folder), (el) => el.child(div().id("git-problem-folder").text_size(11.5).text_color(C.label).truncate().tooltip(p.folder).child(folder)))
      .when(Boolean(p.detail), (el) => el.child(v_flex().id("git-problem-more").gap(4).items_center()
        .child(pill("git-error-details", this.showDetails ? "Hide details" : "Details", {
          bg: C.soft, fg: C.ink, height: 28, onClick: (_e, cx) => { this.showDetails = !this.showDetails; this.notify(cx); },
        }))
        .when(this.showDetails, (e2) => e2.child(div().id("git-error-detail").max_w_full().text_size(11.5).text_color(C.label).whitespace_normal().child(p.detail)))));
  }

  render(cx) {
    if (checking()) {
      return v_flex().id("git-check").size_full().min_h(0).rounded(18).bg(C.surface).p(14)
        .child(div().text_size(12.5).text_color(C.label).child("Git panel"));
    }
    this.ensureWorker();
    this.maybeScan(cx);
    const body = [];
    if (!this.repo) body.push(this.noRepoView());
    else if (this.file) {
      body.push(this.compactHead());
      for (const c of this.writeCards()) body.push(c);
      body.push(this.changesView());
    } else {
      body.push(this.headCard());
      if (this.confirm) body.push(this.confirmCard());
      for (const c of this.writeCards()) body.push(c);
      body.push(this.tabs());
      if (this.tab === "branches") body.push(this.branchesView(cx));
      else if (this.tab === "stashes") body.push(this.stashesView(cx));
      else body.push(v_flex().id("git-browse").flex_1().min_h(0).gap(10)
        .child(this.graphArea())
        .when(Boolean(this.selected), (el) => el.child(this.detailCard())));
    }
    return v_flex().id("git-panel").size_full().min_h(0).gap(10).text_color(C.ink)
      .track_focus(this.focus).tab_index(0)
      .on_mouse_down("left", (_e, cx) => { this.focus.focus(); })
      .on_size_change(({ width, height }, cx) => {
        const was = this.wideRows();
        this.width = scriptPx(width); this.height = scriptPx(height);
        if (cx && this.wideRows() !== was) this.notify(cx);
      })
      .on_key_down((e, cx) => this.keyDown(e, cx))
      .on_window_mouse_move((e, cx) => this.dragMove(e, cx))
      .on_mouse_up("left", () => this.dragEnd())
      .children(body);
  }
}
