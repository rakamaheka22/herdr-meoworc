import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { agents, checking, keys, layout, panes, run, setShared, settings, spaces, window } from "herdr";
import { C } from "./palette.js";
import { paneName, shortcut } from "./model.js";
import { crewRows } from "./crew.js";
import { coordinator, followCoordinator } from "./coordinator.js";
import { Cards, harness, setup } from "./harness.js";
import { startApproved } from "./investigations.js";
import { tidyPicked } from "./picked.js";
import { Watch } from "./watch.js";
import { rememberWindow } from "./appearance.js";
import { LEAD_TITLE, PAGES } from "./names.js";
import { face, photoOf } from "./avatar.js";
import { photoSignature, Redraws } from "./photos.js";
import { previewOpen, togglePreview } from "./preview.js";
import { findNode, icon, page, stop } from "./ui.js";
import { findServices, syncSprint } from "./services.js";
import { autoOpen } from "./setup-model.js";
import { openSetup, sweepDrafts } from "./setup.js";
import { windowButtons } from "./window-model.js";

const ACTIVITY_NEEDS = 1250; // px of canvas, below which the pull requests need the room more

const PREVIEW = 452; // px the preview takes, with the gap

const TITLES = Object.fromEntries(PAGES);

export class TopBar {
  constructor(cx) {
    this.photos = new Redraws();
    this.watch = new Watch(cx);
    cx.spawn(async (cx) => {
      if (checking()) return;
      sweepDrafts(); // at the start: leftover drafts go, without opening Setup; young ones stay
      await findServices(); // once at the start: where Jira and Slack come from
      const first = autoOpen(harness(), setup());
      if (first) {
        setShared("meoworc.setup", first.choices); // remembered right now: it opens by itself once
        openSetup();
      }
      cx.notify();
    });
    followCoordinator(cx);
    this.cards = new Cards(cx); // here, as this part is always on screen
    cx.timer.every(2000, () => syncSprint()); // outside render: only applies when Jira was turned on or off
    cx.timer.every(2000, () => { startApproved(this.cards.list); });
    const tidy = () => { if (!checking()) tidyPicked().catch(() => {}); }; // the next one tries again
    cx.timer.after(5000, tidy);
    cx.timer.every(6 * 3_600_000, tidy);
  }

  /** Hides the Activity card when the pages are narrow. Runs only when the line is crossed. */
  resized(width, preview = previewOpen()) {
    this.width = width;
    const wide = width / (settings().zoom ?? 1) - (preview ? PREVIEW : 0) >= ACTIVITY_NEEDS;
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
    return { title: agent && agent.address === coordinator()?.address ? LEAD_TITLE : row?.name ?? (tab.named ? tab.name : paneName(pane) ?? tab.name), task: row?.task, branch: pane?.branch, terminal: pane?.terminal, program: pane?.program };
  }

  round(id, label, glyph, { on, onClick }) {
    return h_flex().id(id).size(40).flex_none().items_center().justify_center().rounded_full().bg(on ? C.charcoal : C.card)
      .cursor_pointer().hover((s) => s.opacity(0.8)).tooltip(label).accessibility_label(label)
      .on_mouse_down("left", stop).when(typeof onClick === "function", (el) => el.on_click(onClick)).child(icon(glyph, 18, on ? C.card : C.charcoal));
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

  preview() {
    const on = previewOpen();
    return this.round("preview-button", on ? "Hide the preview" : "Preview a web app", "globe", { on, onClick: () => { togglePreview(); this.resized(this.width, !on); } });
  }

  search() {
    const hint = shortcut(keys().find((k) => k.section === "global" && k.action === "app.palette")?.keys, window()?.platform === "macos");
    return h_flex().id("search").h(40).px(14).gap(10).flex_none().items_center().rounded_full().bg(C.card)
      .text_color(C.label).text_size(13).cursor_pointer().hover((s) => s.text_color(C.charcoal)).tooltip("Search or run").accessibility_label("Search or run")
      .on_mouse_down("left", stop).on_click(() => run("app.palette"))
      .child(icon("search", 17, C.charcoal))
      .when(Boolean(hint), (el) => el.child(div().flex_none().text_size(11.5).child(hint)));
  }

  render(cx) {
    this.cards.watch(cx);
    this.watch.update();
    const alone = findNode(layout(), "sidebar")?.hidden === true;
    const w = window();
    const lights = alone && w?.platform === "macos" && !w.fullscreen; // the window buttons now sit here
    const { title, task, branch, terminal, program } = this.title();
    this.photos.changed(photoSignature([photoOf(terminal)]), cx, !checking());
    const work = page() === "work";
    return h_flex().id("topbar").size_full().pl(lights ? 62 : 8).pr(8).gap(10).items_center().track_focus(this.watch.hold.handle)
      .on_size_change(({ width, height }) => { rememberWindow({ width, height }); this.resized(width); })
      .when(alone, (el) => el.child(this.round("show-sidebar", "Show sidebar", "sidebar", { onClick: () => run("layout.show", { id: "sidebar" }) })))
      .when(Boolean(terminal), (el) => el.child(face(terminal, program, 48, { name: title, agent: program?.name })))
      .child(v_flex().flex_1().min_w(0)
        .child(div().text_size(work ? 20 : 26).font_semibold().text_color(C.charcoal).truncate().child(title))
        .when(Boolean(task || branch), (el) => el.child(h_flex().gap(5).items_center().text_size(12).text_color(C.label)
          .when(Boolean(task), (el) => el.child(div().min_w(0).truncate().text_color(C.charcoal).child(task ?? "")))
          .when(Boolean(branch), (el) => el.child(icon("branch", 13, C.label)).child(div().min_w(0).truncate().child(branch ?? ""))))))
      .when(work, (el) => el.child(this.panelButton("files", "Files")).child(this.panelButton("changes", "Changes")).when(Boolean(terminal), (el2) => el2.child(this.panelButton("git", "Git"))))
      .child(this.search()).child(this.preview())
      // Where the system draws no window buttons (Windows, Linux), the top bar draws them.
      .children(windowButtons(w).map((b) => this.round(b.id, b.label, b.icon, { onClick: () => run(b.action) })));
  }
}
