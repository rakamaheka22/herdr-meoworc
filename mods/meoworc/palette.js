// The look in roles, not colours read once at load: page ink and surfaces (light or dark pages),
// the fixed dark chrome of the sidebar and dark cards, and the person's two own colours.
// Herdr's theme colours stay dark for terminals and menus; the layout's dark_pages option flips pages.

export const ORIGINAL = { main: "#D4EE5B", second: "#B9B3F8" };
/** The link's original colour is the page's own: purple on light pages, lavender on dark pages. */
export const ORIGINAL_LINK = { light: "#6B4FD8", dark: "#C9C4FF" };
/** The highlight behind links inside messages: the light purple in light and dark pages alike, so the layout's
 *  accent (#6B4FD8) reads on it at 4.72:1 in both (on 1.2.0's dark #2E2B45 it was 2.41:1). */
export const PROSE_LINK_BACK = "#ECE9FD";
const HEX = /^#[0-9A-Fa-f]{6}$/;

/** The original link colour for the pages shown now. */
export const originalLink = () => (look.dark ? ORIGINAL_LINK.dark : ORIGINAL_LINK.light);

/** Only #RRGGBB is taken; anything else falls back to the original for that colour (the link's follows dark pages). */
export const ownColour = (value, which) => (typeof value === "string" && HEX.test(value.trim()) ? value.trim().toUpperCase() : which === "link" ? originalLink() : ORIGINAL[which]);

/** The own colours from shared state (meoworc.colours), cleaned: invalid or missing means the original.
 *  Older saved colours have no `link`: it falls back to the original, as if unset. */
export function ownColours(saved) {
  return { main: ownColour(saved?.main, "main"), second: ownColour(saved?.second, "second"), link: ownColour(saved?.link, "link") };
}

let look = { dark: false, colours: { main: null, second: null }, link: null };

/** Set when a top-level render starts (see look.js) and by the Colours dialog, so every read below is live.
 *  The own link colour's ink and wash are worked out once for the look, not on every read. */
export function setLook(next) {
  look = { dark: next?.dark === true, colours: next?.colours && typeof next.colours === "object" ? next.colours : { main: null, second: null }, link: null };
}

/** Whether pages are dark now (set by setLook). */
export const isDark = () => look.dark === true;

