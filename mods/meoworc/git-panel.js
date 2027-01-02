// The Git panel's reading part: head card, tabs with counts, the commit graph with lanes, the detail card
// (commit or uncommitted) and its changed files, and one file's changes with hunks, word marks and a wide
// view. Nothing here writes or runs a git command of its own: git.js does the reading, git-model.js the
// parsing. Reading happens only while the panel is on show and the window is active, one scan at a time,
// following the folder with watchFolder and a slow poll.
import { PathBuilder, div, list } from "gpui-kit";
import { Scrollbar, h_flex, v_flex } from "gpui-base";
import { checking, focused, home, layout, panes, run, settings, spaces, watchFolder, window } from "herdr";
import { C, isDark, seriesOn } from "./palette.js";
import { faceColour, initialsFor } from "./initials.js";
import { shortFolder, stamp } from "./model.js";
import { ageWords, aheadBehind, countWord, diffHeadline, diffNote, diffRows, fileTotals, lanes, shortParent } from "./git-model.js";
import { commitCount, commitFiles, counts, fileDiff, log, probe, uncommittedFiles } from "./git.js";
import { findNode, icon, pill, stop } from "./ui.js";

export const PAGE = 40; // commits a page
export const LINES = 300; // diff rows shown at first; Show more adds this many
export const LANE_W = 12;
export const LANE_MAX = 5; // lanes drawn; more are capped so the title always has room
export const GRAPH_ROW = 54;
export const POLL_MS = 8000; // slow poll while the panel shows
export const DETAIL_MIN = 150;
export const DETAIL_MAX = 620;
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

export class GitPanel {
  constructor(cx) {
    this.focus = cx.focus_handle();
    this.closed = false;
    this.repo = null; this.machine = null; this.problem = null; this.showDetails = false;
    this.repos = []; this.chosenFolder = null; this.candsKey = null;
    this.commits = []; this.graph = []; this.laneWidth = 0; this.hasMore = false; this.moreLoading = false; this.moreError = "";
    this.commitCount = 0; this.counts = { branches: 0, stashes: 0 };
    this.uncommittedCount = 0;
    this.selected = null; this.detailToken = null; this.filesLoading = false; this.filesError = null;
    this.entries = []; this.stagedCount = 0; this.stagedFiles = []; this.unstagedFiles = []; this.untrackedTotal = 0;
    this.file = null; this.fileIndex = -1; this.fileCursor = 0; this.fileToken = null; this.fileState = null;
    this.linesLimit = LINES; this.wrap = true; this.wide = false;
    this.detailHeight = 270; this.drag = null; this.height = null;
    this.cursor = null; this.copied = null; this.loading = false;
    this.scanning = false; this.again = false; this.scannedAt = 0;
    this.watch = null; this.watchFor = null;
    if (checking()) return;
    cx.spawn((cx) => this.watchLoop(cx));
    cx.timer.every(1000, () => this.tick(cx));
  }

  close() { this.closed = true; this.stopWatch(); }

  /** The panel is on show and the window is active: only then is anything read. */
  shown() {
    if (checking()) return false;
    const w = window();
    if (w && (w.visible === false || w.active === false)) return false;
    const root = layout();
    const panel = findNode(root, "panel"), body = findNode(root, "panel-body");
    return panel !== null && panel.hidden !== true && body?.active === "git";
  }

  /** The folders the space could show: the focused pane's first, then the other panes of the space. */
  candidates() {
    const space = spaces().find((s) => s.active);
    const f = focused();
    const pane = (f?.pane ? panes().find((p) => p.pane === f.pane) : null) ?? panes().find((p) => p.focused) ?? null;
    const machine = f?.pane === null && f?.terminal?.includes("/") ? f.terminal.split("/")[0] : space?.machine ?? null;
    const first = pane?.cwd ?? (f && !pane && !f.pane ? f.cwd : null) ?? space?.folder ?? null;
    if (!first) return [];
    const out = [{ folder: first, machine, focused: true }];
    for (const p of panes()) {
      if (!p.cwd) continue;
      if (space?.tabs && !space.tabs.some((t) => t.id === p.tab)) continue;
      if (!out.some((c) => c.folder === p.cwd && c.machine === machine)) out.push({ folder: p.cwd, machine, focused: false });
    }
    return out;
  }

  tick(cx) {
    if (this.closed) return;
    if (!this.shown()) { this.stopWatch(); return; }
    const cands = this.candidates();
    const key = JSON.stringify(cands);
    if (key !== this.candsKey || (!this.repo && !this.problem)) { anyway(cx, (c) => this.scan(c)); return; }
    const every = this.problem ? POLL_MS * 4 : POLL_MS;
    if (!this.scanning && Date.now() - this.scannedAt >= every) anyway(cx, (c) => this.scan(c));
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
    this.file = null; this.fileIndex = -1; this.fileCursor = 0; this.fileToken = null; this.fileState = null;
    this.cursor = null; this.copied = null; this.drag = null;
  }

