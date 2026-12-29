import { View, div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { props } from "herdr";
import { PaneHeader } from "./pane.js";
import { TopBar } from "./topbar.js";
import { Sidebar } from "./sidebar.js";

class Stub { constructor(name) { this.name = name; } render() { return div().p(12).text_color("#8A8D93").child(this.name); } }
const stub = (name) => class extends Stub { constructor() { super(name); } };

// Each block of the layout shows one part of this mod.
const PARTS = { sidebar: Sidebar, topbar: TopBar, agents: stub("agents"), active: stub("active"), finished: stub("finished"), activity: stub("activity"), termhead: stub("termhead"), pane: PaneHeader, };

export default class ModernBento extends View {
  init(_props, cx) {
    const Part = PARTS[props()?.part];
    // `herdr-app check` passes no part: draw them all, so it checks them all.
    this.parts = (Part ? [Part] : Object.values(PARTS)).map((P) => new P(cx));
  }

  render(cx) {
    if (this.parts.length === 1) return this.parts[0].render(cx);
    return v_flex().size_full().children(this.parts.map((p) => p.render(cx)));
  }
}
