import { test } from "node:test";
import assert from "node:assert/strict";
import { editSetting, editSounds } from "../mods/meoworc/settings-file.js";

test("sets only layouts.meoworc.dark_pages and keeps everything else as written", () => {
  const before = '{\n  "zoom": 1.25,\n  "sounds": { "enabled": true },\n  "layouts": {\n    "main": { "compact": true },\n    "meoworc": { "compact": false, "dark_pages": false }\n  }\n}\n';
  const r = editSetting(before, { layout: "meoworc", key: "dark_pages", value: true });
  assert.equal(r.ok, true);
  assert.equal(r.text, before.replace('"dark_pages": false', '"dark_pages": true'));
  const back = editSetting(r.text, { layout: "meoworc", key: "dark_pages", value: false });
  assert.equal(back.text, before);
});

test("adds the key, the layout and layouts when missing, without touching other text", () => {
  const a = editSetting('{\n  "zoom": 1\n}\n', { layout: "meoworc", key: "dark_pages", value: true });
  assert.equal(a.ok, true);
  assert.deepEqual(JSON.parse(a.text), { zoom: 1, layouts: { meoworc: { dark_pages: true } } });
  assert.ok(a.text.startsWith('{\n  "zoom": 1,'), "other text stays as it was");
  const b = editSetting('{"zoom": 1, "layouts": {"main": {"compact": true}}}', { layout: "meoworc", key: "dark_pages", value: true });
  assert.deepEqual(JSON.parse(b.text), { zoom: 1, layouts: { main: { compact: true }, meoworc: { dark_pages: true } } });
  const c = editSetting('{"layouts": {"meoworc": {"compact": false}}}', { layout: "meoworc", key: "dark_pages", value: true });
  assert.deepEqual(JSON.parse(c.text), { layouts: { meoworc: { compact: false, dark_pages: true } } });
  const d = editSetting('{}', { layout: "meoworc", key: "dark_pages", value: true });
  assert.deepEqual(JSON.parse(d.text), { layouts: { meoworc: { dark_pages: true } } });
});

test("a file that is not JSON (or not an object) is never changed", () => {
  for (const bad of ["", "{ nope", "[]", "null", '"text"', '{"layouts": "x"}', '{"layouts": {"meoworc": 3}}']) {
    assert.deepEqual(editSetting(bad, { layout: "meoworc", key: "dark_pages", value: true }), { ok: false }, bad);
  }
  assert.deepEqual(editSetting(undefined, { layout: "meoworc", key: "dark_pages", value: true }), { ok: false });
});

test("strings with braces, quotes or colons do not confuse the edit", () => {
  const text = '{"note": "a } b { c : \\"d\\"", "layouts": {"meoworc": {"x": "y,z"}}}';
  const r = editSetting(text, { layout: "meoworc", key: "dark_pages", value: true });
  assert.equal(r.ok, true);
  assert.equal(JSON.parse(r.text).note, "a } b { c : \"d\"");
  assert.deepEqual(JSON.parse(r.text).layouts.meoworc, { x: "y,z", dark_pages: true });
});

test("a byte order mark and CRLF line ends (as Windows editors write them) are kept as they were", () => {
  const before = '\uFEFF{\r\n  "zoom": 1.25,\r\n  "layouts": {\r\n    "meoworc": {\r\n      "compact": false,\r\n      "dark_pages": false\r\n    }\r\n  }\r\n}\r\n';
  const r = editSetting(before, { layout: "meoworc", key: "dark_pages", value: true });
  assert.equal(r.ok, true);
  assert.ok(r.text.startsWith("\uFEFF"), "the BOM stays in front");
  assert.equal(/[^\r]\n/.test(r.text), false, "CRLF line ends kept, no bare LF");
  assert.equal(r.text, before.replace('"dark_pages": false', '"dark_pages": true'));
  // Adding a missing key keeps the mark and the line ends of the existing lines too.
  const missing = '\uFEFF{\r\n  "layouts": {\r\n    "meoworc": { "compact": false }\r\n  }\r\n}\r\n';
  const ins = editSetting(missing, { layout: "meoworc", key: "dark_pages", value: true });
  assert.equal(ins.ok, true);
  assert.ok(ins.text.startsWith("\uFEFF"));
  assert.equal(/[^\r]\n/.test(ins.text), false);
  assert.deepEqual(JSON.parse(ins.text.slice(1)).layouts.meoworc, { compact: false, dark_pages: true });
  // A file with only a mark and nothing else is still not JSON: never touched.
  assert.deepEqual(editSetting("\uFEFF", { layout: "meoworc", key: "dark_pages", value: true }), { ok: false });
});