  /** Reads the repository (and the space's other repositories for the chooser). One scan at a time. */
  async scan(cx, { force = false } = {}) {
    if (this.closed) return;
    if (this.scanning) { this.again = true; return; }
    this.scanning = true;
    try {
      const cands = this.candidates();
      const key = JSON.stringify(cands);
      const fresh = force || key !== this.candsKey || !this.repos.length;
      let pick = null;
      if (fresh) {
        this.candsKey = key;
        const seen = new Set(), list = [];
        for (const c of cands) { const k = `${c.machine ?? ""}|${c.folder}`; if (!seen.has(k)) { seen.add(k); list.push(c); } }
        const probed = await Promise.all(list.slice(0, 6).map(async (c) => ({ ...c, probe: await probe(c.folder, { on: c.machine }) })));
        this.repos = probed.filter((x) => x.probe.ok).map((x) => ({ folder: x.probe.folder, machine: x.machine, probe: x.probe }));
        if (!this.repos.length) {
          const fail = probed.find((x) => x.focused) ?? probed[0];
          const before = this.repo?.folder ?? null;
          this.repo = null; this.machine = null; this.loading = false;
          this.commits = []; this.graph = []; this.laneWidth = 0; this.hasMore = false; this.moreError = "";
          this.commitCount = 0; this.counts = { branches: 0, stashes: 0 }; this.uncommittedCount = 0;
          if (before !== null) this.resetSelection();
          this.problem = fail
            ? { sentence: fail.probe.sentence, detail: fail.probe.detail ?? "", kind: fail.probe.kind ?? "none", folder: fail.folder }
            : { sentence: "No folder is open in this space.", detail: "", kind: "nofolder", folder: "" };
          this.scannedAt = Date.now();
          return;
        }
        pick = this.repos.find((r) => r.folder === this.chosenFolder) ?? this.repos[0];
      } else {
        pick = this.repos.find((r) => r.folder === this.chosenFolder) ?? this.repos[0];
        if (!pick) { this.repos = []; this.candsKey = null; return this.scan(cx, { force: true }); }
        const p = await probe(pick.folder, { on: pick.machine });
        if (!p.ok) {
          this.repo = null; this.machine = pick.machine;
          this.problem = { sentence: p.sentence, detail: p.detail ?? "", kind: p.kind, folder: pick.folder };
          this.scannedAt = Date.now();
          return;
        }
        pick = { ...pick, probe: p };
        const at = this.repos.findIndex((r) => r.folder === pick.folder);
        if (at >= 0) this.repos[at] = pick;
      }
      const before = this.repo?.folder ?? null;
      this.repo = pick.probe; this.machine = pick.machine; this.chosenFolder = pick.folder; this.problem = null;
      if (before !== null && before !== pick.folder) this.resetSelection();
      this.uncommittedCount = pick.probe.entries?.length ?? 0;
      await this.load(cx);
      this.scannedAt = Date.now();
    } catch (e) {
      this.problem = { sentence: "The repository could not be read. Try again in a moment.", detail: String(e?.message ?? e), kind: "git", folder: this.repo?.folder ?? "" };
    } finally {
      this.scanning = false;
      if (!this.closed) cx.notify();
      if (this.again) { this.again = false; if (!this.closed) this.scan(cx).catch(() => {}); }
    }
  }

  /** The first page of commits, the counts and the uncommitted count of the repository just read. */
  async load(cx) {
    const repo = this.repo;
    if (!repo) return;
    const on = this.machine, folder = repo.folder;
    this.loading = true;
    const [page, total, tabs] = await Promise.all([
      log(folder, { skip: 0, count: PAGE, remotes: repo.remotes, on }),
      commitCount(folder, { on }),
      counts(folder, { on }),
    ]);
    this.loading = false;
    if (this.repo?.folder !== folder || this.machine !== on) return;
    if (!page.ok) {
      this.problem = { sentence: page.sentence, detail: page.detail ?? "", kind: page.kind, folder };
      this.commits = []; this.graph = []; this.laneWidth = 0; this.hasMore = false;
      return;
    }
    this.commits = page.commits; this.hasMore = page.more; this.moreError = "";
    const g = lanes(page.commits);
    this.graph = g.rows; this.laneWidth = g.width;
    this.commitCount = total; this.counts = tabs;
    this.uncommittedCount = repo.entries?.length ?? 0;
    cx.notify();
  }

  /** The chooser picked another repository or worktree of the space. */
  async pickRepo(folder, cx) {
    if (this.chosenFolder === folder) return;
    this.chosenFolder = folder;
    this.resetSelection();
    await this.scan(cx);
  }

