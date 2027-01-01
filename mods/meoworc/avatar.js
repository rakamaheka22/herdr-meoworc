import { div, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { C } from "./palette.js";
import { coordinator } from "./coordinator.js";
import { faceOf } from "./names.js";
import { faceColour, initialsFor } from "./initials.js";
import { programIcon } from "./ui.js";

/** The picture of an agent: C.A.T's own picture, else a round drawn initial from the worker's name on a calm
 *  background chosen from its id, with its program's icon in the corner when there is room. Screen readers get
 *  the full name. `program` has `icon`, `tint` and often `name`. */
export function face(address, program, size, { name = null, agent = null } = {}) {
  if (address && address === coordinator()?.address) return image("mods/meoworc/icons/avatars/cat.jpg").size(size).flex_none().rounded_full();
  const who = agent ?? (typeof program?.name === "string" && program.name ? program.name : null) ??
    (typeof program?.icon === "string" ? program.icon.split("/").pop().replace(/\.svg$/, "") : null);
  const shown = name ?? program?.name ?? address;
  const letters = initialsFor(name ?? program?.name ?? "", who);
  const colour = faceColour(address ?? shown);
  const mark = Math.max(15, Math.round(size * 0.34));
  return div().relative().size(size).flex_none()
    .child(h_flex().size(size).flex_none().items_center().justify_center().rounded_full().bg(colour.bg)
      .text_color(colour.ink).text_size(Math.max(11, Math.round(size * 0.38))).font_semibold()
      .accessibility_label(String(shown ?? ""))
      .child(div().flex_none().child(letters)))
    .when(size >= 32 && Boolean(program?.icon), (el) => el.child(h_flex().absolute().right(-3).bottom(-2).size(mark).items_center().justify_center()
      .rounded_full().bg(C.charcoal).border(1).border_color(C.card).child(programIcon(program, Math.round(mark * 0.62), C.card))));
}
