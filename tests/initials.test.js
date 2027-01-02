import { test } from "node:test";
import assert from "node:assert/strict";
import { FACE_BACKGROUNDS, faceColour, initialsFor } from "../mods/meoworc/initials.js";
const ORIGINAL = { main: "#D4EE5B", second: "#B9B3F8" };
const lum = (h) => [1, 3, 5].map((i) => { const c = parseInt(h.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }).reduce((n, c, i) => n + [0.2126, 0.7152, 0.0722][i] * c, 0);
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };

test("initials come from the worker's own name, without the role before ' - ', up to two letters", () => {
  assert.equal(initialsFor("herdr-meoworc", "claude"), "HM");
  assert.equal(initialsFor("web - herdr-meoworc", "claude"), "HM");
  assert.equal(initialsFor("Fix login", "claude"), "FL");
  assert.equal(initialsFor("tests", "opencode"), "T");
  assert.equal(initialsFor("  add   tests ", "claude"), "AT");
});

test("no usable letter falls back to the agent's name, else ?, and never cuts a character in half", () => {
  assert.equal(initialsFor("🚀", "claude"), "C");
  assert.equal(initialsFor("12 34", "codex"), "C");
  assert.equal(initialsFor("!!!", "???"), "?");
  assert.equal(initialsFor("", null), "?");
  assert.equal(initialsFor("Привет мир", "claude"), "ПМ");
  assert.equal(initialsFor("日本語 テスト", "claude"), "日テ");
  const emojiName = "😀😀 test";
  assert.equal(initialsFor(emojiName, "claude"), "T");
  for (const bad of ["🚀", "😀", "é"]) assert.equal([...initialsFor(bad, "x")].length, 1, "one whole character");
  assert.equal(initialsFor(" - 👩‍💻", "claude"), "C");
});

test("initials stay at most two letters after upper-casing, by grapheme, without reading whole long words", () => {
  assert.equal(initialsFor("ßeta x", "x"), "SX", "ß upper-cases to SS but counts as one letter");
  assert.equal(initialsFor("ﬃx yy", "x"), "FY", "a ligature stays one letter");
  assert.equal(initialsFor("e\u0301clair soleil", "x"), "E\u0301S", "a combining mark stays with its letter");
  const long = "a".repeat(200_000) + " b";
  const started = Date.now();
  assert.equal(initialsFor(long, "x"), "AB");
  assert.ok(Date.now() - started < 200, "a very long word takes no spreading");
});

test("a worker's background is stable for its id, calm, not Main or Second, and has 4.5:1 white text in light and dark", () => {
  const a = faceColour("t1"), b = faceColour("t1"), c = faceColour("t2");
  assert.deepEqual(a, b);
  assert.ok(FACE_BACKGROUNDS.includes(c.bg));
  assert.notEqual(a.bg, ORIGINAL.main);
  assert.notEqual(a.bg, ORIGINAL.second);
  assert.equal(a.ink, "#FFFFFF");
  for (const bg of FACE_BACKGROUNDS) {
    assert.ok(contrast("#FFFFFF", bg) >= 4.5, `${bg}`);
    assert.notEqual(bg.toUpperCase(), ORIGINAL.main);
    assert.notEqual(bg.toUpperCase(), ORIGINAL.second);
  }
  const ids = Array.from({ length: 50 }, (_, i) => `t${i + 1}`);
  assert.ok(new Set(ids.map((id) => faceColour(id).bg)).size >= 4, "spread over ids");
});
