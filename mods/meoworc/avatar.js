import { div, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { shared } from "herdr";
import { C } from "./palette.js";
import { coordinator } from "./coordinator.js";
import { faceFrom, LEAD } from "./names.js";
import { photoPath, photosFrom } from "./avatar-model.js";
import { faceColour, initialsFor } from "./initials.js";
import { programIcon } from "./ui.js";

/** The worker photos now: the person's list saved in Appearance, or the original ten. */
export const workerPhotos = () => photosFrom(shared("meoworc.avatars"));

/** The photo chosen for an address: one of the worker photos (the original ten, or the person's own), chosen from
 *  its terminal address and always the same for that worker while the list stays the same, or C.A.T's cat.jpg;
 *  null without an address. */
export const photoOf = (address) => (address ? faceFrom(address, workerPhotos(), coordinator()?.address) : null);

/** The small program icon in the corner, when there is room for it. */
function programMark(program, size) {
  const mark = Math.max(15, Math.round(size * 0.34));
  return h_flex().absolute().right(-3).bottom(-2).size(mark).items_center().justify_center()
    .rounded_full().bg(C.charcoal).border(1).border_color(C.card).child(programIcon(program, Math.round(mark * 0.62), C.card));
}

/** C.A.T's picture over a drawn "C" on a calm background: Herdr paints PNG/JPEG pictures a moment after its
 *  first frame, so until then the initial stands in instead of an empty space. Screen readers get "C.A.T". */
export function coordinatorPicture(size, program = null) {
  const colour = faceColour("cat");
  const el = div().relative().size(size).flex_none()
    .child(h_flex().size(size).flex_none().items_center().justify_center().rounded_full().bg(colour.bg)
      .text_color(colour.ink).text_size(Math.max(11, Math.round(size * 0.38))).font_semibold()
      .accessibility_label(LEAD).child(div().flex_none().child("C")))
    .child(h_flex().absolute().inset_0().size(size).child(image("mods/meoworc/icons/avatars/cat.jpg").size(size).rounded_full()));
  return el.when(size >= 32 && Boolean(program?.icon), (e2) => e2.child(programMark(program, size)));
}

/** The picture of an agent: C.A.T's own picture over its initial; a worker's photo (chosen from its terminal
 *  address, always the same for that worker while the photo list stays the same) over a drawn initial, which
 *  stands in until the photo is drawn or if it cannot be (a missing own photo shows the initial, never an empty
 *  circle); with its program's icon in the corner when there is room. Screen readers get the full name.
 *  `program` has `icon`, `tint` and often `name`. */
export function face(address, program, size, { name = null, agent = null } = {}) {
  if (address && address === coordinator()?.address) return coordinatorPicture(size, program);
  const who = agent ?? (typeof program?.name === "string" && program.name ? program.name : null) ??
    (typeof program?.icon === "string" ? program.icon.split("/").pop().replace(/\.svg$/, "") : null);
  const shown = name ?? program?.name ?? address;
  const letters = initialsFor(name ?? program?.name ?? "", who);
  const colour = faceColour(address ?? shown);
  const photo = photoOf(address);
  return div().relative().size(size).flex_none()
    .child(h_flex().size(size).flex_none().items_center().justify_center().rounded_full().bg(colour.bg)
      .text_color(colour.ink).text_size(Math.max(11, Math.round(size * 0.38))).font_semibold()
      .accessibility_label(String(shown ?? ""))
      .child(div().flex_none().child(letters)))
    .when(Boolean(photo), (el) => el.child(h_flex().absolute().inset_0().size(size)
      .child(image(photoPath(photo)).size(size).rounded_full())))
    .when(size >= 32 && Boolean(program?.icon), (el) => el.child(programMark(program, size)));
}
