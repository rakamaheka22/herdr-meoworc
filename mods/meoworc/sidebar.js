import { div, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { checking, openOverlay, run, setShared, settings, shared, spaces, window } from "herdr";
import { applyLook, LOOK_ERROR, darkPages, setDarkPages } from "./look.js";
import { C, contrast, inkOnChrome, originalLook, quietInkOn, seriesOn } from "./palette.js";
import { counts, foldedIds, spaceCounts, visibleRows, withoutLead } from "./model.js";
import { inboxWaiting } from "./board-todo-model.js";
import { coordinator, openCoordinator } from "./coordinator.js";
import { Cards } from "./harness.js";
import { github } from "./github.js";
import { readWaiting, WAITING } from "./github-model.js";
import { newTickets, ticketNews } from "./jira.js";
import { Commits, crewRows, everyone, facts, openWorker } from "./crew.js";
import { Progress } from "./progress.js";
import { mentions, messages } from "./slack.js";
import { jiraOn, slackOn } from "./services.js";
import { LEAD, PAGES } from "./names.js";
import { openSetup } from "./setup.js";
import { coordinatorPicture, face, photoOf } from "./avatar.js";
import { APPEARANCE_HEIGHT, APPEARANCE_SAFE_HEIGHT, APPEARANCE_WIDTH, APPEARANCE_SAFE_WIDTH, windowWidthNow } from "./appearance.js";
import { photoSignature, Redraws } from "./photos.js";
import { icon, newWorker, page, pill, programIcon, progressMark, showPage, STATUS, statusBadge, stop, lined } from "./ui.js";
import { SharedView, sharedFeed } from "./shared-feed.js";
import { liveAgents, usageFeed } from "./usage.js";
import { sessionTokens, sessionWords, tokens } from "./stats-model.js";

const FACE = 48;
const FOLDED = "meoworc.folded"; // space ids folded in the sidebar, kept across restarts

/** The person can hide it, so nothing else may depend on it: see watch.js. */
export class Sidebar {
  constructor(cx) {
    this.commits = new Commits(cx);
    this.progress = new Progress(cx);
    this.cards = new Cards(cx);
    // The lists are shared with the pages and the Board's cards, so each is loaded once.
    this.reviews = new SharedView(cx, sharedFeed("waiting", github(() => WAITING, readWaiting)));
    this.tickets = new SharedView(cx, sharedFeed("tickets", ticketNews), { service: () => jiraOn() });
    this.slack = new SharedView(cx, sharedFeed("slack", messages), { service: () => slackOn() });
    // The one counted-usage feed the Board, Statistics and the worker panel share too. The sidebar is always
    // visible, so its view asks only while some agent runs (nothing to show otherwise; no Python run on an
    // idle app from it). The Board's Agents card and Statistics ask whenever they show, agents or not.
    this.usage = usageFeed(cx, { wanted: () => liveAgents().length > 0 });
    this.missingSince = {}; // folded spaces not in the list just now: a moment's absence keeps the fold
    this.photos = new Redraws(); // redraw briefly when the pictures shown change (start, new worker, unfolded space)
  }

  /** The folded space ids now: the ones still there, in order. An id missing from the list for a moment
   *  (while spaces reload) keeps its fold; only after a few seconds is it dropped and the list saved.
   *  Herdr's first render, while starting, may have no spaces yet: then nothing is cleaned. */
  foldedNow() {
    const all = spaces(), saved = shared(FOLDED);
    if (!Array.isArray(saved) || all.length === 0) return foldedIds(saved, all);
    const now = Date.now(), there = new Set(all.map((s) => s.id));
    const missing = {};
    let dropped = false;
    for (const id of saved) {
      if (there.has(id)) continue;
      const since = this.missingSince[id] ?? now;
      if (now - since > 4000) { dropped = true; continue; }
      missing[id] = since;
    }
    this.missingSince = missing;
    const list = foldedIds(saved, all); // unique, in order, only those there
    if (!dropped) {
      // Keep the ids that are missing for a moment too (in their saved order).
      const out = [];
      for (const id of saved) if (!out.includes(id) && (there.has(id) || id in missing)) out.push(id);
      return out;
    }
    const young = saved.filter((id) => !there.has(id) && id in missing);
    const out = [...list];
    for (const id of young) if (!out.includes(id)) out.push(id);
    if (out.length !== saved.length) setShared(FOLDED, out);
    return out;
  }

  /** Folds an open space's workers under its heading, or opens them again. A space that is missing for a
   *  moment keeps its fold, as in foldedNow(). */
  toggleSpace(id, cx) {
    cx.stop_propagation();
    const now = this.foldedNow();
    const next = now.includes(id) ? now.filter((x) => x !== id) : [...now, id];
    setShared(FOLDED, next);
    cx.notify();
  }

  /** Opens the Appearance dialog (part "appearance" of this mod): Colours and Sounds. It takes the size its rows
   *  need; in a smaller window it shrinks to fit (the body scrolls, the buttons stay below) and is never wider
   *  than the window less the 20 px margin. Sizes come in zoomed px as topbar.resized reads them: divided by
   *  settings().zoom. The height is the sidebar's own (the window's less the padding); the width is the top
   *  bar's, shared through the appearance module. When either is unknown, a safe smaller size is used. */
  openAppearance() {
    const z = Number(settings().zoom), zoom = Number.isFinite(z) && z > 0 ? z : 1;
    const fit = (want, room, least) => (room > 0 ? Math.max(Math.min(least, room), Math.min(want, room)) : want);
    const height = this.height ? fit(APPEARANCE_HEIGHT, this.height / zoom - 20, 260) : APPEARANCE_SAFE_HEIGHT;
    const width = windowWidthNow() ? fit(APPEARANCE_WIDTH, windowWidthNow() / zoom - 20, 340) : APPEARANCE_SAFE_WIDTH;
    openOverlay({ mod: "meoworc", kind: "dialog", frame: "none", width, height, props: { part: "appearance" } });
  }

  /** Turns dark pages on or off: writes only layouts.meoworc.dark_pages in settings.json. */
  toggleDark(cx) {
    cx.spawn(async (cx) => {
      try { await setDarkPages(!darkPages()); this.lookError = ""; }
      catch { this.lookError = LOOK_ERROR; }
      cx.notify();
    });
  }

  /** Herdr's own New space (and cmd-n): just run("space.new"), with no folder picker of ours. */
  newSpace() { run("space.new"); }

  /** The session's new tokens as a small bare number at the right of a row's line, or nothing when unknown. */
  tokenNode(id, tok, quiet) {
    const words = sessionWords(tok);
    return h_flex().id(`tokens-${id}`).flex_none().text_size(10.5).text_color(quiet).tooltip(words).accessibility_label(words).child(tokens(tok.fresh));
  }

  row(r, summary, folded, tokensOf = () => null) {
    if (r.kind === "machine") {
      return div().px(12).pt(12).pb(2).text_size(11).text_color(C.chromeMuted).truncate().child(r.name);
    }
    const menu = (tab, target) => (_e, cx) => {
      cx.stop_propagation();
      openOverlay({ mod: "menu", kind: "popup", width: 200, height: 260, props: { tab, target } });
    };
    if (r.kind === "space") {
      const shut = (folded ?? []).includes(r.id);
      const sum = summary?.get(r.id) ?? { workers: 0, needs: false, open: false };
      const count = `${sum.workers} ${sum.workers === 1 ? "worker" : "workers"}`;
      const label = shut
        ? `Space ${r.name}, folded, ${count}${sum.needs ? ", needs you" : ""}${sum.open ? ", open inside" : ""}. Open it.`
        : `Space ${r.name}. Fold it.`;
      // Name first (lined up with the workers' photos below), the folded marks after it, and the - / + button
      // last at the right edge of every heading; a long name truncates instead of pushing the button out.
      const fold = h_flex().id(`space-fold-${r.id}`).size(24).flex_none().items_center().justify_center().rounded(8).cursor_pointer()
        .hover((s) => s.bg(C.chromeRaised)).accessibility_label(shut ? `Open space ${r.name}` : `Fold space ${r.name}`)
        .on_click((_e, cx) => this.toggleSpace(r.id, cx))
        .child(div().text_size(15).font_semibold().text_color(C.onChrome).child(shut ? "+" : "-"));
      return h_flex().id(`space-${r.id}`).flex_none().items_center().gap(6).px(8).pt(10).pb(4).cursor_pointer()
        .accessibility_label(label).on_click((_e, cx) => this.toggleSpace(r.id, cx))
        .on_mouse_down("right", menu("space", { id: r.id }))
        .child(div().flex_1().min_w(0).truncate().text_size(12).font_semibold().text_color(C.chromeMuted).child(r.name))
        .when(shut, (el) => el
          .child(div().id(`space-count-${r.id}`).flex_none().px(6).h(16).items_center().justify_center().rounded_full().bg(C.chromeRaised)
            .text_size(10.5).font_semibold().text_color(C.chromeIdle).child(String(sum.workers)))
          .when(sum.needs, (el) => el.child(div().id(`space-needs-${r.id}`).size(8).flex_none().rounded_full().bg(seriesOn(C.main, C.chrome)).accessibility_label("Needs you")))
          .when(sum.open, (el) => el.child(div().id(`space-open-${r.id}`).size(8).flex_none().rounded_full().bg(C.onChrome).accessibility_label("Open tab inside"))))
        .child(fold);
    }
    const tab = r.kind === "tab";
    const shown = tab && r.active && page() === "work";
    const ink = shown ? C.chrome : C.onChrome;
    const quiet = shown ? C.chromeLabel : (originalLook() ? C.chromeMuted : C.chromeIdle); // keeps 4.5:1 on the row's hover too
    const commit = this.commits.of(r);
    const far = this.progress.of(r);
    const meta = facts(r, far ? null : commit); // no room for both; the commit is in the tooltip too
    const tall = Boolean(r.task || meta);
    const status = STATUS[r.status]?.[0];
    const who = r.address ?? r.terminal, agent = Boolean(who); // a new worker has its picture before its program reports
    const tok = tokensOf(who, r.machine); // null when unknown, zero, another machine, or no certain session
    const words = tok ? sessionWords(tok) : null;
    const second = Boolean(r.task || meta || far); // the row's second line: task, else the commit/time and progress line
    const tokenEl = () => this.tokenNode(`${r.kind}-${r.id ?? r.address ?? r.terminal}`, tok, quiet);
    const line = (text) => div().pl(agent ? 0 : 25).text_size(11.5).text_color(quiet).truncate().child(text);
    // The number sits at the right of the second line (the task line when there is one, else the commit/time
    // line, after its progress mark); a row with no second line puts it on its first line, so nothing grows or
    // jumps when usage arrives later. The flexible texts keep min_w(0) and truncate; the number never shrinks.
    const text = (el) => el
      .when(Boolean(r.task), (el) => el.child(h_flex().gap(6).items_center().child(line(r.task ?? "").flex_1().min_w(0)).when(Boolean(tok), (e2) => e2.child(tokenEl()))))
      .when(Boolean(meta || far), (el) => el.child(h_flex().gap(6).items_center().child(line(meta).flex_1().min_w(0))
        .children(far ? [progressMark(far, !shown, shown ? C.chrome : null)] : [])
        .when(Boolean(tok) && !r.task, (e2) => e2.child(tokenEl()))));
    return v_flex().id(`${r.kind}-${r.id ?? r.address}`).flex_none().min_h(34).ml((r.depth ?? 0) * 14).px(agent ? 8 : 12).py(tall || agent ? 8 : 0).gap(3).justify_center()
      .rounded(17).cursor_pointer()
      .when(shown, (el) => el.bg(C.onChrome)).when(!shown, (el) => el.hover((s) => s.bg(C.chromeRaised)))
      .accessibility_label([r.name, status, far && `${far.percent}%`, r.task, words].filter(Boolean).join(", "))
      .tooltip([r.name, far && (far.percent === 100 ? "All steps done" : `${far.done} of ${far.total} steps done, it says`), r.task, commit && `${commit.id} ${commit.subject}`, words].filter(Boolean).join("\n"))
      .on_click(() => openWorker(r)).when(tab, (el) => el.on_mouse_down("right", menu("tab", { id: r.id, space: r.space })))
      .when(agent, (el) => el.child(h_flex().gap(8).items_center().text_size(13).text_color(ink).child(face(who, r, FACE, { name: r.name }))
        .child(text(v_flex().flex_1().min_w(0).gap(3)
          .child(h_flex().gap(4).items_center().child(div().flex_1().min_w(0).truncate().font_medium().child(r.name))
            .when(Boolean(tok) && !second, (e2) => e2.child(tokenEl())).child(statusBadge(r.status, { dark: !shown })))))))
      .when(!agent, (el) => text(el.child(h_flex().gap(10).items_center().text_size(13).text_color(ink)
        .child(programIcon(r, 15, ink))
        .child(div().flex_1().min_w(0).truncate().child(r.name))
        .when(Boolean(tok) && !second, (e2) => e2.child(tokenEl()))
        .child(statusBadge(r.status, { dark: !shown })))));
  }

  /** A line ends each worker but the last. The names of spaces and machines have none. */
  list(rows, summary, folded, tokensOf = () => null) {
    return rows.map((r, i) => (r.kind === "space" || r.kind === "machine" || i === rows.length - 1
      ? this.row(r, summary, folded, tokensOf)
      : lined([this.row(r, summary, folded, tokensOf), div()], C.chromeRaised)[0]));
  }

  /** The coordinator, above the pages. Its own row is left out of the workers below. */
  lead(rows, tokensOf = () => null) {
    const agent = coordinator();
    const row = agent && rows.find((r) => r.address === agent.address);
    const on = page() === "work" && row?.active === true;
    const fg = on ? C.chrome : C.onChrome;
    const quiet = on ? C.chromeLabel : (originalLook() ? C.chromeMuted : C.chromeIdle);
    const tok = tokensOf(agent?.address, null), words = tok ? sessionWords(tok) : null;
    return h_flex().id("coordinator").flex_none().h(60).pl(8).pr(14).mb(2).gap(10).items_center().rounded_full().bg(on ? C.onChrome : C.chrome).text_color(fg)
      .text_size(13.5).font_medium().cursor_pointer().hover((s) => s.bg(on ? C.onChrome : C.chromeRaised))
      .accessibility_label([LEAD, words].filter(Boolean).join(", ")).tooltip([row?.task ?? (agent ? LEAD : `Start ${LEAD}`), words].filter(Boolean).join("\n"))
      .on_mouse_down("left", stop).on_click(() => openCoordinator())
      .child(coordinatorPicture(FACE))
      .child(div().flex_1().min_w(0).truncate().child(LEAD))
      // Its row has no second line, so the number sits on the same line, right of the name: no jump, no new line.
      .when(Boolean(tok), (el) => el.child(this.tokenNode("coordinator", tok, quiet)))
      .child(statusBadge(agent?.status, { dark: !on }));
  }

  menu(name, label, waiting) {
    const on = page() === name;
    return pill(`page-${name}`, label, {
      bg: on ? C.onChrome : C.chrome, fg: on ? C.chrome : C.onChrome, hover: on ? C.onChrome : C.chromeRaised,
      icon: name, badge: waiting, height: 36, onClick: () => showPage(name),
    });
  }

  footer(count) {
    const text = count.total === 0 ? "No agents running" : count.needs === 0 ? "All clear"
      : count.needs === 1 ? "1 agent needs you" : `${count.needs} agents need you`;
    const detail = count.total === 0 ? "Start one to see it here." : `${count.working} of ${count.total} working`;
    // Hover keeps the icon readable for any own Main: a dark circle only when the ink is light, else the idle grey.
    const hoverBg = originalLook() ? "#1E1E1E1f" : (contrast(C.mainInk, C.chromeRaised) >= 4.5 ? C.chromeRaised : C.chromeIdle);
    const iconButton = (id, label, glyph, onClick) => h_flex().id(id).size(28).flex_none().items_center().justify_center().rounded_full().cursor_pointer()
      .hover((s) => s.bg(hoverBg)).tooltip(label).accessibility_label(label).on_click(onClick).child(icon(glyph, 16, C.mainInk));
    // Both buttons take equal width; the plus and the text sit centred as one group with the same left and
    // right padding. The row lines up with the heading's left edge and the right icon's edge.
    const action = (id, label, onClick) => h_flex().flex_1().min_w(0)
      .child(h_flex().id(id).flex_1().min_w(0).h(36).px(6).gap(5).items_center().justify_center().rounded_full().bg(C.chrome).text_color(C.onChrome)
        .text_size(12.5).font_medium().cursor_pointer().hover((s) => s.bg(C.chromeRaised)).accessibility_label(label)
        .on_mouse_down("left", stop).on_click(onClick)
        .child(h_flex().flex_none().ml(1).child(icon("plus-tight", 11, C.onChrome)))
        .child(div().min_w(0).truncate().child(label)));
    // The detail line is quieter; 1.1.1's 75% fade where that reads, else a mixed ink that still reaches 4.5:1.
    const quietDetail = originalLook() ? div().min_w(0).truncate().text_size(12).opacity(0.75) : div().min_w(0).truncate().text_size(12).text_color(quietInkOn(C.main));
    return v_flex().flex_none().mx(4).mb(4).p(8).gap(10).rounded(22).bg(C.main).text_color(C.mainInk)
      .on_mouse_down("left", stop)
      .child(h_flex().pt(6).gap(6).items_start()
        .child(v_flex().flex_1().min_w(0).gap(2)
          .child(div().min_w(0).truncate().text_size(14.5).font_semibold().child(text))
          .child(quietDetail.child(detail)))
        .child(iconButton("settings", "Settings", "gear", () => run("app.settings")))
        .child(iconButton("setup", "Setup", "setup", openSetup)))
      .child(h_flex().flex_none().gap(8).items_center()
        .child(action("new-worker", "New worker", newWorker))
        .child(action("new-space", "New space", () => this.newSpace())));
  }

  render(cx) {
    applyLook(); // the palette reads dark_pages and the own colours now
    const dark = darkPages();
    const rows = crewRows();
    const usage = this.usage.state.lists?.usage, live = usage && !checking() ? liveAgents() : null;
    const cache = new Map(); // one session sum per address per render
    const tokensOf = (address, machine) => {
      if (!usage || !live || machine || !address) return null;
      if (!cache.has(address)) cache.set(address, sessionTokens(usage.data, usage.models, address, live));
      return cache.get(address);
    };
    const shown = withoutLead(rows, coordinator()?.address);
    const summary = spaceCounts(shown);
    const folded = this.foldedNow();
    const visible = visibleRows(shown, folded);
    this.photos.changed(photoSignature(["cat", "logo", ...visible.filter((r) => r.kind !== "space" && r.kind !== "machine").map((r) => photoOf(r.address ?? r.terminal))]), cx, !checking());
    const count = counts(everyone());
    this.commits.watch(rows, cx);
    this.cards.watch(cx);
    const w = window();
    const waiting = {
      board: count.needs, pr: this.reviews.state.lists?.waiting ?? 0,
      inbox: inboxWaiting({ cards: this.cards.list, agents: everyone(), tickets: newTickets(this.tickets), mentions: mentions(this.slack) }).length,
    };
    const lights = w?.platform === "macos" && !w.fullscreen;
    return v_flex().id("sidebar-root").size_full().min_h(0).on_size_change(({ height }) => { this.height = height; })
      .child(h_flex().flex_none().pt(lights ? 38 : 12).px(12).pb(16).gap(8).items_center()
        .child(image("mods/meoworc/icons/logo.png").size(30).flex_none())
        .child(div().flex_1().min_w(0).text_size(18).font_semibold().text_color(C.onChrome).truncate().child("meoworc."))
        .child(h_flex().id("look-appearance").size(28).flex_none().items_center().justify_center().rounded_full().cursor_pointer()
          .hover((s) => s.bg(C.chromeRaised)).accessibility_label("Appearance").tooltip("Appearance")
          .on_mouse_down("left", stop).on_click(() => this.openAppearance()).child(icon("palette", 16, C.onChrome)))
        .child(h_flex().id("look-dark").size(28).flex_none().items_center().justify_center().rounded_full().cursor_pointer()
          .hover((s) => s.bg(C.chromeRaised)).accessibility_label(dark ? "Show light pages" : "Show dark pages")
          .tooltip(dark ? "Show light pages" : "Show dark pages").on_mouse_down("left", stop)
          .on_click((_e, cx) => this.toggleDark(cx)).child(icon(dark ? "sun" : "moon", 16, C.onChrome))))
      .when(Boolean(this.lookError), (el) => el.child(div().id("look-error").flex_none().px(14).pb(8).text_size(11).text_color(inkOnChrome(C.main)).child(this.lookError)))
      .child(v_flex().flex_none().px(4).gap(2)
        .child(this.lead(rows, tokensOf))
        .children(PAGES.map(([id, label]) => this.menu(id, label, waiting[id]))))
      .child(v_flex().id("workers").flex_1().min_h(0).mt(8).mb(10).px(4).gap(2).overflow_y_scrollbar().mode("hover")
        .on_mouse_down("left", stop).children(this.list(visible, summary, folded, tokensOf)))
      .child(this.footer(count));
  }
}
