import { div } from "gpui-kit";
import { h_flex, Input, InputState, v_flex } from "gpui-base";
import { checking, closeOverlay, home, openOverlay, props } from "herdr";
import { C } from "./palette.js";
import { shortFolder } from "./model.js";
import { createHarness, obsidianVaults, pickVault } from "./harness.js";
import { pill } from "./ui.js";

export const openSetup = () =>
  openOverlay({ mod: "modern-bento", kind: "dialog", frame: "none", width: 460, height: 440, props: { part: "setup" } });

/** Asks where the coordinator's notes go. */
export class Setup {
  constructor(cx) {
    this.vaults = [];
    this.vault = null;
    this.error = "";
    this.busy = false;
    this.name = InputState.new({ value: "AI Harness", placeholder: "Folder name" });
    this.name.on("change", (_e, cx) => { this.error = ""; cx.notify(); });
    this.name.on("submit", (_e, cx) => cx.spawn(async (cx) => this.create(cx)));
    if (checking()) return;
    this.name.focus();
    cx.spawn(async (cx) => {
      this.vaults = await obsidianVaults();
      this.vault = this.vaults[0] ?? null;
      cx.notify();
    });
  }

  async other(cx) {
    const folder = await pickVault();
    if (!folder) return;
    if (!this.vaults.includes(folder)) this.vaults = [...this.vaults, folder];
    this.vault = folder;
    this.error = "";
    cx.notify();
  }

  async create(cx) {
    if (this.busy || !this.vault) return;
    this.busy = true;
    cx.notify();
    try {
      await createHarness(this.vault, this.name.value());
      closeOverlay(props().overlay);
    } catch (e) {
      this.error = e.message;
    }
    this.busy = false;
    cx.notify();
  }

  option(path) {
    const on = path === this.vault;
    return h_flex().id(`vault-${path}`).flex_none().h(40).px(12).gap(10).items_center().rounded(14).bg(on ? C.lime : C.soft).cursor_pointer()
      .accessibility_label(`${path}${on ? ", chosen" : ""}`).tooltip(path).on_click((_e, cx) => { this.vault = path; this.error = ""; cx.notify(); })
      .child(div().flex_none().text_size(13.5).font_medium().child(path.split("/").pop()))
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(on ? C.charcoal : C.label).child(shortFolder(path, home())));
  }

  render() {
    const label = (text) => div().text_size(12).text_color(C.label).child(text);
    return v_flex().size_full().p(22).gap(12).rounded(22).bg(C.card).text_color(C.charcoal)
      .child(div().text_size(20).font_semibold().child("Where should notes go?"))
      .child(div().text_size(13).text_color(C.label).child("Plans, questions and what your agents learn are kept in one new folder in your vault. Your own notes are left alone."))
      .child(label("Vault"))
      .child(v_flex().id("vaults").flex_1().min_h(0).gap(6).overflow_y_scrollbar().mode("hover").children(this.vaults.map((v) => this.option(v)))
        .child(h_flex().id("vault-other").flex_none().h(36).px(12).items_center().rounded(14).cursor_pointer().hover((s) => s.bg(C.soft))
          .text_size(13).on_click((_e, cx) => cx.spawn(async (cx) => this.other(cx))).child("Choose another folder…")))
      .child(label("New folder in it"))
      .child(Input.new(this.name).h(40).px(14).items_center().rounded(14).bg(C.soft).text_size(13.5).text_color(C.charcoal))
      .when(Boolean(this.error), (el) => el.child(div().text_size(12.5).font_medium().child(this.error)))
      .child(h_flex().flex_none().justify_end().gap(8)
        .child(pill("setup-cancel", "Cancel", { bg: C.soft, fg: C.charcoal, onClick: () => closeOverlay(props().overlay) }))
        .child(pill("setup-create", this.busy ? "Creating…" : "Create folder", { bg: this.vault ? C.charcoal : C.muted, fg: C.card, onClick: (_e, cx) => cx.spawn(async (cx) => this.create(cx)) })));
  }
}
