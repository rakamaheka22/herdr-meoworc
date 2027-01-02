import { appHome, panes, spaces } from "herdr";
import { WebSocket } from "websocket";
import { extras, held, servers } from "./preview-model.js";
import { platformKind, runShell, slash } from "./platform.js";

// One tab of a hidden browser, driven over its DevTools protocol. It sends the page as pictures whenever the page changes, and takes
// the mouse and the keyboard back. Adapted from Over9k (MIT, see LICENSE-over9k.txt).
const script = (...args) => runShell([slash(`${appHome()}/mods/meoworc/preview.sh`), ...args.map(slash)], { timeout: 20_000 });
const profile = () => slash(`${appHome()}/data/meoworc/browser`);

/** What listens on this computer from inside the folders of the open workers. */
export async function devServers() {
  const folders = [...new Set([...spaces().map((s) => s.folder), ...panes().map((p) => p.cwd)])].filter((f) => f && f.split("/").length > 3);
  return folders.length ? servers((await script("servers", ...folders)).stdout) : [];
}

export class Tab {
  static async open() {
    const { code, stdout } = await script("start", profile());
    if (code === 3 && platformKind() === "windows") throw new Error("The preview does not work on Windows yet.");
    if (code === 3) throw new Error("The preview needs Chrome, Chromium, Brave or Edge on this computer.");
    if (code !== 0 && platformKind() === "windows") throw new Error("The preview does not work on Windows yet.");
    if (code !== 0) throw new Error("The preview's browser did not start.");
    const base = `http://127.0.0.1:${stdout.trim()}`;
    const tab = await (await fetch(`${base}/json/new?about:blank`, { method: "PUT" })).json();
    const it = new Tab(base, tab.id, tab.webSocketDebuggerUrl);
    await it.connect();
    it.alone(); // the browser may still run with an earlier tab, as when this mod was reloaded
    return it;
  }

  constructor(base, id, url) {
    this.base = base;
    this.id = id;
    this.url = url;
    this.last = 0;
    this.closed = false;
  }

  /** Opens the line to the page, also after it was cut. What was set up over the old one is gone. */
  async connect() {
    this.socket = await WebSocket.connect(this.url);
    this.queue = Promise.resolve();
    this.buttons = 0;
    this.send("Page.enable");
    if (this.size) this.resize(this.size);
  }

  /** Closes every other page. The preview shows one. */
  async alone() {
    try { for (const id of extras(await (await fetch(`${this.base}/json/list`)).json(), this.id)) await fetch(`${this.base}/json/close/${id}`); } catch { /* it ends with the browser */ }
  }

  /** Shows here what the page wanted to open in a new window. That one took the front, and the size with it. */
  async instead(go) {
    await this.alone();
    this.send("Page.bringToFront");
    this.resize(this.size);
    go();
  }

  /** Sends a command and gives its number. Its answer comes from `read`, like everything else. */
  send(method, params = {}) {
    const id = ++this.last;
    const { socket } = this;
    if (!this.closed) this.queue = this.queue.then(() => socket.write(JSON.stringify({ id, method, params }))).catch(() => {});
    return id;
  }

  /** The next message. Fails once the tab is gone. */
  async read() {
    const m = await this.socket.read();
    return JSON.parse(typeof m === "string" ? m : String.fromCharCode(...m));
  }

  resize(size) {
    this.size = size;
    this.send("Emulation.setDeviceMetricsOverride", { width: size.width, height: size.height, deviceScaleFactor: size.scale, mobile: size.mobile });
    if (this.watched) this.watch(true); // with the new limit
  }

  /** Pictures come only while somebody looks. */
  watch(on) {
    this.watched = on;
    this.send(on ? "Page.startScreencast" : "Page.stopScreencast", on ? { format: "jpeg", quality: 80, everyNthFrame: 1, maxWidth: Math.ceil(this.size.width * this.size.scale), maxHeight: Math.ceil(this.size.height * this.size.scale) } : {});
  }

  go(url) { return this.send("Page.navigate", { url }); }
  step(by) { this.send("Runtime.evaluate", { expression: `history.go(${by})` }); }

  /** `at` in the page's own pixels. */
  mouse(type, at, { button = "none", clicks = 0, modifiers } = {}) {
    const bit = button === "right" ? 2 : 1;
    if (type === "mousePressed") this.buttons |= bit;
    if (type === "mouseReleased") this.buttons &= ~bit;
    this.send("Input.dispatchMouseEvent", { type, ...at, button, buttons: this.buttons, clickCount: clicks, modifiers: held(modifiers) });
  }

  wheel(at, x, y, modifiers) { this.send("Input.dispatchMouseEvent", { type: "mouseWheel", ...at, deltaX: x, deltaY: y, modifiers: held(modifiers) }); }
  key(type, fields, commands) { this.send("Input.dispatchKeyEvent", { type, ...fields, ...(commands ? { commands } : {}) }); }

  /** Ends the browser. */
  close() {
    if (this.closed) return Promise.resolve();
    this.closed = true;
    this.socket.close().catch(() => {});
    return script("quit", profile());
  }
}