  async loadMore(cx) {
    if (this.moreLoading || !this.hasMore || !this.repo) return;
    const repo = this.repo, on = this.machine, skip = this.commits.length;
    this.moreLoading = true; this.moreError = ""; cx.notify();
    const page = await log(repo.folder, { skip, count: PAGE, remotes: repo.remotes, on });
    this.moreLoading = false;
    if (this.repo?.folder !== repo.folder || this.machine !== on) return;
    if (!page.ok) { this.moreError = page.sentence; cx.notify(); return; }
    this.commits = [...this.commits, ...page.commits];
    this.hasMore = page.more;
    const g = lanes(this.commits);
    this.graph = g.rows; this.laneWidth = g.width;
    cx.notify();
  }

  async openUncommitted(cx) {
    if (!this.repo || this.repo.bare || this.uncommittedCount === 0) return;
    const token = {}; this.detailToken = token;
    this.selected = { kind: "uncommitted" }; this.cursor = 0;
    this.file = null; this.fileState = null; this.fileIndex = -1; this.fileCursor = 0;
    this.entries = []; this.stagedFiles = []; this.unstagedFiles = []; this.stagedCount = 0;
    this.filesLoading = true; this.filesError = null; this.copied = null;
    cx.notify();
    const res = await uncommittedFiles(this.repo.folder, null, { on: this.machine });
    if (this.detailToken !== token) return;
    this.filesLoading = false;
    if (!res.ok) { this.filesError = { sentence: res.sentence, detail: res.detail ?? "" }; cx.notify(); return; }
    this.stagedFiles = res.staged; this.unstagedFiles = res.unstaged; this.untrackedTotal = res.untrackedTotal;
    this.stagedCount = res.staged.length;
    const entries = [];
    for (const f of res.staged) entries.push({ file: f, staged: true, untracked: false, key: `s:${f.path}` });
    for (const f of res.unstaged) entries.push({ file: f, staged: false, untracked: Boolean(f.untracked), key: `u:${f.path}` });
    this.entries = entries;
    cx.notify();
  }

  async openCommit(row, cx) {
    const c = row?.commit;
    if (!c || !this.repo) return;
    const token = {}; this.detailToken = token;
    this.selected = { kind: "commit", hash: c.hash, commit: c, parents: c.parents };
    const at = this.graph.findIndex((r) => r.commit.hash === c.hash);
    if (at >= 0) this.cursor = at + 1;
    this.file = null; this.fileState = null; this.fileIndex = -1; this.fileCursor = 0;
    this.entries = []; this.filesLoading = true; this.filesError = null; this.copied = null;
    cx.notify();
    const res = await commitFiles(this.repo.folder, c.hash, { parents: c.parents, on: this.machine });
    if (this.detailToken !== token) return;
    this.filesLoading = false;
    if (!res.ok) { this.filesError = { sentence: res.sentence, detail: res.detail ?? "" }; cx.notify(); return; }
    const base = c.parents.length > 1 ? c.parents[0] : null;
    this.entries = res.files.map((f) => ({ file: f, staged: false, untracked: false, key: f.path, commit: c.hash, base }));
    cx.notify();
  }

  async openFileAt(i, cx) {
    const entry = this.entries[i], sel = this.selected, repo = this.repo;
    if (!entry || !sel || !repo) return;
    this.fileIndex = i; this.file = entry.file; this.linesLimit = LINES;
    this.fileState = { loading: true };
    const token = {}; this.fileToken = token;
    cx.notify();
    const target = sel.kind === "commit"
      ? { commit: sel.hash, base: entry.base, path: entry.file.path, origPath: entry.file.origPath }
      : { staged: Boolean(entry.staged), untracked: Boolean(entry.untracked), path: entry.file.path, origPath: entry.file.origPath };
    const res = await fileDiff(repo.folder, target, { on: this.machine });
    if (this.fileToken !== token) return;
    if (!res.ok) { this.fileState = { loading: false, error: { sentence: res.sentence, detail: res.detail ?? "" } }; cx.notify(); return; }
    const parsed = res.diff;
    const rows = diffRows(parsed).rows;
    const longest = parsed.hunks.reduce((m, h) => h.lines.reduce((n, l) => Math.max(n, (l.text ?? "").length), m), 0);
    this.fileState = {
      loading: false, diff: parsed, rows, longest,
      note: diffNote(parsed, entry.file), headline: diffHeadline(parsed, entry.file),
    };
    cx.notify();
  }

  backToFiles(cx) {
    this.fileCursor = Math.max(0, this.fileIndex);
    this.file = null; this.fileState = null; this.fileToken = null;
    cx.notify();
  }

  toggleWide(cx) {
    this.wide = !this.wide;
    run("layout.resize", { id: "panel", px: this.wide ? 760 : 368 });
    cx.notify();
  }

  detailMax() {
    const h = this.height ?? 700;
    return clamp(h - 210, DETAIL_MIN + 20, DETAIL_MAX);
  }

