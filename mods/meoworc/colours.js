// The Colours dialog: the person's two own colours, Main (was lime) and Second (was lavender), kept in
// shared state meoworc.colours. Only #RRGGBB is taken; anything else, also in the stored value, falls back
// to the original. Ink on them is chosen for a contrast of at least 4.5:1, in light and dark.
import { div } from "gpui-kit";
import { h_flex, Input, InputState, v_flex } from "gpui-base";
import { closeOverlay, props, setShared } from "herdr";
import { C, ORIGINAL, inkOnColour, isDark, linkColours, originalLink, ownColour, ownColours, setLook } from "./palette.js";
import { savedColours } from "./look.js";
import { pill } from "./ui.js";

const HEX = /^#[0-9A-Fa-f]{6}$/;
const SWATCHES = {
  main: ["#D4EE5B", "#FFB020", "#FF6B6B", "#4FD1C5", "#60A5FA", "#F472B6"],
  second: ["#B9B3F8", "#A78BFA", "#38BDF8", "#34D399", "#FB923C", "#F472B6"],
  link: ["#6B4FD8", "#3B82F6", "#0EA5E9", "#10B981", "#F59E0B", "#EC4899"],
};
const ROWS = [["main", "Main (lime)"], ["second", "Second (lavender)"], ["link", "Links"]];
const stored = (text) => (HEX.test(String(text).trim()) ? String(text).trim().toUpperCase() : null);

export class Colours {
  constructor(cx) {
    const now = ownColours(savedColours());
    this.hex = {
      main: InputState.new({ value: now.main, placeholder: "#RRGGBB" }),
      second: InputState.new({ value: now.second, placeholder: "#RRGGBB" }),
      link: InputState.new({ value: now.link, placeholder: "#RRGGBB" }),
    };
    for (const key of ["main", "second", "link"]) {
      this.hex[key].on("change", (_e, cx) => { this.preview(); cx.notify(); });
    }
  }

  /** What the inputs mean right now: valid #RRGGBB, else the original for that colour. */
  draft() { return { main: ownColour(this.hex.main.value(), "main"), second: ownColour(this.hex.second.value(), "second"), link: ownColour(this.hex.link.value(), "link") }; }

  /** The live example follows the boxes at once. */
  preview() { setLook({ dark: isDark(), colours: this.draft() }); }

  /** Back to the original colours: both boxes say so and the example shows them. */
  reset(cx) {
    this.hex.main.set_value(ORIGINAL.main); this.hex.second.set_value(ORIGINAL.second); this.hex.link.set_value(originalLink());
    this.preview(); cx.notify();
  }

  save() {
    const link = stored(this.hex.link.value()), own = { main: stored(this.hex.main.value()), second: stored(this.hex.second.value()), link: link && link !== originalLink() ? link : null };
    setShared("meoworc.colours", own);
    setLook({ dark: isDark(), colours: own });
    closeOverlay(props().overlay);
  }

  cancel() {
    setLook({ dark: isDark(), colours: savedColours() }); // the example's preview is dropped
    closeOverlay(props().overlay);
  }

  swatch(row, hex, cx) {
    const on = this.hex[row].value().trim().toUpperCase() === hex;
    return h_flex().id(`${row}-swatch-${hex}`).size(24).flex_none().rounded_full().bg(hex).cursor_pointer().accessibility_label(hex)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { this.hex[row].set_value(hex); this.preview(); cx.notify(); })
      .when(on, (el) => el.border(2).border_color(C.ink));
  }

  row(row, label, cx, note = null) {
    const input = this.hex[row];
    return v_flex().flex_none().gap(6)
      .child(div().text_size(12).text_color(C.label).child(label))
      .child(h_flex().flex_none().gap(6).items_center()
        .children(SWATCHES[row].map((hex) => this.swatch(row, hex, cx)))
        .child(Input.new(input).id(`${row}-hex`).h(34).flex_1().min_w(0).px(10).items_center().rounded(10).bg(C.soft).text_size(13).text_color(C.ink)))
      .when(Boolean(note), (el) => el.child(div().id(`${row}-note`).text_size(11.5).text_color(C.label).child(note)));
  }

  render(cx) {
    const c = this.draft();
    const mainInk = inkOnColour(c.main), secondInk = inkOnColour(c.second), link = linkColours(c.link);
    return v_flex().id("colours-dialog").size_full().min_h(0).p(20).gap(12).rounded(22).bg(C.surface).text_color(C.ink)
      .child(div().id("colours-title").flex_none().text_size(18).font_semibold().child("Colours"))
      // The rows and example scroll inside the dialog when the window is short; the buttons stay below.
      .child(v_flex().id("colours-body").flex_1().min_h(0).gap(12).overflow_y_scrollbar().mode("hover")
        .child(this.row("main", ROWS[0][1], cx))
        .child(this.row("second", ROWS[1][1], cx))
        .child(this.row("link", ROWS[2][1], cx, "For link buttons and badges. Links inside messages keep the original colour."))
        .child(v_flex().id("colour-example").flex_none().gap(6).p(12).rounded(14).bg(C.soft)
          .child(div().text_size(11.5).text_color(C.label).child("Example"))
          .child(h_flex().flex_none().gap(10).items_center()
            .child(h_flex().id("example-button").h(32).px(14).flex_none().items_center().rounded_full().bg(c.main).text_color(mainInk)
              .text_size(13).font_medium().accessibility_label("Example button").child("Button"))
            .child(h_flex().id("example-tag").h(22).px(9).flex_none().items_center().rounded_full().bg(c.second).text_color(secondInk)
              .text_size(11).font_semibold().accessibility_label("Example tag").child("Tag"))
            .child(h_flex().id("example-link").h(22).px(8).flex_none().items_center().rounded(6).bg(link.back).text_color(link.ink)
              .text_size(12.5).font_medium().underline().accessibility_label("Example link").child("Link")))))
      .child(h_flex().flex_none().gap(8).items_center()
        .child(pill("colours-reset", "Back to the original colours", { bg: C.soft, fg: C.ink, height: 34, onClick: (_e, cx) => this.reset(cx) }))
        .child(div().flex_1())
        .child(pill("colours-cancel", "Cancel", { bg: C.soft, fg: C.ink, height: 34, onClick: (_e, cx) => this.cancel() }))
        .child(pill("colours-save", "Save", { bg: C.primary, fg: C.primaryFg, hover: C.primaryHover, height: 34, onClick: () => this.save() })));
  }
}