test("editSounds: sets sounds.blocked and sounds.done, adding the sounds object when missing, keeping every other byte", () => {
  // No sounds key at all: the sounds object is added at the end of the file's only object.
  const none = '{\n  "zoom": 1\n}\n';
  const a = editSounds(none, { blocked: "sounds/meoworc-needs-you-0123abcd.mp3" });
  assert.equal(a.ok, true);
  assert.deepEqual(JSON.parse(a.text), { zoom: 1, sounds: { blocked: "sounds/meoworc-needs-you-0123abcd.mp3" } });
  assert.ok(a.text.startsWith('{\n  "zoom": 1,'), "other text stays as it was");
  assert.ok(a.text.endsWith("\n}\n"), "the file's last characters stay");
  const both = editSounds(none, { blocked: "sounds/a.mp3", done: "sounds/b.mp3" });
  assert.deepEqual(JSON.parse(both.text), { zoom: 1, sounds: { blocked: "sounds/a.mp3", done: "sounds/b.mp3" } });
  // Only enabled present: the key is added beside it; enabled stays to the letter.
  const enabled = '{"sounds": {"enabled": true}}';
  const b = editSounds(enabled, { done: "sounds/b.mp3" });
  assert.equal(b.ok, true);
  assert.equal(b.text, '{"sounds": {"enabled": true,"done":"sounds/b.mp3"}}');
  assert.match(b.text, /"enabled": true/);
  // An empty sounds object gets the key.
  assert.equal(editSounds('{"sounds": {}}', { done: "sounds/x.mp3" }).text, '{"sounds": {"done":"sounds/x.mp3"}}');
});

test("editSounds: own paths, odd names (spaces, quotes, non-Latin) and unknown keys stay exactly as they were", () => {
  const before = '{\n  "notes": "a } b { \\"c\\"",\n  "sounds": {\n    "enabled": true,\n    "blocked": "sounds/old.mp3",\n    "done": "C:\\\\Users\\\\Mia\\\\My Sounds\\\\chime 2.mp3",\n    "custom": { "keep": [1, 2] }\n  }\n}\n';
  const odd = "sounds/My chime '1' – 钟.mp3";
  const r = editSounds(before, { blocked: odd });
  assert.equal(r.ok, true);
  assert.equal(r.text, before.replace('"sounds/old.mp3"', JSON.stringify(odd)), "only the one value changes, to the letter");
  assert.equal(JSON.parse(r.text).sounds.done, "C:\\Users\\Mia\\My Sounds\\chime 2.mp3");
  assert.deepEqual(JSON.parse(r.text).sounds.custom, { keep: [1, 2] });
  assert.equal(JSON.parse(r.text).sounds.enabled, true);
  const back = editSounds(r.text, { blocked: "sounds/old.mp3" });
  assert.equal(back.text, before, "setting it back gives the file exactly as it was");
});

