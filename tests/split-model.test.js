import { test } from "node:test";
import assert from "node:assert/strict";
import { Choice } from "../mods/modern-bento/split-model.js";

const a = { key: "a", n: 1 }, b = { key: "b", n: 1 };

test("the first item is open, and the chosen one stays", () => {
  const c = new Choice();
  c.items([]); assert.equal(c.item, null);
  c.items([a, b]); assert.deepEqual([c.item, c.listing], [a, true]);
  c.choose(b); assert.deepEqual([c.item, c.listing], [b, false]);
  const newer = { key: "b", n: 2 };
  c.items([newer, a]); assert.equal(c.item, newer);
  c.items([a]); assert.deepEqual([c.item, c.gone], [newer, true]);
  c.items([a, b]); assert.deepEqual([c.item, c.gone], [b, false]);
});
test("the next one, when the person is done with this one", () => {
  const c = new Choice(), d = { key: "d" };
  c.items([a, b, d]); c.choose(b); c.next();
  assert.equal(c.item, d);
  c.items([a, d]); c.next(); assert.equal(c.item, a); // it was the last
  c.items([a]); c.next(); assert.equal(c.item, null);
});
test("words stay with their item", () => {
  const c = new Choice();
  c.items([a, b]); c.text = "for a"; c.choose(b); assert.equal(c.text, "");
  c.text = "for b"; c.choose(a); assert.equal(c.text, "for a");
  c.sent("a", "other words"); assert.equal(c.text, "for a");
  c.sent("a", "for a"); assert.equal(c.text, "");
  c.sent("b", "for b"); c.choose(b); assert.equal(c.text, "");
});
test("words about an item that went away are given back once", () => {
  const c = new Choice();
  c.items([a, b]); c.text = "not in production";
  assert.equal(c.lost(), null); // it is still there
  c.items([b]);
  assert.deepEqual(c.lost(), { item: a, text: "not in production" });
  assert.equal(c.lost(), null);
});
