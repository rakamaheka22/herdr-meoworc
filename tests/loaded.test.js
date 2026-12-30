import { test } from "node:test";
import assert from "node:assert/strict";
import { Loaded } from "../mods/modern-bento/loaded.js";

const later = () => { let done; const p = new Promise((r) => { done = r; }); return { p, done }; };
const cx = { notify() {}, spawn: (f) => f(cx) };

test("each item loads once, again when it changed, and answers stay with their item", async () => {
  const asked = [], waits = {};
  const l = new Loaded((item) => { asked.push(item.key); return (waits[item.key] = later()).p; });
  const a = { key: "a", updated: 1 }, b = { key: "b", updated: 1 };
  l.want(a, cx); l.want(a, cx); l.want(b, cx);
  assert.deepEqual([asked, l.of(a)], [["a", "b"], { loading: true }]);
  waits.a.done("A"); await waits.a.p; await null;
  assert.deepEqual([l.of(a), l.of(b).value], [{ loading: false, value: "A" }, undefined]);
  const newer = { ...a, updated: 2 };
  l.want(newer, cx);
  assert.deepEqual([asked, l.of(newer)], [["a", "b", "a"], { loading: true, value: "A" }]); // the last one stays meanwhile
});
test("a failure says why, is not asked for again by itself, but on request", async () => {
  let n = 0;
  const l = new Loaded(async () => { n++; throw new Error("There is no connection."); }), a = { key: "a", updated: 1 };
  l.want(a, cx); await null; await null; l.want(a, cx);
  assert.deepEqual([n, l.of(a)], [1, { loading: false, problem: "There is no connection." }]);
  l.again(a, cx); assert.equal(n, 2);
});
test("what may change unseen loads again when it is old, and a caller can wait for it", async () => {
  let n = 0, now = 0;
  const l = new Loaded(async () => ++n, () => now), a = { key: "a", updated: 1 };
  assert.equal(await l.again(a, cx), 1);
  now = 1000; l.want(a, cx, 5000); assert.equal(n, 1);
  now = 6000; l.want(a, cx, 5000); l.want(a, cx, 5000); assert.equal(n, 2);
  l.want(a, cx); assert.equal(n, 2);
});
test("only the newest 40 are kept", async () => {
  const l = new Loaded(async (i) => i.key);
  for (let i = 0; i < 60; i++) l.want({ key: `k${i}` }, cx);
  await null; await null;
  assert.equal(l.of({ key: "k0" }), undefined);
  assert.equal(l.of({ key: "k59" }).value, "k59");
});
