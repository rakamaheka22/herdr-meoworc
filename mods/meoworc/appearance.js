// The Appearance dialog: Colours (the person's own Main, Second and Links colours, kept in shared state
// meoworc.colours), Sounds (Herdr's own attention sounds, settings.json `sounds.blocked` / `sounds.done`) and
// Worker photos (the original ten and the person's own, kept in shared state meoworc.avatars, with our copies in
// <app home>/data/meoworc/avatars). Colours preview live and Cancel restores them; sounds and photos change
// nothing until Save. Herdr plays the sounds.
import { div, image } from "gpui-kit";
import { h_flex, Input, InputState, ScrollHandle, v_flex } from "gpui-base";
import { checking, closeOverlay, props, setShared, settings } from "herdr";
import { C, ORIGINAL, inkOnColour, isDark, linkColours, originalLink, ownColour, ownColours, setLook } from "./palette.js";
import { savedColours } from "./look.js";
import { button, icon, pill, stop } from "./ui.js";
import { MISSING_NOTE, PLAY_ERROR, SAVE_ERROR, SOUND_ROLES, baseName } from "./sounds-model.js";
import { chooseSound, playOne, readSounds, saveSounds } from "./sounds.js";
import { ORIGINAL_PHOTOS } from "./names.js";
import { FULL_LIST, KEEP_ONE, MAX_PHOTOS, PHOTO_NOTE, PHOTO_RULE, photoPath } from "./avatar-model.js";
import { choosePhotos, dropDraftCopies, saveAvatars, savedPhotos, sweepAvatars } from "./avatars.js";

/** The size the dialog's rows fit in at normal size; a smaller window shows less and the body scrolls. */
export const APPEARANCE_HEIGHT = 570;
export const APPEARANCE_WIDTH = 600;
/** Below this width the example goes under the colour rows instead of beside them, so neither is squeezed. */
export const APPEARANCE_STACK_BELOW = 560;
/** When the window's size is not known yet (neither part has reported its own), a safe smaller size: the body
 *  scrolls rather than a cut dialog, and it is narrower than a small window. */
export const APPEARANCE_SAFE_HEIGHT = 420;
export const APPEARANCE_SAFE_WIDTH = 420;

/** The top bar's own width is the window's content width; it shares it here (both are parts of this mod and
 *  share module state). Size is what Herdr reports, in zoomed px, as topbar.resized reads it. */
let windowWidth = null;
export const rememberWindow = (size) => {
  const width = Number(size?.width);
  windowWidth = Number.isFinite(width) && width > 0 ? width : null;
};
export const windowWidthNow = () => windowWidth;

const HEX = /^#[0-9A-Fa-f]{6}$/;
const SWATCHES = {
  main: ["#D4EE5B", "#FFB020", "#FF6B6B", "#4FD1C5", "#60A5FA", "#F472B6"],
  second: ["#B9B3F8", "#A78BFA", "#38BDF8", "#34D399", "#FB923C", "#F472B6"],
  link: ["#6B4FD8", "#3B82F6", "#0EA5E9", "#10B981", "#F59E0B", "#EC4899"],
};
const ROWS = [["main", "Main (lime)"], ["second", "Second (lavender)"], ["link", "Links"]];
const stored = (text) => (HEX.test(String(text).trim()) ? String(text).trim().toUpperCase() : null);

