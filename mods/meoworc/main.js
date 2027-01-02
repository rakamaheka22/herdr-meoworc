import { View } from "gpui-kit";
import { v_flex } from "gpui-base";
import { checking, props, setShared, shared } from "herdr";
import { harness, refreshHarness } from "./harness.js";
import { moveSettings } from "./moved.js";
import { MyPullsCard, SprintCard } from "./board-lists.js";
import { TodoCard } from "./board-todo.js";
import { ActivityCard, AgentsCard, TerminalHead } from "./cards.js";
import { PaneHeader } from "./pane.js";
import { InboxPage } from "./inbox.js";
import { IssuesPage } from "./issue.js";
import { KanbanPage } from "./kanban.js";
import { Preview } from "./preview.js";
import { PullsPage } from "./pr.js";
import { Setup } from "./setup.js";
import { Sidebar } from "./sidebar.js";
import { StatsPage } from "./stats.js";
import { TopBar } from "./topbar.js";
import { Appearance } from "./appearance.js";
import { GitPanel } from "./git-panel.js";
import { applyLook } from "./look.js";

// Each block of the layout shows one part of this mod.
const PARTS = {
  sidebar: Sidebar, topbar: TopBar, pane: PaneHeader, termhead: TerminalHead,
  agents: AgentsCard, sprint: SprintCard, todo: TodoCard, pulls: MyPullsCard, activity: ActivityCard,
  inbox: InboxPage, pr: PullsPage, issue: IssuesPage, kanban: KanbanPage, stats: StatsPage, setup: Setup, preview: Preview,
  appearance: Appearance, git: GitPanel,
};

export default class Meoworc extends View {
  init(_props, cx) {
    // The scripts in the notes folder know where picked tickets are, so they are written again after a move.
    if (!checking() && moveSettings(shared, setShared) && harness()) refreshHarness(harness().folder).catch(() => {});
    const Part = PARTS[props()?.part];
    // `herdr-app check` passes no part: draw them all, so it checks them all.
    this.parts = (Part ? [Part] : Object.values(PARTS)).map((P) => new P(cx));
  }

  /** The last call: the preview closes its browser. */
  async close() { await Promise.all(this.parts.map((p) => p.close?.())); }

  render(cx) {
    applyLook(); // dark pages and the own colours, read now for every part
    if (this.parts.length === 1) return this.parts[0].render(cx);
    return v_flex().size_full().children(this.parts.map((p) => p.render(cx)));
  }
}
