import { test } from "node:test";
import assert from "node:assert/strict";
import { C, DARK_PAGE, ORIGINAL, contrast, fade, inkOnChrome, inkOnColour, isDark, originalLook, over, ownColour, ownColours, quietInkOn, seriesOn, setLook } from "../mods/meoworc/palette.js";

const atLeast = (a, b, min = 4.5) => assert.ok(contrast(a, b) >= min, `${a} on ${b}: ${contrast(a, b).toFixed(2)} < ${min}`);

test("every text pair used in light and in dark has a contrast of at least 4.5:1", () => {
  setLook({ dark: false, colours: null });
  const light = [
    [C.ink, C.surface], [C.ink, C.soft], [C.ink, C.canvas],
    [C.label, C.surface], [C.label, C.soft], [C.label, C.canvas],
    [C.link, C.surface], [C.link, C.soft], [C.link, C.linkBack], [C.link, C.canvas],
    [C.primaryFg, C.primary], [C.primaryFg, C.primaryHover],
    [C.mainInk, C.main], [C.secondInk, C.second], [C.ink, C.column],
  ];
  for (const [fg, bg] of light) atLeast(fg, bg, 4.5);
  for (const [fg, bg] of [[C.onChrome, C.chrome], [C.chromeMuted, C.chrome], [C.chromeRaised, C.onChrome], [C.chromeIdle, C.chromeRaised], [C.chromeLabel, C.onChrome]]) atLeast(fg, bg, 4.5);
  setLook({ dark: true, colours: null });
  assert.equal(isDark(), true);
  const dark = [
    [C.ink, C.surface], [C.ink, C.soft], [C.ink, C.canvas], [C.ink, DARK_PAGE.canvas],
    [C.label, C.surface], [C.label, C.soft], [C.label, C.canvas], [C.label, DARK_PAGE.canvas],
    [C.link, C.surface], [C.link, C.soft], [C.link, C.linkBack], [C.link, C.canvas], [C.link, DARK_PAGE.canvas],
    [C.primaryFg, C.primary], [C.primaryFg, C.primaryHover],
    [C.mainInk, C.main], [C.secondInk, C.second], [C.ink, C.column],
  ];
  for (const [fg, bg] of dark) atLeast(fg, bg, 4.5);
  setLook({ dark: false, colours: null });
});

test("ink on any colour is chosen for 4.5:1, and the originals keep their ink", () => {
  assert.equal(contrast("#FFFFFF", "#000000"), 21);
  assert.equal(inkOnColour(ORIGINAL.main), "#1E1E1E", "lime keeps its charcoal ink");
  assert.equal(inkOnColour(ORIGINAL.second), "#1E1E1E", "lavender keeps its charcoal ink");
  const colours = [ORIGINAL.main, ORIGINAL.second, "#FFB020", "#FF6B6B", "#4FD1C5", "#60A5FA", "#F472B6", "#A78BFA", "#38BDF8", "#34D399", "#FB923C", "#777777", "#000000", "#FFFFFF", "#808080"];
  for (const bg of colours) atLeast(inkOnColour(bg), bg, 4.5);
});

test("only #RRGGBB is taken; anything else, also in stored values, falls back to the original, live", () => {
  assert.equal(ownColour("#ff0000", "main"), "#FF0000");
  assert.equal(ownColour(" #00ff00 ", "main"), "#00FF00");
  for (const bad of ["", null, undefined, 123, "#fff", "red", "#GGGGGG", "#1234567", "#12345"]) assert.equal(ownColour(bad, "main"), ORIGINAL.main, String(bad));
  assert.deepEqual(ownColours(undefined), { main: ORIGINAL.main, second: ORIGINAL.second });
  assert.deepEqual(ownColours({ main: "nope", second: "#010203" }), { main: ORIGINAL.main, second: "#010203" });
  setLook({ dark: false, colours: { main: "#FF0000", second: "bad" } });
  assert.equal(C.main, "#FF0000");
  assert.equal(C.lime, "#FF0000");
  assert.equal(C.second, ORIGINAL.second);
  assert.equal(C.mainInk, inkOnColour("#FF0000"));
  assert.equal(C.surface, "#FFFFFF", "light surface unchanged by own colours");
  setLook({ dark: true, colours: null });
  assert.equal(C.surface, "#262627");
  setLook({ dark: false, colours: null });
  assert.equal(C.main, ORIGINAL.main);
});

test("a chart series colour keeps 3:1 in dark pages and with own colours; light original stays as 1.1.1", () => {
  const bgs = ["#FFFFFF", "#F1F2F4", "#262627", "#333336", "#1E1E1E"];
  const colours = [ORIGINAL.main, ORIGINAL.second, "#2F4B7C", "#FFB020", "#000000", "#FFFFFF", "#777777"];
  setLook({ dark: true, colours: null });
  assert.equal(originalLook(), false);
  for (const bg of bgs) for (const colour of colours) assert.ok(contrast(seriesOn(colour, bg), bg) >= 3, `${colour} on ${bg} (dark)`);
  for (const own of [{ main: "#FFFFFF", second: "#F0F0F0" }, { main: "#000000", second: "#101010" }, { main: "#808080", second: "#808080" }, { main: "#2F4B7C", second: "#FFB020" }]) {
    setLook({ dark: false, colours: own });
    for (const bg of bgs) for (const colour of colours) assert.ok(contrast(seriesOn(colour, bg), bg) >= 3, `${colour} on ${bg} (own ${own.main})`);
  }
  // A dimmed mark (drawn at 65%) still reaches 3:1 after the fade.
  setLook({ dark: true, colours: { main: "#101010", second: "#101010" } });
  for (const bg of bgs) for (const colour of colours) {
    const shown = fade(seriesOn(colour, bg, 0.65), bg, 0.65);
    assert.ok(contrast(shown, bg) >= 3, `${colour} dimmed on ${bg}: ${contrast(shown, bg).toFixed(2)}`);
  }
  // Light pages with the original colours: exactly the 1.1.1 colours, even where they are under 3:1.
  setLook({ dark: false, colours: null });
  assert.equal(originalLook(), true);
  assert.equal(seriesOn("#B9B3F8", "#FFFFFF"), "#B9B3F8", "the spinner keeps 1.1.1's lavender");
  assert.equal(seriesOn("#D4EE5B", "#FFFFFF"), "#D4EE5B", "the lime bars keep 1.1.1's lime");
  assert.equal(seriesOn("#B9B3F8", "#F1F2F4"), "#B9B3F8");
  assert.equal(seriesOn("#D4EE5B", "#1E1E1E"), "#D4EE5B", "an already readable series keeps its colour");
});

test("inks and the fade helpers keep their promise", () => {
  assert.equal(over("#8A8D9355", "#1E1E1E"), "#424345");
  assert.equal(over("#FFFFFF", "#1E1E1E"), "#FFFFFF");
  assert.equal(fade("#FFFFFF", "#000000", 0.5), "#808080");
  assert.equal(inkOnChrome("#D4EE5B"), "#D4EE5B", "the lime reads on the chrome as it is");
  for (const c of ["#2F4B7C", "#000000", "#808080", "#101010", "#FFB020", "#FFFFFF"]) atLeast(inkOnChrome(c), C.chrome, 4.5);
  for (const c of [ORIGINAL.main, ORIGINAL.second, "#FFB020", "#000000", "#FFFFFF", "#808080", "#2F4B7C", "#101010", "#F0F0F0"]) atLeast(quietInkOn(c), c, 4.5);
  assert.equal(quietInkOn(ORIGINAL.main), "#4C522D", "on the original Main the quiet ink is 1.1.1's 75% fade");
});