export class Appearance {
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
    // Each sound's choice until Save: keep what settings says, use a chosen file, or go back to Original.
    this.sound = Object.fromEntries(SOUND_ROLES.map(([role]) => [role, { choice: { kind: "keep" }, error: null }]));
    this.saved = { enabled: true, loaded: false, blocked: null, done: null };
    this.saveError = null;
    this.busy = false;
    this.width = null; // the dialog's own width in window px (zoom included), from its last layout; null until reported
    // The worker photos as a draft: built-in names and our own copies (meoworc-avatar-<hash>.jpg|png). Nothing
    // changes until Save; removing a photo here only takes it out of this list.
    this.avatars = savedPhotos();
    this.avatarErrors = [];
    this.avatarBusy = false;
    // Focus handles for the remove buttons, made here (not in render): one per place in the row, at most 30.
    this.removeFocuses = typeof cx.focus_handle === "function" ? Array.from({ length: MAX_PHOTOS }, () => cx.focus_handle()) : [];
    // Keeps the photo row's scroll position so new photos can be brought into view.
    this.avatarScroll = typeof ScrollHandle?.new === "function" ? ScrollHandle.new() : null;
    if (checking()) this.saved = { ...this.saved, loaded: true }; // herdr-app check reads nothing and runs nothing
    else {
      cx.spawn(async (cx) => {
        try {
          const s = await readSounds();
          this.saved = { ...s, loaded: true };
        } catch { this.saved = { ...this.saved, loaded: true }; }
        cx.notify();
      });
      // Copies left over from a dialog closed without Cancel or Save are tidied now, keeping the saved list.
      cx.spawn(async () => { await sweepAvatars(savedPhotos()); }, { owner: null });
    }
  }

  /** Takes the photo at `index` out of the draft; the last one stays. */
  removeAvatar(index, cx) {
    if (this.busy || this.avatarBusy || this.avatars.length <= 1) return;
    this.avatars = this.avatars.filter((_p, i) => i !== index);
    cx.notify();
  }

  /** Back to the original photos: the ten of today, as a draft until Save. */
  resetPhotos(cx) {
    if (this.busy || this.avatarBusy) return;
    this.avatars = ORIGINAL_PHOTOS.slice();
    this.avatarErrors = [];
    this.avatarScroll?.scroll_to_item?.(0);
    cx.notify();
  }

  /** Opens the picker for any number of photos; good ones join the draft, refused ones are listed by name. */
  addPhotos(cx) {
    if (this.busy || this.avatarBusy || this.avatars.length >= MAX_PHOTOS) return;
    this.avatarBusy = true;
    cx.spawn(async (cx) => {
      try {
        const res = await choosePhotos(this.avatars);
        if (!res.cancelled) {
          const next = this.avatars.slice();
          let appended = 0;
          for (const file of res.added) if (!next.includes(file) && next.length < MAX_PHOTOS) { next.push(file); appended++; }
          this.avatars = next;
          this.avatarErrors = res.errors;
          // Bring the new photos into view: the row sits to their end.
          if (appended) this.avatarScroll?.scroll_to_item?.(next.length - 1);
        }
      } finally {
        this.avatarBusy = false;
        cx.notify();
      }
    });
  }

  /** Whether the example fits beside the colour rows at a measured width. The width Herdr reports is in
   *  window px, zoom included, so the zoom is taken out before it is compared. Until a width is known the
   *  example stacks, as with the safe 420-px dialog. */
  besideAt(width = this.width) {
    const z = Number(settings().zoom), zoom = Number.isFinite(z) && z > 0 ? z : 1;
    return width != null && width / zoom >= APPEARANCE_STACK_BELOW;
  }

  /** What the inputs mean right now: valid #RRGGBB, else the original for that colour. */
  draft() { return { main: ownColour(this.hex.main.value(), "main"), second: ownColour(this.hex.second.value(), "second"), link: ownColour(this.hex.link.value(), "link") }; }

  /** The live example follows the boxes at once. */
  preview() { setLook({ dark: isDark(), colours: this.draft() }); }

  /** Back to the original colours: all three boxes say so and the example shows them. */
  reset(cx) {
    this.hex.main.set_value(ORIGINAL.main); this.hex.second.set_value(ORIGINAL.second); this.hex.link.set_value(originalLink());
    this.preview(); cx.notify();
  }

  cancel(cx = null) {
    if (this.busy || this.avatarBusy) return; // a Save or a choice of photos under way finishes; Cancel waits, as a second Save does
    setLook({ dark: isDark(), colours: savedColours() }); // the example's preview is dropped; no sound or photo change
    // Copies made for the draft that are in no saved list go; saved photos stay.
    if (cx) cx.spawn(async () => { await dropDraftCopies(); }, { owner: null }); else dropDraftCopies().catch(() => {});
    closeOverlay(props().overlay);
  }

  /** What a sound row shows and plays: the chosen file (not saved yet), else the saved one, else Original. */
  soundOf(role) {
    const choice = this.sound[role].choice;
    if (choice.kind === "own") return { name: choice.file.name, own: true, play: choice.file.path, missing: false };
    if (choice.kind === "original") return { name: "Original", own: false, play: role, missing: false };
    const saved = this.saved[role];
    if (!saved) return { name: "Original", own: false, play: role, missing: false };
    return { name: baseName(saved.path), own: true, play: saved.path, missing: saved.missing };
  }

  choose(role, cx) {
    cx.spawn(async (cx) => {
      const r = await chooseSound();
      if (r.cancelled) return;
      if (r.error) this.sound[role].error = r.error;
      else { this.sound[role].choice = { kind: "own", file: r.file }; this.sound[role].error = null; }
      cx.notify();
    });
  }

  play(role, cx) {
    const shown = this.soundOf(role);
    if (shown.missing) return;
    if (!playOne(shown.play)) { this.sound[role].error = PLAY_ERROR; cx.notify(); }
  }

  original(role, cx) {
    this.sound[role].choice = { kind: "original" };
    this.sound[role].error = null;
    cx.notify();
  }

  /** Copies the chosen sounds, writes settings.json, saves the worker photos and then the colours. A failed Save
   *  changes nothing of the old settings or lists; copies made for the draft that are in no saved list go. */
  save(cx) {
    if (this.busy || this.avatarBusy) return;
    this.busy = true; this.saveError = null;
    cx.spawn(async (cx) => {
      const drafts = {};
      for (const [role] of SOUND_ROLES) {
        const c = this.sound[role].choice;
        drafts[role] = c.kind === "own" ? { kind: "own", path: c.file.path } : c.kind === "original" ? { kind: "original" } : { kind: "keep" };
      }
      let res;
      try { res = await saveSounds(drafts); } catch { res = { ok: false, error: SAVE_ERROR }; }
      if (!res.ok) {
        this.busy = false; this.saveError = res.error;
        dropDraftCopies().catch(() => {}); // no saved list changed: only unsaved copies go
        cx.notify(); return;
      }
      const av = await saveAvatars(this.avatars);
      if (!av.ok) { this.busy = false; this.saveError = av.error; dropDraftCopies().catch(() => {}); cx.notify(); return; }
      const link = stored(this.hex.link.value()), own = { main: stored(this.hex.main.value()), second: stored(this.hex.second.value()), link: link && link !== originalLink() ? link : null };
      setShared("meoworc.colours", own);
      setLook({ dark: isDark(), colours: own });
      this.busy = false;
      closeOverlay(props().overlay);
    });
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
    return v_flex().flex_none().gap(5)
      .child(div().text_size(12).text_color(C.label).child(label))
      .child(h_flex().flex_none().gap(6).items_center()
        .children(SWATCHES[row].map((hex) => this.swatch(row, hex, cx)))
        .child(Input.new(input).id(`${row}-hex`).h(32).flex_1().min_w(0).px(10).items_center().rounded(10).bg(C.soft).text_size(13).text_color(C.ink)))
      .when(Boolean(note), (el) => el.child(div().id(`${row}-note`).text_size(11.5).text_color(C.label).child(note)));
  }

  example(c, link, beside) {
    const mainInk = inkOnColour(c.main), secondInk = inkOnColour(c.second);
    return v_flex().id("colour-example").flex_none().when(beside, (el) => el.w(190)).when(!beside, (el) => el.w_full()).gap(8).p(12).rounded(14).bg(C.soft)
      .child(div().text_size(11.5).text_color(C.label).child("Example"))
      .child(h_flex().flex_wrap().gap(8).items_center()
        .child(h_flex().id("example-button").h(30).px(14).flex_none().items_center().rounded_full().bg(c.main).text_color(mainInk)
          .text_size(13).font_medium().accessibility_label("Example button").child("Button"))
        .child(h_flex().id("example-tag").h(22).px(9).flex_none().items_center().rounded_full().bg(c.second).text_color(secondInk)
          .text_size(11).font_semibold().accessibility_label("Example tag").child("Tag"))
        .child(h_flex().id("example-link").h(22).px(8).flex_none().items_center().rounded(6).bg(link.back).text_color(link.ink)
          .text_size(12.5).font_medium().underline().accessibility_label("Example link").child("Link")));
  }

  soundRow(role, label, cx) {
    const shown = this.soundOf(role), state = this.sound[role];
    return v_flex().id(`sound-${role}`).flex_none().gap(5)
      .child(h_flex().flex_none().gap(8).items_center()
        .child(v_flex().flex_1().min_w(0).gap(1)
          .child(div().text_size(12).text_color(C.label).child(label))
          .child(div().id(`sound-${role}-name`).text_size(13).font_medium().truncate().child(shown.name))
          .when(shown.missing, (el) => el.child(div().id(`sound-${role}-missing`).text_size(11.5).text_color(C.label).child(`${MISSING_NOTE} Choose Original or choose another file.`)))
          .when(Boolean(state.error), (el) => el.child(div().id(`sound-${role}-error`).text_size(11.5).text_color(C.ink).child(state.error))))
        .child(button(`sound-${role}-play`, "Play", { onClick: shown.missing ? undefined : (_e, cx) => this.play(role, cx) }))
        .child(button(`sound-${role}-choose`, "Choose file…", { onClick: (_e, cx) => this.choose(role, cx) }))
        .when(shown.own, (el) => el.child(button(`sound-${role}-original`, "Original", { onClick: (_e, cx) => this.original(role, cx) }))));
  }

  /** One photo of the row: round, about 48 px, with its own remove button unless it is the last one. */
  avatarCell(photo, i, cx) {
    const removable = this.avatars.length > 1;
    return v_flex().id(`avatar-${i}`).flex_none().items_center().gap(4).accessibility_label(`Photo ${i + 1}`)
      // A soft circle with a picture mark stands in until the photo is drawn, or when its file is missing.
      .child(h_flex().relative().size(48).flex_none().rounded_full()
        .child(h_flex().id(`avatar-fallback-${i}`).size(48).rounded_full().bg(C.soft).items_center().justify_center().child(icon("photo", 20, C.label)))
        .child(h_flex().absolute().inset_0().size(48).child(image(photoPath(photo)).size(48).rounded_full())))
      .when(removable, (el) => el.child(h_flex().id(`avatar-remove-${i}`).size(20).flex_none().items_center().justify_center().rounded_full().bg(C.soft).cursor_pointer()
        .hover((s) => s.bg(C.line)).tab_index(0).when(Boolean(this.removeFocuses[i]), (el) => el.track_focus(this.removeFocuses[i]))
        .accessibility_label(`Remove photo ${i + 1}`).tooltip(`Remove photo ${i + 1}`)
        .on_mouse_down("left", stop)
        .on_click((_e, cx) => this.removeAvatar(i, cx))
        .on_key_down((e, cx) => { if (["enter", "space", " "].includes(e.key)) { this.removeAvatar(i, cx); cx.stop_propagation(); } })
        .child(icon("close", 11, C.ink))));
  }

  /** The round "+" at the end of the row: adds photos through the file picker; rests when 30 are there. */
  addPhotoCell() {
    const full = this.avatars.length >= MAX_PHOTOS;
    return h_flex().id("avatars-add").size(48).flex_none().items_center().justify_center().rounded_full().bg(C.soft)
      .when(!full, (el) => el.cursor_pointer().hover((s) => s.bg(C.line)).on_mouse_down("left", stop).on_click((_e, cx) => this.addPhotos(cx)))
      .when(full, (el) => el.opacity(0.45))
      .accessibility_label(full ? FULL_LIST : "Add photos").tooltip(full ? FULL_LIST : "Add photos")
      .child(icon("plus", 18, C.ink));
  }

  /** A part's heading: semibold ink at 12.5, so Colours, Sounds and Worker photos stand out quietly. */
  partHead(id, label) {
    return div().id(id).flex_none().text_size(12.5).font_semibold().text_color(C.ink).child(label);
  }

  /** A hairline between two parts, with the body's gap around it: one sees that more follows below. */
  partLine(id) {
    return div().id(id).flex_none().h(1).w_full().bg(C.line);
  }

  render(cx) {
    const c = this.draft(), link = linkColours(c.link);
    const beside = this.besideAt();
    const colourRows = (grow) => v_flex().gap(10).min_w(0).when(grow, (el) => el.flex_1())
      .child(this.row("main", ROWS[0][1], cx))
      .child(this.row("second", ROWS[1][1], cx))
      .child(this.row("link", ROWS[2][1], cx, "For link buttons and badges. Links inside messages keep the original colour."));
    return v_flex().id("appearance-dialog").size_full().min_h(0).p(20).gap(12).rounded(22).bg(C.surface).text_color(C.ink)
      // Redraw only when the layout crosses the limit (unknown or narrow: stacked; wide: beside), never on
      // every layout pass: a redraw reports the same width again and changes nothing.
      .on_size_change(({ width }, cx) => {
        const was = this.besideAt();
        this.width = width;
        if (this.besideAt() !== was) cx.notify();
      })
      .child(div().id("appearance-title").flex_none().text_size(18).font_semibold().child("Appearance"))
      // The rows scroll inside the dialog when the window is short; the buttons stay below. The bar shows
      // whenever scrolling is possible, so a cut row looks like scrolling and not like a broken box.
      .child(v_flex().id("appearance-body").flex_1().min_h(0).gap(12).overflow_y_scrollbar().mode("always")
        .child(this.partHead("colours-section", "Colours"))
        // Wide: the example stands beside the colours, which keeps the dialog short. Narrow: it goes under them
        // and takes the width, so the six swatches and the box are never squeezed against it.
        .when(beside, (el) => el.child(h_flex().flex_none().gap(16).items_start()
          .child(colourRows(true))
          .child(this.example(c, link, true))))
        .when(!beside, (el) => el.child(v_flex().flex_none().w_full().gap(12)
          .child(colourRows(false))
          .child(this.example(c, link, false))))
        // Back to the original colours sits under the Colours part; the footer keeps only Cancel and Save.
        .child(h_flex().flex_none().gap(8).items_center()
          .child(pill("appearance-reset", "Back to the original colours", { bg: C.soft, fg: C.ink, height: 30, onClick: (_e, cx) => this.reset(cx) })))
        .child(this.partLine("part-line-sounds"))
        .child(this.partHead("sounds-section", "Sounds"))
        .child(div().id("sounds-note").flex_none().text_size(11.5).text_color(C.label).child("Sounds are a Herdr setting for all of Herdr, not only this layout."))
        .when(this.saved.enabled === false, (el) => el.child(div().id("sounds-off").flex_none().text_size(11.5).text_color(C.label)
          .child("Sounds are off in Herdr. Turn them on in Herdr's Settings > Alerts.")))
        .children(SOUND_ROLES.map(([role, label]) => this.soundRow(role, label, cx)))
        .child(this.partLine("part-line-avatars"))
        // The photos' heading and its Back to the original photos on one line; the + stays outside the scrolled row.
        .child(h_flex().id("avatars-head").flex_none().gap(8).items_center()
          .child(div().id("avatars-section").flex_1().min_w(0).truncate().text_size(12.5).font_semibold().text_color(C.ink).child("Worker photos"))
          .child(h_flex().flex_none().child(pill("avatars-original", "Back to the original photos", { bg: C.soft, fg: C.ink, height: 30, onClick: (_e, cx) => this.resetPhotos(cx) }))))
        .child(h_flex().id("avatar-bar").flex_none().gap(8).items_start()
          .child(h_flex().id("avatar-row").flex_1().min_w(0).gap(8).items_start().overflow_x_scroll()
            .when(Boolean(this.avatarScroll), (el) => el.track_scroll(this.avatarScroll))
            .children(this.avatars.map((photo, i) => this.avatarCell(photo, i, cx))))
          .child(this.addPhotoCell()))
        .child(div().id("avatars-rule").flex_none().text_size(11.5).text_color(C.label).child(PHOTO_RULE))
        .child(div().id("avatars-note").flex_none().text_size(11.5).text_color(C.label).child(PHOTO_NOTE))
        .when(this.avatars.length === 1, (el) => el.child(div().id("avatars-keep-one").flex_none().text_size(11.5).text_color(C.label).child(KEEP_ONE)))
        .children(this.avatarErrors.map((text, i) => div().id(`avatars-error-${i}`).flex_none().text_size(11.5).text_color(C.ink).child(text)))
        .when(Boolean(this.saveError), (el) => el.child(div().id("appearance-error").flex_none().text_size(11.5).text_color(C.ink).child(this.saveError))))
      // The footer keeps only Cancel and Save.
      .child(h_flex().id("appearance-buttons").flex_none().gap(8).items_center()
        .child(div().flex_1())
        .child(pill("appearance-cancel", "Cancel", { bg: C.soft, fg: C.ink, height: 34, onClick: (_e, cx) => this.cancel(cx) }))
        .child(pill("appearance-save", "Save", { bg: C.primary, fg: C.primaryFg, hover: C.primaryHover, height: 34, onClick: (_e, cx) => this.save(cx) })));
  }
}