/** The RGB of #RRGGBB, as linear-light values 0..1. */
const linear = (hex) => [1, 3, 5].map((i) => {
  const c = parseInt(hex.slice(i, i + 2), 16) / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
const luminance = (hex) => { const [r, g, b] = linear(hex); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };

/** WCAG contrast ratio of two #RRGGBB colours (1..21). */
export function contrast(a, b) {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Ink on a colour: #1E1E1E when it has 4.5:1 (the original lookup on lime and lavender), else #FFFFFF when it
 *  does, else #000000, which always has at least 4.58:1 against any colour. */
export function inkOnColour(hex) {
  if (contrast("#1E1E1E", hex) >= 4.5) return "#1E1E1E";
  if (contrast("#FFFFFF", hex) >= 4.5) return "#FFFFFF";
  return "#000000";
}

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (list) => "#" + list.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("").toUpperCase();

/** `colour` drawn at `alpha` (0..1) over the opaque `bg`, as an opaque #RRGGBB. */
export function fade(colour, bg, alpha) {
  const a = rgb(colour), b = rgb(bg);
  return toHex(a.map((v, j) => v * alpha + b[j] * (1 - alpha)));
}

/** An opaque #RRGGBB for a colour that may carry its own alpha (#RRGGBBAA) drawn over `bg`. */
export function over(colour, bg) {
  if (colour.length === 9) return fade(colour.slice(0, 7), bg, parseInt(colour.slice(7, 9), 16) / 255);
  return colour;
}

/** The light pages with the original colours: the 1.1.1 look, kept exactly (only the look adds contrast there). */
export function originalLook() {
  const own = ownColours(look.colours);
  return !look.dark && own.main === ORIGINAL.main && own.second === ORIGINAL.second;
}

/** A chart or progress mark's colour, at least 3:1 against its own background: the colour itself when it
 *  already has that, else mixed step by step toward black on a light background or white on a dark one.
 *  `opacity`: the mark is drawn dimmed (`opacity` < 1) and must still reach 3:1 after that fade.
 *  Light pages with the original colours return the colour untouched, so they look exactly as in 1.1.1. */
export function seriesOn(colour, bg, opacity = 1) {
  if (originalLook()) return colour;
  const shown = (hex) => (opacity >= 1 ? hex : fade(hex, bg, opacity));
  if (contrast(shown(colour), bg) >= 3) return colour;
  const from = rgb(colour), target = luminance(bg) > 0.145 ? [0, 0, 0] : [255, 255, 255];
  for (let i = 1; i <= 20; i++) {
    const t = i / 20, mixed = toHex(from.map((v, j) => v + (target[j] - v) * t));
    if (contrast(shown(mixed), bg) >= 3) return mixed;
  }
  return toHex(target);
}

/** A text ink for the fixed dark chrome: the colour itself when it reads there (4.5:1), else the chrome's idle ink. */
export const inkOnChrome = (colour) => (contrast(colour, C.chrome) >= 4.5 ? colour : C.chromeIdle);

/** A quieter ink on a colour (Main) at 75% strength where that still reads (4.5:1), else a little closer to full. */
export function quietInkOn(hex) {
  const ink = inkOnColour(hex);
  for (let p = 0.75; p <= 1.0001; p += 0.05) {
    const mixed = fade(ink, hex, p);
    if (contrast(mixed, hex) >= 4.5) return mixed;
  }
  return ink;
}

/** RGB <-> HSL of #RRGGBB, so a derived tint keeps the hue of the link colour. */
function hsl(hex) {
  const [r, g, b] = rgb(hex).map((v) => v / 255), max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (!d) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s, l };
}
function fromHsl({ h, s, l }) {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return toHex([(r + m) * 255, (g + m) * 255, (b + m) * 255]);
}

/** The background behind a link, derived from the link colour: a light tint on light pages and a dark tint
 *  on dark pages, keeping its hue. The originals keep the exact 1.1.1 colours (#ECE9FD / #2E2B45). */
function linkBackFor(raw) {
  if (raw === originalLink()) return page().linkBack;
  const { h, s } = hsl(raw);
  return look.dark ? fromHsl({ h, s: Math.min(s, 0.25), l: 0.22 }) : fromHsl({ h, s: Math.min(s, 0.85), l: 0.95 });
}

/** A link colour drawn on its own background at 4.5:1 or more: the colour itself when it reads everywhere it
 *  is drawn (page surfaces and the link background), else mixed toward black on light pages or white on dark
 *  pages — which keeps its hue — until it does. What the person typed stays as it is in the saved colours. */
function readableLink(raw, back) {
  if (raw === originalLink()) return raw;
  const bgs = look.dark ? [DARK.surface, DARK.soft, DARK.canvas, DARK_PAGE.canvas, back] : [LIGHT.surface, LIGHT.soft, LIGHT.canvas, back];
  const ok = (colour) => bgs.every((bg) => contrast(colour, bg) >= 4.5);
  if (ok(raw)) return raw;
  const to = look.dark ? [255, 255, 255] : [0, 0, 0], from = rgb(raw);
  for (let i = 1; i <= 20; i++) {
    const t = i / 20, mixed = toHex(from.map((v, j) => v + (to[j] - v) * t));
    if (ok(mixed)) return mixed;
  }
  return toHex(to);
}

/** The link ink and its derived background for a typed value (or the original when it is unset or invalid). */
export function linkColours(value) {
  const raw = ownColour(value, "link"), back = linkBackFor(raw);
  return { ink: readableLink(raw, back), back };
}

/** The own link colour worked out once per look: its ink, for link buttons and badges, and its wash. */
const linkNow = () => (look.link ??= linkColours(look.colours?.link));

const LIGHT = {
  ink: "#1E1E1E", surface: "#FFFFFF", soft: "#F1F2F4", line: "#DADCE0", label: "#63666B",
  canvas: "#E8E9EB", column: "#D9DBDF", link: "#6B4FD8", linkBack: "#ECE9FD", primary: "#1E1E1E", primaryFg: "#FFFFFF", primaryHover: "#333336",
};
// Text pairs tested in tests/palette.test.js for at least 4.5:1 (canvas is the layout's page background behind cards).
const DARK = {
  ink: "#F4F4F5", surface: "#262627", soft: "#333336", line: "#3A3A3D", label: "#B4B7BD",
  canvas: "#333336", column: "#333336", link: "#C9C4FF", linkBack: "#2E2B45", primary: "#F4F4F5", primaryFg: "#1E1E1E", primaryHover: "#E4E4E7",
};
// The layout option dark_pages patches these node backgrounds to the same values.
export const DARK_PAGE = { canvas: "#141416", surface: DARK.surface };

const page = () => (look.dark ? DARK : LIGHT);
const get = (role) => page()[role];

export const C = {
  // Roles that follow dark pages and the person's own colours (read live, never captured at load).
  get ink() { return get("ink"); },
  get surface() { return get("surface"); },
  get soft() { return get("soft"); },
  get line() { return get("line"); },
  get label() { return get("label"); },
  get canvas() { return get("canvas"); },
  get column() { return get("column"); },
  // The own link colour is for links drawn as buttons or badges (and Setup's links). Links inside prose keep
  // `linkBack`, the light purple highlight, in light and dark pages (the accent draws over it in both).
  get link() { return linkNow().ink; },
  get linkWash() { return linkNow().back; },
  get linkBack() { return PROSE_LINK_BACK; },
  get primary() { return get("primary"); },
  get primaryFg() { return get("primaryFg"); },
  get primaryHover() { return get("primaryHover"); },
  get main() { return ownColours(look.colours).main; }, // the Main colour, replacing lime
  get second() { return ownColours(look.colours).second; }, // the Second colour, replacing lavender
  get mainInk() { return inkOnColour(C.main); },
  get secondInk() { return inkOnColour(C.second); },
  // The fixed dark chrome: the sidebar, dark cards, terminal headers. Never changes with dark or own colours.
  chrome: "#1E1E1E", chromeRaised: "#333336", onChrome: "#FFFFFF", chromeMuted: "#8A8D93", chromeIdle: "#C9CBD0",
  chromeLabel: "#63666B", chromeSoft: "#F1F2F4", chromeHover: "#444448",
  // Names kept so existing parts follow the roles: charcoal is page ink (also a dark primary button on light),
  // card is the page surface, lime and lavender are the two own colours.
  get charcoal() { return C.ink; },
  get card() { return C.surface; },
  get lime() { return C.main; },
  get lavender() { return C.second; },
  charcoalRaised: "#333336", // fixed dark raised surface (bars on dark cards, chrome); hover of a dark button is primaryHover
  muted: "#8A8D93", // on the fixed dark chrome
};
export const S = { radius: 22, gap: 12, sidebar: 240 };
