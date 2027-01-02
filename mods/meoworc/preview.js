import { div, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { appHome, checking, focused, layout, run, setShared, shared, window } from "herdr";
import { Buffer } from "buffer";
import { unlink, writeFile } from "fs/promises";
import { C, originalLook } from "./palette.js";
import { address, keyFields, pageSize, ring, shortAddress, steady } from "./preview-model.js";
import { devServers, Tab } from "./preview-browser.js";
import { findNode, icon, page, TextBox } from "./ui.js";

// A page of the web app somebody works on, beside every page. Adapted from Over9k's preview (MIT, see LICENSE-over9k.txt).

// Pictures are files. Herdr drops a changed one about 0.1 s after the write and reads it again, so each waits below the one on show until
// that is over, and none is written again soon.
const SLOTS = 10, SETTLE = 140, EVERY = 66;
const picture = (i) => `mods/meoworc-screen/frame-${i}.jpg`;
const FORGET = 120_000; // ms out of sight after which the browser ends
const LINE = 40; // pixels in a line, for a wheel that counts lines
const AT = "meoworc.preview"; // { url, phone }, as the person chose

export const previewOpen = () => { const node = findNode(layout(), "preview"); return node !== null && node.hidden !== true; };

/** Opens or closes the preview. The keyboard goes back to the terminal on show. */
export function togglePreview() {
  if (!previewOpen()) return run("layout.show", { id: "preview" });
  run("layout.hide", { id: "preview" });
  const at = focused(), terminal = page() === "work" ? at?.terminal : page() === "board" ? at?.agent : null;
  if (terminal) run("pane.focus", { terminal });
}

const wait = (cx, ms) => new Promise((done) => cx.timer.after(ms, () => done()));

export class Preview {
  constructor(cx) {
    this.focus = cx.focus_handle();
    this.box = new TextBox("localhost:3000", (cx) => this.enter(cx));
    this.stack = []; // slots with a picture, the last on top
    this.slot = this.due = this.retry = this.seen = 0;
    this.state = "empty"; // or opening, live, unreachable, failed
    this.servers = [];
    this.tab = this.size = this.frame = this.at = this.pressed = null;
    // The pages' keyboard guards run in other copies of this mod, and only this reaches them all.
    globalThis.modernBentoPreview = () => previewOpen() && (this.focus.is_focused() || this.box.typing.on());
    this.fill();
    if (checking()) return;
    cx.spawn((cx) => this.live(cx));
    cx.timer.every(300, (cx) => this.tick(cx));
  }

  choice() { return shared(AT) ?? {}; }
  hidden() { return !previewOpen() || window()?.visible === false; }

  /** The bar says where the page is, unless somebody types there. */
  fill() {
    const text = shortAddress(this.at ?? this.choice().url);
    if (!this.box.typing.focused && this.box.value !== text) this.box.value = text;
  }

  open(url, cx) {
    setShared(AT, { ...this.choice(), url });
    this.wanted = url;
    this.at = null;
    this.problem = null;
    if (this.tab) this.go(this.tab, url, cx);
    cx.notify();
  }

  enter(cx) {
    const typed = this.box.value, url = address(typed);
    if (!url && typed.trim()) { this.problem = "That is not the address of a page."; return cx.notify(); }
    this.focus.focus();
    this.open(url, cx);
    this.box.value = shortAddress(url);
  }

  set(state, cx, says = null) {
    if (this.state === state && this.says === says) return;
    this.state = state;
    this.says = says;
    cx.notify();
  }

  async live(cx) {
    while (!this.closed) {
      const { url } = this.choice();
      if (this.hidden() || !this.frame) { await wait(cx, 300); continue; }
      if (!url) {
        this.set("empty", cx);
        const found = await devServers().catch(() => []);
        if (JSON.stringify(found) !== JSON.stringify(this.servers)) { this.servers = found; cx.notify(); }
        await wait(cx, 3000);
        continue;
      }
      try { await this.show(url, cx); } catch (e) {
        if (this.closed) return;
        this.set("failed", cx, e?.message ?? String(e));
        await wait(cx, 4000);
      }
    }
  }

  /** Keeps one tab until it is not wanted any more. */
  async show(url, cx) {
    this.set("opening", cx, `Opening ${shortAddress(url)}…`);
    await this.ending;
    const tab = await Tab.open();
    if (this.closed) return tab.close();
    this.tab = tab;
    this.size = this.pressed = this.main = this.next = null;
    this.crashed = false;
    try {
      this.fit(tab);
      tab.watch(true);
      this.go(tab, this.choice().url ?? url, cx);
      await steady({
        read: () => tab.read(), hear: (m) => this.hear(tab, m, cx), alive: () => this.tab === tab && !this.crashed, wait: (ms) => wait(cx, ms), now: () => Date.now(),
        again: async () => { await tab.connect(); this.pressed = this.next = null; if (this.state !== "live") this.go(tab, this.wanted, cx); }, // its answer may be lost
      });
    } catch (e) {
      if (this.tab === tab) throw new Error("The preview's browser stopped answering. Starting it again…", { cause: e }); // else it was closed here
    } finally {
      if (this.tab === tab) this.tab = null;
      await Promise.all([this.ending, tab.close()]);
      const old = this.stack;
      this.stack = [];
      cx.notify();
      await wait(cx, SETTLE * 2); // a picture may still be on its way up
      this.stack = [];
      for (const i of new Set([...old, this.slot])) await unlink(`${appHome()}/${picture(i)}`).catch(() => {}); // what the page showed is not kept
    }
    if (this.crashed) throw new Error("The page crashed. Opening it again…");
  }

  hear(tab, m, cx) {
    if (m.method === "Page.screencastFrame") {
      this.next?.done(); // an older one that was not drawn yet
      this.next = { data: m.params.data, done: () => tab.send("Page.screencastFrameAck", { sessionId: m.params.sessionId }) };
      this.paint(cx);
    } else if (m.id && m.id === this.asked) {
      const failed = m.result?.errorText;
      if (failed && failed !== "net::ERR_ABORTED") {
        this.retry = Date.now() + 2000;
        this.set("unreachable", cx, `${shortAddress(this.wanted)} cannot be reached. Start its server and it shows here.`);
      } else if (this.state === "unreachable") this.set("opening", cx, `Opening ${shortAddress(this.wanted)}…`);
    } else if (m.id && m.id === this.copying) {
      const text = m.result?.result?.value;
      if (text) cx.write_to_clipboard(text);
    } else if (m.method === "Page.frameNavigated" && !m.params.frame.parentId) {
      this.main = m.params.frame.id;
      this.moved(m.params.frame.url, cx);
    } else if (m.method === "Page.navigatedWithinDocument" && m.params.frameId === this.main) this.moved(m.params.url, cx);
    else if (m.method === "Page.windowOpen") {
      const { url } = m.params;
      cx.timer.after(150, (cx) => tab.instead(() => { if (this.tab === tab && address(url) === url) this.go(tab, url, cx); }));
    }
    else if (m.method === "Page.javascriptDialogOpening") { // a page stands still until its question is answered
      const { type, message } = m.params;
      tab.send("Page.handleJavaScriptDialog", { accept: type === "alert" || type === "beforeunload" });
      this.problem = type === "beforeunload" ? null : `The page ${type === "alert" ? "says" : "asked, and got no for an answer"}: ${message.slice(0, 200)}`;
      cx.notify();
    } else if (m.method === "Inspector.targetCrashed") this.crashed = true;
  }

  /** Draws the newest picture, one at a time. The browser is told after each, so it sends no more than can be shown. */
  async paint(cx) {
    if (this.painting) return;
    this.painting = true;
    try {
      while (this.next) {
        if (this.due > Date.now()) await wait(cx, this.due - Date.now());
        const { data, done } = this.next ?? {};
        this.next = null;
        // While a page cannot be reached, the pictures are the browser's own page about it.
        if (data && !this.retry && this.state !== "unreachable") await this.draw(data, cx).catch(() => {});
        done?.();
      }
    } finally { this.painting = false; }
  }

  async draw(data, cx) {
    const slot = this.slot;
    this.slot = (slot + 1) % SLOTS;
    this.due = Date.now() + EVERY;
    await writeFile(`${appHome()}/${picture(slot)}`, Buffer.from(data, "base64"));
    cx.timer.after(SETTLE, (cx) => {
      this.stack = ring(this.stack, slot);
      if (this.tab && !this.retry && this.state !== "live") this.set("live", cx);
      cx.notify();
    });
  }

  /** The page went somewhere by itself. That is shown, and not kept. */
  moved(url, cx) {
    if (!/^https?:/.test(url)) return;
    this.at = url;
    this.fill();
    cx.notify();
  }

  go(tab, url, cx) {
    this.wanted = url;
    this.retry = 0;
    this.asked = tab.go(url);
    if (this.state !== "live") this.set("opening", cx, `Opening ${shortAddress(url)}…`);
  }

  fit(tab) {
    const want = pageSize(this.frame, this.choice().phone === true, window()?.scale_factor ?? 2), key = JSON.stringify(want);
    if (key === JSON.stringify(this.size)) return;
    if (this.size && this.fitting !== key) { this.fitting = key; return; } // still being dragged
    this.size = want;
    tab.resize(want);
  }

  /** What the loop cannot see while it waits for the page. */
  tick(cx) {
    this.fill();
    const { tab } = this, now = Date.now(), hidden = this.hidden();
    if (!hidden) this.seen = now;
    if (!tab) return;
    if (!this.choice().url || now - this.seen > FORGET) {
      this.tab = null;
      this.ending = tab.close();
      return;
    }
    if (tab.watched === hidden) tab.watch(!hidden);
    if (hidden) return;
    this.fit(tab);
    if (this.retry && now >= this.retry) { this.retry = 0; this.asked = tab.go(this.wanted); }
  }

  close() {
    this.closed = true;
    const { tab } = this;
    this.tab = null;
    return tab?.close();
  }

  /** The pointer in the page's own pixels. */
  point(e) {
    const p = e.local_position, b = e.bounds, part = (n, all) => Math.min(1, Math.max(0, n / all));
    return p && b && this.size ? { x: Math.round(part(p.x, b.width) * this.size.width), y: Math.round(part(p.y, b.height) * this.size.height) } : null;
  }

  keyDown(e, cx) {
    const { tab } = this, m = e.modifiers;
    if (!tab) return;
    if (window()?.platform === "macos" ? m.platform : m.control && !m.alt) {
      const edit = (code, name) => tab.key("rawKeyDown", { key: e.key, code: `Key${e.key.toUpperCase()}`, windowsVirtualKeyCode: code }, [name]);
      const act = {
        v: () => { const text = cx.read_from_clipboard(); if (text) tab.send("Input.insertText", { text }); },
        c: () => { this.copying = tab.send("Runtime.evaluate", { expression: "String(getSelection())", returnByValue: true }); },
        x: () => { act.c(); edit(88, "cut"); },
        a: () => edit(65, "selectAll"), z: () => edit(90, m.shift ? "redo" : "undo"),
        r: () => this.reload(), l: () => this.box.focus(), "[": () => tab.step(-1), "]": () => tab.step(1),
      };
      if (!Object.hasOwn(act, e.key)) return; // Herdr's own
      act[e.key]();
      return cx.stop_propagation();
    }
    const fields = m.platform ? null : keyFields(e);
    if (!fields) return;
    cx.stop_propagation();
    tab.key(fields.text ? "keyDown" : "rawKeyDown", fields);
  }

  keyUp(e, cx) {
    const fields = e.modifiers.platform ? null : keyFields(e);
    if (!fields || !this.tab) return;
    cx.stop_propagation();
    this.tab.key("keyUp", { ...fields, text: undefined });
  }

  reload() {
    this.problem = null;
    if (this.state === "unreachable") this.retry = 1; else this.tab?.send("Page.reload");
  }

  screen(w, h) {
    const press = (type, button) => (e) => {
      const at = this.point(e);
      if (type === "mousePressed") this.focus.focus(); else if (this.pressed !== button) return;
      if (!at || !this.tab) return;
      this.pressed = type === "mousePressed" ? button : null;
      this.pointer = at;
      this.tab.mouse(type, at, { button, clicks: e.click_count ?? 1, modifiers: e.modifiers });
    };
    let el = div().id("preview-page").relative().w(w).h(h).flex_none().overflow_hidden().children(this.stack.map((i) => image(picture(i)).absolute().top(0).left(0).w(w).h(h)));
    for (const button of ["left", "right"]) el = el.on_mouse_down(button, press("mousePressed", button)).on_mouse_up(button, press("mouseReleased", button));
    return el.on_mouse_move((e) => {
      const at = this.point(e);
      if (at) this.tab?.mouse("mouseMoved", this.pointer = at, { button: this.pressed ?? "none", modifiers: e.modifiers });
    }).on_hover((over) => { // let go outside the page
      if (over || !this.pressed) return;
      this.tab?.mouse("mouseReleased", this.pointer, { button: this.pressed, clicks: 1 });
      this.pressed = null;
    }).on_scroll_wheel((e) => {
      const at = this.point(e), by = e.delta_lines ? { x: e.delta_lines.x * LINE, y: e.delta_lines.y * LINE } : e.delta;
      if (at) this.tab?.wheel(at, -by.x, -by.y, e.modifiers);
    });
  }

  /** No address yet: the servers that run now. */
  welcome() {
    return v_flex().size_full().p(20).items_center().justify_center().gap(10)
      .child(icon("globe", 24, C.label)).child(div().text_size(16).font_medium().child("Preview a web app"))
      .child(div().max_w(280).text_center().text_size(12.5).text_color(C.label).child("Type its address above. 3000 is enough for localhost:3000."))
      .when(this.servers.length > 0, (el) => el.child(div().pt(6).text_size(12).text_color(C.label).child("Running in your workers' folders"))
        .children(this.servers.slice(0, 6).map((s) => h_flex().id(`preview-server-${s.port}`).h(34).px(14).gap(8).items_center().rounded_full().bg(C.card).text_size(12.5).cursor_pointer().hover((x) => (originalLook() ? x.opacity(0.8) : x.bg(C.soft)))
          .on_click((_e, cx) => { this.open(`http://localhost:${s.port}`, cx); this.fill(); }).child(div().font_medium().child(`localhost:${s.port}`)).child(div().text_color(C.label).child(s.command)))));
  }

  tool(id, glyph, label, onClick, on = false) {
    return h_flex().id(`preview-${id}`).size(30).flex_none().items_center().justify_center().rounded_full().tooltip(label).accessibility_label(label).bg(on ? C.charcoal : C.card)
      .when(Boolean(onClick), (el) => el.cursor_pointer().hover((s) => s.bg(on ? C.charcoal : C.soft)).on_click(onClick)).when(!onClick, (el) => el.opacity(0.35))
      .child(icon(glyph, 16, on ? C.card : C.charcoal));
  }

  render() {
    this.box.typing.begin();
    const { url, phone = false } = this.choice(), { tab, frame } = this, live = this.state === "live" && Boolean(url), size = this.size ?? { width: 1, height: 1 };
    const fit = frame ? Math.min(frame.width / size.width, frame.height / size.height, 1) : 1;
    const act = (work) => (tab ? (_e, cx) => { work(cx); cx.notify(); } : null);
    return v_flex().size_full().min_h(0).p(10).gap(10).text_color(C.charcoal)
      .child(h_flex().flex_none().gap(2).items_center()
        .child(this.tool("back", "back", "Back", act(() => tab.step(-1)))).child(this.tool("forward", "forward", "Forward", act(() => tab.step(1))))
        .child(this.tool("reload", "refresh", "Reload", act(() => this.reload()))).child(div().flex_1())
        .child(this.tool("phone", "phone", phone ? "Phone size is on" : "Show at a phone's size", (_e, cx) => { setShared(AT, { ...this.choice(), phone: !phone }); cx.notify(); }, phone))
        .child(this.tool("open", "arrow", "Open in your browser", url ? (_e, cx) => cx.open_url(this.at ?? url) : null))
        .child(this.tool("close", "close", "Close the preview", () => togglePreview())))
      .child(this.box.draw().flex_none())
      .when(Boolean(this.problem), (el) => el.child(div().id("preview-problem").flex_none().px(14).py(8).rounded(16).bg(C.main).text_color(C.mainInk).text_size(12.5).cursor_pointer()
        .on_click((_e, cx) => { this.problem = null; cx.notify(); }).child(this.problem ?? "")))
      .child(v_flex().id("preview-frame").flex_1().min_h(0).items_center().justify_center().rounded(14).overflow_hidden().bg(C.soft).track_focus(this.focus)
        .on_size_change((to, cx) => { this.frame = to; cx.notify(); }).on_key_down((e, cx) => this.keyDown(e, cx)).on_key_up((e, cx) => this.keyUp(e, cx))
        .child(!url ? this.welcome() : live ? this.screen(Math.round(size.width * fit), Math.round(size.height * fit))
          : div().max_w(300).text_center().text_size(12.5).text_color(C.label).child(this.says ?? "")));
  }
}