test("editSounds: Original (null) removes only that key and its comma; missing keys and a missing sounds object change nothing", () => {
  // First of two keys, last of two, only key, middle of three.
  const first = '{"sounds": {"blocked": "sounds/a.mp3", "done": "sounds/b.mp3"}}';
  assert.equal(editSounds(first, { blocked: null }).text, '{"sounds": {"done": "sounds/b.mp3"}}');
  assert.equal(editSounds(first, { done: null }).text, '{"sounds": {"blocked": "sounds/a.mp3"}}');
  assert.equal(editSounds('{"sounds": {"enabled": true, "done": "sounds/b.mp3"}}', { done: null }).text, '{"sounds": {"enabled": true}}');
  assert.equal(editSounds('{"sounds": {"blocked": "a", "done": "b", "x": 1}}', { done: null }).text, '{"sounds": {"blocked": "a", "x": 1}}');
  assert.equal(editSounds('{"sounds": {"done": "b"}}', { done: null }).text, '{"sounds": {}}');
  const keepEnabled = '{"sounds": {"enabled": false, "blocked": "sounds/a.mp3", "unknown": [1]}}';
  const r = editSounds(keepEnabled, { blocked: null });
  assert.equal(r.text, '{"sounds": {"enabled": false, "unknown": [1]}}');
  assert.equal(JSON.parse(r.text).sounds.enabled, false);
  // Removing a key that is not there, or with no sounds object at all, leaves the text identical.
  assert.equal(editSounds('{"sounds": {"enabled": true}}', { blocked: null }).text, '{"sounds": {"enabled": true}}');
  assert.equal(editSounds('{"zoom": 1}', { done: null }).text, '{"zoom": 1}');
  // Both at once: set one, remove the other.
  const both = editSounds('{"sounds": {"enabled": true, "blocked": "sounds/a.mp3"}}', { blocked: null, done: "sounds/b.mp3" });
  assert.equal(both.ok, true);
  assert.deepEqual(JSON.parse(both.text), { sounds: { enabled: true, done: "sounds/b.mp3" } });
});

test("editSounds: a byte order mark and CRLF line ends (as Windows editors write them) are kept", () => {
  const before = '\uFEFF{\r\n  "zoom": 1,\r\n  "sounds": {\r\n    "enabled": true,\r\n    "blocked": "sounds/a.mp3",\r\n    "done": "sounds/b.mp3"\r\n  }\r\n}\r\n';
  const set = editSounds(before, { blocked: "sounds/c.mp3" });
  assert.equal(set.ok, true);
  assert.equal(set.text, before.replace('"sounds/a.mp3"', '"sounds/c.mp3"'));
  assert.ok(set.text.startsWith("\uFEFF"), "the BOM stays in front");
  assert.equal(/[^\r]\n/.test(set.text), false, "CRLF line ends kept, no bare LF");
  const removed = editSounds(before, { done: null });
  assert.equal(removed.ok, true);
  assert.equal(removed.text, before.replace(',\r\n    "done": "sounds/b.mp3"', ""));
  assert.ok(removed.text.startsWith("\uFEFF"));
  assert.equal(/[^\r]\n/.test(removed.text), false);
  const added = editSounds('\uFEFF{\r\n  "sounds": { "enabled": true }\r\n}\r\n', { blocked: "sounds/a.mp3" });
  assert.equal(added.ok, true);
  assert.ok(added.text.startsWith("\uFEFF"));
  assert.equal(/[^\r]\n/.test(added.text), false);
  assert.deepEqual(JSON.parse(added.text.slice(1)).sounds, { enabled: true, blocked: "sounds/a.mp3" });
  assert.deepEqual(editSounds('\uFEFF', { blocked: "x" }), { ok: false });
});

test("editSounds: a file that is not a JSON object, or whose sounds is not an object, is never changed", () => {
  for (const bad of ["", "{ nope", "[]", "null", '"text"', '{"sounds": "x"}', '{"sounds": []}', '{"sounds": null}', '{"sounds": 3}']) {
    assert.deepEqual(editSounds(bad, { blocked: "sounds/a.mp3" }), { ok: false }, `set: ${bad}`);
    assert.deepEqual(editSounds(bad, { blocked: null }), { ok: false }, `remove: ${bad}`);
  }
  assert.deepEqual(editSounds(undefined, { blocked: "sounds/a.mp3" }), { ok: false });
});
