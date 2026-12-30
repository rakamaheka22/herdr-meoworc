// The browser preview's rules. No imports, so Node can test it. Adapted from Over9k (MIT, see LICENSE-over9k.txt).

const HERE = /^(localhost|127\.|0\.0\.0\.0|\[::1\]|10\.|192\.168\.|[^/]*\.local(host)?(?=[:/]|$))/i;

/** What the person typed as the address of a page, or null. "3000" is this computer, a bare domain is https. */
export function address(typed) {
  const s = (typed ?? "").trim();
  if (!s || /\s/.test(s)) return null;
  if (/^\d{2,5}(\/|$)/.test(s)) return `http://localhost:${s}`;
  if (/^https?:\/\/./i.test(s)) return s;
  if (/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(s)) return null; // files, scripts and the browser's own pages
  return `${HERE.test(s) || /^[^/.]+(:\d+)?(\/|$)/.test(s) ? "http" : "https"}://${s}`;
}

/** An address as the bar shows it. */
export const shortAddress = (url) => (url ?? "").replace(/^http:\/\//, "").replace(/^([^/]+)\/$/, "$1");

const PHONE = { width: 390, height: 844 };
const MOST = 3.2e6; // points in one picture: more takes a lot of memory

/** The page's size in its own pixels, and how many of the screen's go into one. */
export function pageSize(frame, phone, dense) {
  const width = phone ? PHONE.width : Math.max(160, Math.floor(frame.width)), height = phone ? PHONE.height : Math.max(160, Math.floor(frame.height));
  return { width, height, scale: Math.max(1, Math.min(dense, Math.floor(Math.sqrt(MOST / (width * height)) * 4) / 4)), mobile: phone };
}

/** Tabs that the page of tab `id` opened as new windows: nobody sees them. */
export const extras = (tabs, id) => tabs.filter((t) => t.type === "page" && t.id !== id && t.url !== "about:blank" && /^[\w-]+$/.test(t.id)).map((t) => t.id);

/** The order the pictures lie in, bottom to top, with one put on top. */
export const ring = (stack, slot) => [...stack.filter((i) => i !== slot), slot];

const CALM = 10_000; // ms without a cut after which earlier ones are forgotten
const CUTS = 8;

/** Hears every message until `alive()` says no. Herdr cuts a line on which messages wait for about 0.3 s, as when a page full of
 *  adverts loads while something else is drawn. So `hear` is never waited for, and a cut line is opened again: the page
 *  behind it goes on meanwhile. Fails when `again` does, or when the line is cut over and over. */
export async function steady({ read, hear, again, alive, wait, now }) {
  let cuts = 0, last = -Infinity;
  while (alive()) {
    try { hear(await read()); } catch (e) {
      if (!alive()) return;
      cuts = now() - last > CALM ? 1 : cuts + 1;
      last = now();
      if (cuts > CUTS) throw e;
      await wait(50 * cuts);
      if (alive()) await again();
    }
  }
}

const AGENT = /^(\d+\.\d|claude|codex|opencode|antigravity|agy|gemini)/i; // Claude Code goes by its version

/** From preview.sh servers: "port program" on each line. Agents listen too, and show no page. */
export function servers(text) {
  const seen = new Map();
  for (const line of text.split("\n")) {
    const [, port, command] = /^(\d+) (.+)$/.exec(line.trim()) ?? [];
    if (port && !AGENT.test(command) && !seen.has(port)) seen.set(port, { port: Number(port), command });
  }
  return [...seen.values()];
}

// Herdr's name of a key -> the browser's `key`, `code`, number, and the text it types.
const KEYS = {
  enter: ["Enter", "Enter", 13, "\r"], tab: ["Tab", "Tab", 9], escape: ["Escape", "Escape", 27], space: [" ", "Space", 32, " "],
  backspace: ["Backspace", "Backspace", 8], delete: ["Delete", "Delete", 46], home: ["Home", "Home", 36], end: ["End", "End", 35],
  left: ["ArrowLeft", "ArrowLeft", 37], up: ["ArrowUp", "ArrowUp", 38], right: ["ArrowRight", "ArrowRight", 39], down: ["ArrowDown", "ArrowDown", 40],
  pageup: ["PageUp", "PageUp", 33], pagedown: ["PageDown", "PageDown", 34],
};
const SIGNS = { "-": ["Minus", 189], "=": ["Equal", 187], "[": ["BracketLeft", 219], "]": ["BracketRight", 221], "\\": ["Backslash", 220], ";": ["Semicolon", 186],
  "'": ["Quote", 222], "`": ["Backquote", 192], ",": ["Comma", 188], ".": ["Period", 190], "/": ["Slash", 191] };

/** Held keys as the browser counts them. */
export const held = (m) => (m?.alt ? 1 : 0) | (m?.control ? 2 : 0) | (m?.platform ? 4 : 0) | (m?.shift ? 8 : 0);

/** A key press for the browser, or null for a key a page has no use for. */
export function keyFields({ key = "", key_char: typed, modifiers: m }) {
  const chord = m?.control || m?.platform, named = KEYS[key];
  if (named) return { key: named[0], code: named[1], windowsVirtualKeyCode: named[2], text: chord ? undefined : named[3], modifiers: held(m) };
  if ([...key].length !== 1) return null;
  const text = typed ?? (m?.shift ? key.toUpperCase() : key), plain = /^[a-z0-9]$/i.test(key);
  return { key: text, code: plain ? `${/\d/.test(key) ? "Digit" : "Key"}${key.toUpperCase()}` : SIGNS[key]?.[0],
    windowsVirtualKeyCode: plain ? key.toUpperCase().charCodeAt(0) : SIGNS[key]?.[1], text: chord ? undefined : text, modifiers: held(m) };
}
