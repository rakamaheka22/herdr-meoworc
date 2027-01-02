import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { checking, home, panes, props } from "herdr";
import { C } from "./palette.js";
import { crewRows } from "./crew.js";
import { inkOn, paneName, shortFolder } from "./model.js";
import { face, photoOf } from "./avatar.js";
import { photoSignature, Redraws } from "./photos.js";
import { icon, programIcon } from "./ui.js";

const STATUS = {
  get working() { return ["Working", C.second]; }, get blocked() { return ["Needs you", C.main]; }, get done() { return ["Finished", C.main]; },
};

/** The line above each terminal on the Work page. */
export class PaneHeader {
  constructor() { this.photos = new Redraws(); }

  render(cx) {
    const p = panes().find((x) => x.pane === props()?.pane);
    if (!p) return div();
    this.photos.changed(photoSignature([photoOf(p.terminal)]), cx, !checking());
    const row = p.status && p.terminal ? crewRows().find((r) => r.address === p.terminal) : null;
    const behind = p.program_background;
    const dark = behind && inkOn(behind) === "dark"; // dark text, on a program with a light background
    const ink = dark ? C.chrome : C.onChrome;
    const quiet = dark ? C.chrome : C.chromeMuted;
    const [label, color] = STATUS[p.status] ?? [];
    return h_flex().size_full().px(8).gap(8).items_center().text_size(12.5).text_color(quiet)
      .child(p.terminal ? face(p.terminal, p.program, 26, { name: paneName(p), agent: p.program?.name }) : programIcon(p.program, 15, ink))
      .child(div().min_w(0).truncate().font_medium().text_color(ink).child(row?.name ?? paneName(p) ?? ""))
      .child(div().flex_1().min_w(0).truncate().child([row?.task, shortFolder(p.cwd, home())].filter(Boolean).join(" · ")))
      .when(Boolean(p.branch), (el) => el.child(h_flex().flex_none().gap(4).items_center().child(icon("branch", 13, quiet)).child(p.branch ?? "")))
      .when(Boolean(label), (el) => el.child(h_flex().h(20).px(8).flex_none().items_center().rounded_full()
        .bg(color ?? C.main).text_color(color === C.second ? C.secondInk : C.mainInk).text_size(11).font_semibold().child(label ?? "")));
  }
}
