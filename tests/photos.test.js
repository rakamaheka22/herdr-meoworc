import { test } from "node:test";
import assert from "node:assert/strict";
import { PICTURE_REDRAWS, Redraws } from "../mods/meoworc/photos.js";

test("a picture change starts a finite burst of redraws, the same pictures do not, and it stops when done", async () => {
  const redraws = new Redraws();
  let spawned = 0, notified = 0;
  const cx = {
    spawn(fn) { spawned++; return Promise.resolve().then(() => fn(cx)); },
    async sleep() {},
    notify() { notified++; },
  };
  redraws.changed("a", cx);
  await new Promise((done) => setImmediate(done));
  await new Promise((done) => setImmediate(done));
  assert.equal(spawned, 1);
  assert.equal(notified, PICTURE_REDRAWS.length, "one burst, then it stops");
  assert.equal(redraws.running, false, "nothing runs for ever");
  redraws.changed("a", cx);
  assert.equal(spawned, 1, "the same pictures start no new burst");
  redraws.changed("b", cx);
  assert.equal(spawned, 2, "changed pictures start a new burst");
  await new Promise((done) => setImmediate(done));
  await new Promise((done) => setImmediate(done));
  assert.equal(notified, PICTURE_REDRAWS.length * 2);
});

test("a change during a running burst extends it once and still stops", async () => {
  const redraws = new Redraws();
  let releases = [], notified = 0;
  const cx = {
    spawn(fn) { return Promise.resolve().then(() => fn(cx)); },
    sleep() { return new Promise((done) => releases.push(done)); },
    notify() { notified++; },
  };
  redraws.changed("a", cx);
  await new Promise((done) => setImmediate(done));
  assert.equal(redraws.running, true);
  redraws.changed("b", cx); // while the first burst runs
  // Let each waiting sleep finish in turn.
  for (let round = 0; round < 2 * PICTURE_REDRAWS.length; round++) {
    await new Promise((done) => setImmediate(done));
    const waiting = releases.splice(0);
    for (const release of waiting) release();
  }
  await new Promise((done) => setImmediate(done));
  assert.ok(notified >= PICTURE_REDRAWS.length * 2, "the changed pictures got their own burst");
  assert.equal(redraws.running, false, "it stops when done");
});

test("no sleep on the context (tests): pictures are tracked, no burst is started", () => {
  const redraws = new Redraws();
  redraws.changed("a", { spawn() { throw new Error("should not spawn"); }, notify() {} });
  assert.equal(redraws.seen, "a");
  assert.equal(redraws.running, false);
});
