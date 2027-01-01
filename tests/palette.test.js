import { test } from "node:test";
import assert from "node:assert/strict";
import { C, DARK_PAGE, ORIGINAL, contrast, inkOnColour, isDark, ownColour, ownColours, seriesOn, setLook } from "../mods/meoworc/palette.js";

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

test("a chart series colour keeps 3:1 against its background, for any own colour", () => {
  const bgs = ["#FFFFFF", "#F1F2F4", "#262627", "#333336", "#1E1E1E"];
  const colours = [ORIGINAL.main, ORIGINAL.second, "#2F4B7C", "#FFB020", "#000000", "#FFFFFF", "#777777"];
  for (const bg of bgs) for (const colour of colours) assert.ok(contrast(seriesOn(colour, bg), bg) >= 3, `${colour} on ${bg}`);
  assert.equal(seriesOn("#D4EE5B", "#1E1E1E"), "#D4EE5B", "an already readable series keeps its colour");
});
