import { div, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { C } from "./palette.js";
import { coordinator } from "./coordinator.js";
import { faceOf } from "./names.js";
import { programIcon } from "./ui.js";

/** The picture of an agent, with its program's icon in the corner when there is room. `program` has `icon` and `tint`. */
export function face(address, program, size) {
  const picture = image(`mods/modern-bento/icons/avatars/${faceOf(address, coordinator()?.address)}.jpg`).size(size).rounded_full();
  const mark = Math.max(15, Math.round(size * 0.34));
  return div().relative().size(size).flex_none().child(picture)
    .when(size >= 32 && Boolean(program?.icon), (el) => el.child(h_flex().absolute().right(-4).bottom(-3).size(mark).items_center().justify_center()
      .rounded_full().bg(C.charcoal).border(1).border_color(C.card).child(programIcon(program, Math.round(mark * 0.62), C.card))));
}