  dragStart(e, cx) {
    cx.stop_propagation();
    this.focus.focus();
    this.drag = { y: e.position?.y ?? 0, h: this.detailHeight };
  }

  dragMove(e, cx) {
    if (!this.drag) return;
    const y = e.position?.y ?? this.drag.y;
    this.detailHeight = clamp(this.drag.h + (this.drag.y - y), DETAIL_MIN, this.detailMax());
    cx.notify();
  }

  dragEnd() { this.drag = null; }

  keyDown(e, cx) {
    const k = String(e.key ?? "").toLowerCase();
    const enter = k === "enter" || k === "space" || k === " ";
    if (k === "escape") {
      if (this.file) { this.backToFiles(cx); cx.stop_propagation(); return; }
      if (this.selected) { this.selected = null; this.detailToken = null; this.entries = []; this.fileCursor = 0; cx.notify(); cx.stop_propagation(); return; }
      return;
    }
    if (this.file) {
      if (LEFT.includes(k) && this.fileIndex > 0) { anyway(cx, (c) => this.openFileAt(this.fileIndex - 1, c)); cx.stop_propagation(); }
      else if (RIGHT.includes(k) && this.fileIndex >= 0 && this.fileIndex < this.entries.length - 1) { anyway(cx, (c) => this.openFileAt(this.fileIndex + 1, c)); cx.stop_propagation(); }
      return;
    }
    if (this.selected) {
      if (UP.includes(k) && this.entries.length) { this.fileCursor = clamp(this.fileCursor - 1, 0, this.entries.length - 1); cx.notify(); cx.stop_propagation(); }
      else if (DOWN.includes(k) && this.entries.length) { this.fileCursor = clamp(this.fileCursor + 1, 0, this.entries.length - 1); cx.notify(); cx.stop_propagation(); }
      else if (enter && this.entries[this.fileCursor]) { anyway(cx, (c) => this.openFileAt(this.fileCursor, c)); cx.stop_propagation(); }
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
      this.cursor = next; cx.notify(); cx.stop_propagation();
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

  roundButton(id, label, glyph, onClick, { disabled = false } = {}) {
    const usable = typeof onClick === "function" && !disabled;
    return h_flex().id(id).size(28).flex_none().items_center().justify_center().rounded_full().bg(C.soft)
      .accessibility_label(label).tooltip(label)
      .when(usable, (el) => el.cursor_pointer().hover((s) => s.bg(C.line)).on_mouse_down("left", stop).on_click(onClick))
      .when(!usable, (el) => el.opacity(0.45))
      .child(icon(glyph, 14, C.ink));
  }

  headCard() {
    const r = this.repo, now = Date.now();
    const ab = aheadBehind(r.ahead, r.behind);
    const fetch = r.fetchAt ? `Fetched ${ageWords(r.fetchAt, now)}` : r.remote ? "Not fetched yet" : "No remote";
    const states = [];
    if (r.state.merge) states.push("Merging");
    if (r.state.rebase) states.push("Rebasing");
    if (r.state.cherryPick) states.push("Cherry-pick");
    if (r.state.revert) states.push("Revert");
    const branch = r.branch
      ? h_flex().id("git-branch").h(21).px(8).flex_none().max_w(200).gap(4).items_center().rounded_full().bg(C.main).text_color(C.mainInk)
          .text_size(11.5).font_semibold().tooltip(r.branch).child(icon("branch", 12, C.mainInk)).child(div().min_w(0).truncate().child(r.branch))
      : h_flex().id("git-branch").h(21).px(8).flex_none().gap(4).items_center().rounded_full().bg(C.second).text_color(C.secondInk)
          .text_size(11.5).font_semibold().child(`Detached at ${r.headShort ?? "HEAD"}`);
    return v_flex().id("git-head").flex_none().gap(6).rounded(14).bg(C.soft).p(12)
      .child(h_flex().flex_none().gap(8).items_center()
        .child(icon("git", 18, C.ink))
        .child(v_flex().flex_1().min_w(0).gap(1)
          .child(div().id("git-repo-name").truncate().text_size(17).font_semibold().text_color(C.ink).child(r.repoName || "Repository"))
          .child(div().id("git-repo-folder").truncate().text_size(11.5).text_color(C.label).tooltip(r.folder).child(shortFolder(r.folder, home()))))
        .when(r.bare, (el) => el.child(this.chip("git-bare", "Bare"))))
      .child(h_flex().id("git-branch-row").flex_none().flex_wrap().gap(5).items_center()
        .child(branch)
        .when(Boolean(ab), (el) => el.child(this.chip("git-ahead-behind", ab)))
        .when(r.upstreamGone, (el) => el.child(this.chip("git-upstream-gone", "Upstream gone")))
        .when(r.worktree, (el) => el.child(this.chip("git-worktree", "Worktree")))
        .when(r.shallow, (el) => el.child(this.chip("git-shallow", "Shallow clone")))
        .when(r.empty, (el) => el.child(this.chip("git-empty-chip", "No commits yet")))
        .children(states.map((s, i) => this.chip(`git-state-${i}`, s, { bg: C.main, fg: C.mainInk }))))
      .child(h_flex().id("git-fetch-row").flex_none().gap(5).items_center()
        .child(icon("refresh", 12, C.label))
        .child(div().id("git-fetch-at").flex_1().min_w(0).truncate().text_size(11.5).text_color(C.label)
          .when(Boolean(r.fetchAt), (el) => el.tooltip(stamp(r.fetchAt, now))).child(fetch)))
      .when(this.repos.length > 1, (el) => el.child(h_flex().id("git-repo-chooser").flex_none().flex_wrap().gap(5).items_center()
        .child(div().text_size(11.5).text_color(C.label).child("Repositories here"))
        .children(this.repos.map((repo, i) => pill(`git-repo-choice-${i}`, repo.probe.repoName || repo.folder, {
          bg: repo.folder === this.chosenFolder ? C.charcoal : C.card,
          fg: repo.folder === this.chosenFolder ? C.card : C.ink,
          height: 28, onClick: (_e, cx) => { anyway(cx, (c) => this.pickRepo(repo.folder, c)); },
        })))));
  }

  tabs() {
    const tab = (id, label, n, active, ready, words) => h_flex().id(id).h(30).px(10).flex_none().gap(6).items_center().rounded_full()
      .bg(active ? C.charcoal : C.soft).text_color(active ? C.card : C.ink).text_size(12.5).font_medium()
      .accessibility_label(ready ? words : `${words}, not in this step`).when(!ready, (el) => el.tooltip(`${label} come in the next step.`))
      .child(label)
      .child(h_flex().h(17).min_w(17).px(5).flex_none().items_center().justify_center().rounded_full().bg(active ? C.card : C.card)
        .text_color(active ? C.charcoal : C.ink).text_size(10.5).font_semibold().child(String(n)));
    return h_flex().id("git-tabs").flex_none().gap(6).items_center()
      .child(tab("git-tab-graph", "Graph", this.commitCount, true, true, `Graph, ${countWord(this.commitCount, "commit")}`))
      .child(tab("git-tab-branches", "Branches", this.counts.branches, false, false, `Branches, ${this.counts.branches}`))
      .child(tab("git-tab-stashes", "Stashes", this.counts.stashes, false, false, `Stashes, ${this.counts.stashes}`));
  }

  avatar(c) {
    const name = c.author || "Unknown author";
    const { bg, ink } = faceColour(name);
    return h_flex().size(24).flex_none().items_center().justify_center().rounded_full().bg(bg).text_color(ink)
      .text_size(10).font_semibold().tooltip(name).accessibility_label(name).child(initialsFor(c.author || "", name));
  }

  /** The lane graph of one row, painted with paths: straight lines, merge curves, and the node (a ring at HEAD). */
  laneGraph(row, isHead) {
    const H = GRAPH_ROW;
    const shown = (lane) => Math.min(Math.max(lane, 0), LANE_MAX - 1);
    const x = (lane) => 5 + shown(lane) * LANE_W + LANE_W / 2;
    const width = Math.min(Math.max(row.width, 1), LANE_MAX) * LANE_W + 10;
    const paths = [];
    const paint = (builder, colour) => {
      const p = globalThis.window?.paint_path;
      if (typeof p !== "function") return;
      const el = p(builder.build(), colour);
      if (el) paths.push(el);
    };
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
    return div().id("git-lanes").relative().w(width).h(H).flex_none()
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
    return shown.slice(0, 4);
  }

  labelChip(l, i) {
    const [bg, fg] = l.kind === "tag" ? [C.second, C.secondInk]
      : l.kind === "head" ? [C.main, C.mainInk]
      : l.kind === "branch" && l.head ? [C.main, C.mainInk]
      : l.kind === "remote" ? [C.card, C.label]
      : [C.card, C.ink];
    return h_flex().id(`git-label-${i}`).h(18).px(6).flex_none().items_center().rounded_full().bg(bg).text_color(fg)
      .text_size(10.5).font_semibold().child(l.name);
  }

  uncommittedRow() {
    const n = this.uncommittedCount, now = Date.now();
    const selected = this.selected?.kind === "uncommitted" && !this.file;
    const cursor = !this.selected && this.cursor === 0 && n > 0;
    const H = GRAPH_ROW;
    const x0 = 5 + LANE_W / 2;
    const dashed = typeof globalThis.window?.paint_path === "function"
      ? globalThis.window.paint_path(PathBuilder.stroke(2).dash_array([3, 3]).move_to(x0, 0).line_to(x0, H).build(), laneColour(0))
      : null;
    const lanes = div().relative().w(LANE_W + 10).h(H).flex_none().when(Boolean(dashed), (el) => el.child(dashed))
      .child(div().absolute().left(x0 - 5).top(H / 2 - 5).size(10).rounded_full().border(2).border_color(C.label).bg(C.surface));
    const label = n > 0 ? `Uncommitted changes · ${n}` : "No uncommitted changes";
    return h_flex().id("git-uncommitted").h(H).flex_none().gap(6).items_center().rounded(10).px(4)
      .when(selected, (el) => el.bg(C.soft)).when(cursor, (el) => el.border(1).border_color(C.ink))
      .when(n > 0, (el) => el.cursor_pointer().on_mouse_down("left", stop).on_click((_e, cx) => { this.focus.focus(); this.cursor = 0; anyway(cx, (c) => this.openUncommitted(c)); }))
      .accessibility_label(n > 0 ? `Uncommitted changes, ${countWord(n, "file")}` : "No uncommitted changes")
      .child(lanes)
      .child(div().flex_1().min_w(0).truncate().text_size(13).when(n > 0, (el) => el.font_medium()).text_color(n > 0 ? C.ink : C.label).child(label))
      .when(n > 0 && this.repo && !this.repo.bare, (el) => el.child(pill("git-open-changes-row", "Changes", {
        bg: C.card, fg: C.ink, height: 28, onClick: (_e, cx) => { cx.stop_propagation(); this.openChangesPanel(); },
      })));
  }

  openChangesPanel() {
    run("layout.select", { stack: "panel-body", child: "changes" });
    run("layout.show", { id: "panel" });
  }

  commitRow(row, i) {
    const c = row.commit, now = Date.now();
    const selected = this.selected?.kind === "commit" && this.selected.hash === c.hash && !this.file;
    const cursor = !this.selected && this.cursor === i + 1;
    const isHead = Boolean(this.repo?.headShort) && c.hash.startsWith(this.repo.headShort);
    const labels = this.labelsOf(c);
    const when = ageWords(c.time, now);
    const labelText = `${c.subject || "(no subject)"}, by ${c.author || "unknown"}, ${when}${labels.length ? `, ${labels.map((l) => l.name).join(", ")}` : ""}`;
    return h_flex().id(`git-row-${i}`).h(GRAPH_ROW).flex_none().gap(6).items_center().rounded(10).px(4)
      .when(selected, (el) => el.bg(C.soft)).when(cursor, (el) => el.border(1).border_color(C.ink))
      .cursor_pointer().on_mouse_down("left", stop)
      .on_click((_e, cx) => { this.focus.focus(); this.cursor = i + 1; anyway(cx, (c) => this.openCommit(row, c)); })
      .accessibility_label(labelText)
      .child(this.laneGraph(row, isHead))
      .child(this.avatar(c))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .when(labels.length > 0, (el) => el.child(h_flex().id("git-labels").flex_none().gap(4).items_center().overflow_hidden()
          .children(labels.map((l, k) => this.labelChip(l, k)))))
        .child(div().id(`git-title-${i}`).w_full().truncate().text_size(13).font_medium().text_color(C.ink).child(c.subject || "(no subject)"))
        .child(h_flex().flex_none().gap(5).items_center().min_w(0)
          .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(C.label).child(c.author || "Unknown"))
          .child(div().flex_none().text_size(11).text_color(C.label).tooltip(stamp(c.time, now)).child(when))));
  }

