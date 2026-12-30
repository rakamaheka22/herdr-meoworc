import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, checking, keys, layout, panes, run, settings, spaces, window } from "herdr";
import { C } from "./palette.js";
import { counts, longestWaiting, paneName, shortcut } from "./model.js";
import { crewRows, everyone, openWorker } from "./crew.js";
import { followCoordinator } from "./coordinator.js";
import { tidyPicked } from "./picked.js";
import { Watch } from "./watch.js";
import { PAGES } from "./names.js";
import { face } from "./avatar.js";
import { badge, findNode, icon, page, stop } from "./ui.js";

const ACTIVITY_NEEDS = 1000; // px of canvas, below which the terminal needs the room more

const TITLES = Object.fromEntries(PAGES);

export class TopBar {
  constructor(cx) {
    this.watch = new Watch(cx);
    followCoordinator(cx);
    const tidy = () => { if (!checking()) tidyPicked().catch(() => {}); }; // the next one tries again
    cx.timer.after(5000, tidy);
    cx.timer.every(6 * 3_600_000, tidy);
  }

  /** Hides the Activity card on a narrow canvas. Runs only when the line is crossed. */
  resized(width) {
    const wide = width / (settings().zoom ?? 1) >= ACTIVITY_NEEDS;
    if (wide === this.wide || checking()) return;
    this.wide = wide;
    run(wide ? "layout.show" : "layout.hide", { id: "card-activity" });
  }

  title() {
    if (page() !== "work") return { title: TITLES[page()] ?? "Board" };
    const tab = spaces().find((s) => s.active)?.tabs.find((t) => t.active);
    if (!tab) return { title: "No worker open" };
    const own = panes().filter((p) => p.tab === tab.id), rows = crewRows();
    const pane = own.find((p) => p.focused) ?? own[0];
    const agent = agents().find((a) => a.pane === pane?.pane), row = agent && rows.find((r) => r.address === agent.address);
    return { title: row?.name ?? (tab.named ? tab.name : paneName(pane) ?? tab.name), task: row?.task, branch: pane?.branch, agent };
  }

  round(id, label, glyph, { on, onClick }) {
    return h_flex().id(id).size(40).flex_none().items_center().justify_center().rounded_full().bg(on ? C.charcoal : C.card)
      .cursor_pointer().hover((s) => s.opacity(0.8)).tooltip(label).accessibility_label(label)
      .on_mouse_down("left", stop).on_click(onClick).child(icon(glyph, 18, on ? C.card : C.charcoal));
  }

  panelButton(id, label) {
    const root = layout();
    const on = findNode(root, "panel")?.hidden !== true && findNode(root, "panel-body")?.active === id;
    return this.round(`panel-${id}`, on ? `Hide ${label}` : label, id, { on, onClick: () => {
      if (on) return run("layout.hide", { id: "panel" });
      run("layout.select", { stack: "panel-body", child: id });
      run("layout.show", { id: "panel" });
    } });
  }

  bell() {
    const list = everyone();
    const waiting = counts(list).needs;
    const label = waiting === 0 ? "No agent needs you" : "Go to the agent that has waited longest";
    const bell = h_flex().id("bell").size(40).relative().flex_none().items_center().justify_center().rounded_full().bg(C.card)
      .tooltip(label).accessibility_label(label).on_mouse_down("left", stop)
      .child(icon("bell", 18, waiting ? C.charcoal : C.muted));
    if (!waiting) return bell;
    return bell.cursor_pointer().hover((s) => s.opacity(0.8))
      .on_click(() => {
        const terminal = longestWaiting(everyone());
        if (!terminal) return;
        const row = crewRows().find((r) => r.address === terminal);
        if (row) openWorker(row.kind === "tab" ? { ...row, kind: "agent" } : row);
      })
      .child(div().absolute().top(-4).right(-4).child(badge(waiting)));
  }

  search() {
    const hint = shortcut(keys().find((k) => k.section === "global" && k.action === "app.palette")?.keys, window()?.platform === "macos");
    return h_flex().id("search").h(40).px(14).gap(10).flex_none().items_center().rounded_full().bg(C.card)
      .text_color(C.label).text_size(13).cursor_pointer().hover((s) => s.text_color(C.charcoal)).tooltip("Search or run").accessibility_label("Search or run")
      .on_mouse_down("left", stop).on_click(() => run("app.palette"))
      .child(icon("search", 17, C.charcoal))
      .when(Boolean(hint), (el) => el.child(div().flex_none().text_size(11.5).child(hint)));
  }

  render() {
    this.watch.update();
    const alone = findNode(layout(), "sidebar")?.hidden === true;
    const w = window();
    const lights = alone && w?.platform === "macos" && !w.fullscreen; // the window buttons now sit here
    const { title, task, branch, agent } = this.title();
    const work = page() === "work";
    return h_flex().id("topbar").size_full().pl(lights ? 62 : 8).pr(8).gap(10).items_center().track_focus(this.watch.hold.handle)
      .on_size_change(({ width }) => this.resized(width))
      .when(alone, (el) => el.child(this.round("show-sidebar", "Show sidebar", "sidebar", { onClick: () => run("layout.show", { id: "sidebar" }) })))
      .when(Boolean(agent), (el) => el.child(face(agent?.address, agent?.program, 48)))
      .child(v_flex().flex_1().min_w(0)
        .child(div().text_size(work ? 20 : 26).font_semibold().text_color(C.charcoal).truncate().child(title))
        .when(Boolean(task || branch), (el) => el.child(h_flex().gap(5).items_center().text_size(12).text_color(C.label)
          .when(Boolean(task), (el) => el.child(div().min_w(0).truncate().text_color(C.charcoal).child(task ?? "")))
          .when(Boolean(branch), (el) => el.child(icon("branch", 13, C.label)).child(div().min_w(0).truncate().child(branch ?? ""))))))
      .when(work, (el) => el.child(this.panelButton("files", "Files")).child(this.panelButton("changes", "Changes")))
      .child(this.search()).child(this.bell());
  }
}
