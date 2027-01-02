import { test } from "node:test";
import assert from "node:assert/strict";
import { editSetting } from "../mods/meoworc/settings-file.js";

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