  graphArea() {
    if (this.loading && !this.commits.length) {
      return v_flex().id("git-graph").flex_1().min_h(0).items_center().justify_center()
        .child(div().text_size(12.5).text_color(C.label).child("Reading the commits…"));
    }
    const empty = !this.commits.length;
    return v_flex().id("git-graph").flex_1().min_h(0).overflow_y_scrollbar().mode("hover")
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
      .when(Boolean(this.moreError), (el) => el.child(div().text_size(11.5).text_color(C.label).px(6).py(4).child(this.moreError)));
  }

  detailCard() {
    const h = clamp(this.detailHeight, DETAIL_MIN, this.detailMax());
    return v_flex().id("git-detail").flex_none().h(h).rounded(14).border(1).border_color(C.line).bg(C.card).overflow_hidden()
      .child(h_flex().id("git-detail-grip").h(10).flex_none().w_full().justify_center().items_center().cursor_row_resize().accessibility_label("Drag to resize the detail card")
        .on_mouse_down("left", (e, cx) => this.dragStart(e, cx))
        .child(div().w(36).h(3).rounded_full().bg(C.line)))
      .child(v_flex().id("git-detail-body").flex_1().min_h(0).gap(8).px(12).pb(10).overflow_y_scrollbar().mode("hover")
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
      out.push(h_flex().id("git-detail-id-row").flex_none().gap(6).items_center()
        .child(div().id("git-detail-id").flex_none().font_family(mono()).text_size(12).text_color(C.ink).child(c.short))
        .child(pill("git-copy-id", this.copied === c.hash ? "Copied" : "Copy", {
          bg: C.soft, fg: C.ink, height: 26,
          onClick: (_e, cx) => { cx.write_to_clipboard(c.hash); this.copied = c.hash; cx.notify(); },
        })));
      out.push(div().id("git-detail-meta").flex_none().text_size(11.5).text_color(C.label).whitespace_normal()
        .child(`${c.author || "Unknown author"}${c.email ? ` <${c.email}>` : ""} · ${stamp(c.time, now)} (${ageWords(c.time, now)})`));
      if (c.parents?.length) {
        out.push(div().id("git-detail-parents").flex_none().font_family(mono()).text_size(11).text_color(C.label).whitespace_normal()
          .tooltip(c.parents.join("\n")).child(`Parents · ${c.parents.map(shortParent).join(", ")}`));
      }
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
        .child(`Staged: ${countWord(r.staged ?? 0, "file")} · Not staged: ${countWord(notStaged, "file")}${r.conflicted ? ` · Conflicts: ${r.conflicted}` : ""}`))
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
    return h_flex().id(`git-file-${i}`).flex_none().gap(8).items_center().px(6).py(5).rounded(8).min_w(0)
      .when(cursor, (el) => el.bg(C.soft))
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

  changesView() {
    const f = this.file, st = this.fileState ?? {}, d = st.diff;
    const cols = diffColours();
    const totals = d ? { added: d.added, removed: d.removed } : { added: f.added ?? 0, removed: f.removed ?? 0 };
    const rows = st.rows ?? [];
    const shown = rows.slice(0, this.linesLimit);
    const more = Math.max(0, rows.length - shown.length);
    const entry = this.entries[this.fileIndex];
    const head = h_flex().id("git-file-head").flex_none().gap(6).items_center()
      .child(this.roundButton("git-back", "Back to the changed files", "back", (_e, cx) => this.backToFiles(cx)))
      .child(v_flex().flex_1().min_w(0).gap(0)
        .child(div().id("git-file-title").truncate().text_size(13.5).font_semibold().text_color(C.ink).child(f.name))
        .when(Boolean(f.folder), (el) => el.child(div().id("git-file-folder").truncate().text_size(11).text_color(C.label).child(f.folder))))
      .child(this.roundButton("git-prev-file", "Previous file", "back", this.fileIndex > 0 ? (_e, cx) => anyway(cx, (c) => this.openFileAt(this.fileIndex - 1, c)) : undefined, { disabled: this.fileIndex <= 0 }))
      .child(this.roundButton("git-next-file", "Next file", "forward", this.fileIndex >= 0 && this.fileIndex < this.entries.length - 1 ? (_e, cx) => anyway(cx, (c) => this.openFileAt(this.fileIndex + 1, c)) : undefined, { disabled: this.fileIndex >= this.entries.length - 1 }));
    const tools = h_flex().id("git-file-tools").flex_none().flex_wrap().gap(6).items_center()
      .child(this.chip("git-file-kind", f.word, { bg: C.soft, fg: C.ink }))
      .when(!f.binary && totals.added > 0, (el) => el.child(div().id("git-diff-add").text_size(12).font_medium().text_color(cols.addInk).child(`+${totals.added}`)))
      .when(!f.binary && totals.removed > 0, (el) => el.child(div().id("git-diff-remove").text_size(12).font_medium().text_color(cols.delInk).child(`−${totals.removed}`)))
      .when(f.binary, (el) => el.child(div().id("git-diff-binary").text_size(12).text_color(C.label).child("binary")))
      .when(Boolean(entry?.untracked), (el) => el.child(this.chip("git-file-untracked", "Untracked", { bg: C.soft, fg: C.ink })))
      .when(Boolean(entry?.staged), (el) => el.child(this.chip("git-file-staged", "Staged", { bg: C.soft, fg: C.ink })))
      .child(h_flex().flex_1())
      .child(pill("git-wide-panel", this.wide ? "Narrow" : "Widen", { bg: C.soft, fg: C.ink, height: 28, onClick: (_e, cx) => this.toggleWide(cx) }))
      .child(pill("git-wrap", this.wrap ? "Scroll lines" : "Wrap lines", { bg: C.soft, fg: C.ink, height: 28, onClick: (_e, cx) => { this.wrap = !this.wrap; cx.notify(); } }));
    const body = [];
    if (st.loading) {
      body.push(div().id("git-diff-loading").flex_none().text_size(12.5).text_color(C.label).child("Reading the changes…"));
    } else if (st.error) {
      body.push(v_flex().id("git-diff-error").flex_none().gap(4)
        .child(div().text_size(12.5).text_color(C.ink).child(st.error.sentence))
        .when(Boolean(st.error.detail), (el) => el.child(div().text_size(11).text_color(C.label).child(st.error.detail))));
    } else if (st.diff) {
      if (st.headline) body.push(div().id("git-diff-headline").flex_none().text_size(12).text_color(C.label).whitespace_normal().child(st.headline));
      if (st.note) body.push(div().id("git-diff-note").flex_none().text_size(12.5).text_color(C.ink).whitespace_normal().child(st.note));
      if (rows.length) {
        const listEl = (() => {
          const items = list("git-diff-rows", shown.length, (i) => `r${i}`, (i) => this.diffLine(shown[i]));
          if (this.wrap) {
            return v_flex().flex_1().min_h(0).relative().child(items).child(Scrollbar.vertical("git-diff-rows").absolute().inset_0());
          }
          const width = clamp((st.longest ?? 0) * 8 + 150, 420, 20000);
          return h_flex().flex_1().min_h(0).overflow_x_scroll()
            .child(v_flex().flex_none().h_full().min_h(0).w(width).relative()
              .child(items).child(Scrollbar.vertical("git-diff-rows").absolute().inset_0()));
        })();
        body.push(v_flex().id("git-diff-body").flex_1().min_h(0).overflow_hidden()
          .when(this.wrap, (el) => el.child(listEl))
          .when(!this.wrap, (el) => el.child(listEl)));
        if (more > 0) {
          body.push(h_flex().id("git-diff-more-row").flex_none().justify_center().pt(4)
            .child(pill("git-diff-more", `Show more lines (${more} more)`, {
              bg: C.soft, fg: C.ink, height: 30, onClick: (_e, cx) => { this.linesLimit += LINES; cx.notify(); },
            })));
        }
      }
    }
    return v_flex().id("git-changes").flex_1().min_h(0).gap(8)
      .child(head).child(tools)
      .when(body.length === 0, (el) => el.child(div().id("git-diff-empty").flex_none().text_size(12.5).text_color(C.label).child("No lines differ.")))
      .children(body);
  }

  /** One row of the diff. No handlers or state here: the virtual list rebuilds rows as it scrolls. */
  diffLine(row) {
    const cols = diffColours();
    if (!row) return div();
    if (row.kind === "hunk") {
      return div().id(`git-line-${row.oldNo ?? "h"}`).w_full().px(8).py(4).bg(C.soft).text_color(C.label)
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
    if (!p) {
      return v_flex().id("git-waiting").flex_1().min_h(0).items_center().justify_center().gap(8).p(16)
        .child(icon("git", 28, C.label))
        .child(div().id("git-waiting-text").text_size(12.5).text_color(C.label).text_center().child("Looking for a repository in the focused pane…"));
    }
    const folder = p.folder ? shortFolder(p.folder, home()) : "";
    return v_flex().id("git-problem-view").flex_1().min_h(0).justify_center().gap(8).p(16)
      .child(icon("git", 28, C.label))
      .child(div().id("git-problem").text_size(13).font_medium().text_color(C.ink).text_center().whitespace_normal().child(p.sentence))
      .when(Boolean(folder), (el) => el.child(div().id("git-problem-folder").text_size(11.5).text_color(C.label).truncate().tooltip(p.folder).child(folder)))
      .when(Boolean(p.detail), (el) => el.child(v_flex().id("git-problem-more").gap(4).items_center()
        .child(pill("git-error-details", this.showDetails ? "Hide details" : "Details", {
          bg: C.soft, fg: C.ink, height: 28, onClick: (_e, cx) => { this.showDetails = !this.showDetails; cx.notify(); },
        }))
        .when(this.showDetails, (e2) => e2.child(div().id("git-error-detail").max_w_full().text_size(11.5).text_color(C.label).whitespace_normal().child(p.detail)))));
  }

  render(cx) {
    if (checking()) {
      return v_flex().id("git-check").size_full().min_h(0).rounded(16).bg(C.surface).p(14)
        .child(div().text_size(12.5).text_color(C.label).child("Git panel"));
    }
    const body = [];
    if (!this.repo) body.push(this.noRepoView());
    else {
      body.push(this.headCard());
      if (this.file) body.push(this.changesView());
      else {
        body.push(this.tabs());
        body.push(v_flex().id("git-browse").flex_1().min_h(0).gap(10)
          .child(this.graphArea())
          .when(Boolean(this.selected), (el) => el.child(this.detailCard())));
      }
    }
    return v_flex().id("git-panel").size_full().min_h(0).rounded(16).bg(C.surface).text_color(C.ink).overflow_hidden()
      .track_focus(this.focus).tab_index(0)
      .on_mouse_down("left", (_e, cx) => { this.focus.focus(); })
      .on_size_change(({ height }) => { this.height = height; })
      .on_key_down((e, cx) => this.keyDown(e, cx))
      .on_window_mouse_move((e, cx) => this.dragMove(e, cx))
      .on_mouse_up("left", () => this.dragEnd())
      .child(v_flex().id("git-inner").flex_1().min_h(0).gap(10).p(12).children(body));
  }
}
