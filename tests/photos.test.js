import { test } from "node:test";
import assert from "node:assert/strict";
import { PICTURE_REDRAWS, Redraws, photoSignature } from "../mods/meoworc/photos.js";

test("the redraws land at the stated times after the change, the last at about 6 s, and stop", async () => {
  assert.ok(PICTURE_REDRAWS.at(-1) <= 6000, "last redraw at most about 6 s after the change");
  const redraws = new Redraws();
  let spawned = 0, notified = 0, waited = 0;
  const realNow = Date.now; let now = realNow();
  Date.now = () => now;
  const cx = {
    spawn(fn) { spawned++; return Promise.resolve().then(() => fn(cx)); },
    async sleep(ms) { waited += ms; now += ms; },
    notify() { notified++; },
  };
  try {
    redraws.changed("a", cx);
    for (let i = 0; i < 12; i++) await new Promise((done) => setImmediate(done));
    assert.equal(spawned, 1);
    assert.equal(notified, PICTURE_REDRAWS.length, "one burst, then it stops");
    assert.ok(waited <= 6100, `the whole burst waits at most about 6 s, not ${waited}`);
    assert.equal(redraws.running, false, "nothing runs for ever");
    redraws.changed("a", cx);
    assert.equal(spawned, 1, "the same pictures start no new burst");
    redraws.changed("b", cx);
    assert.equal(spawned, 2, "changed pictures start a new burst");
    for (let i = 0; i < 12; i++) await new Promise((done) => setImmediate(done));
    assert.equal(notified, PICTURE_REDRAWS.length * 2);
  } finally { Date.now = realNow; }
});

test("a change during a running burst extends it and still stops about 6 s after that change", async () => {
  const redraws = new Redraws();
  let releases = [], notified = 0;
  const realNow = Date.now; let now = realNow();
  Date.now = () => now;
  const cx = {
    spawn(fn) { return Promise.resolve().then(() => fn(cx)); },
    sleep(ms) { return new Promise((done) => releases.push({ done, ms })); },
    notify() { notified++; },
  };
  try {
    redraws.changed("a", cx);
    await new Promise((done) => setImmediate(done));
    assert.equal(redraws.running, true);
    redraws.changed("b", cx); // while the first burst runs
    for (let i = 0; i < 200 && redraws.running; i++) {
      await new Promise((done) => setImmediate(done));
      for (const r of releases.splice(0)) { now += r.ms; r.done(); }
    }
    assert.equal(redraws.running, false, "it stops when done");
    assert.ok(notified > PICTURE_REDRAWS.length, "the changed pictures got extra redraws");
    assert.ok(notified < PICTURE_REDRAWS.length * 4, `bounded, got ${notified}`);
  } finally { Date.now = realNow; }
});

test("checking() gets no burst, and the signature is only the set of photos in a stable order", () => {
  const redraws = new Redraws();
  let spawned = 0;
  const cx = { spawn() { spawned++; }, async sleep() {}, notify() {} };
  redraws.changed("a", cx, false); // asleep: herdr-app check
  assert.equal(spawned, 0, "no burst while checking");
  assert.equal(redraws.seen, "a");
  // Order, duplicates and names do not count; photos do.
  assert.equal(photoSignature(["worker-2", "worker-1", "worker-2"]), "worker-1|worker-2");
  assert.equal(photoSignature(["worker-1", "worker-2"]), photoSignature(["worker-2", "worker-1"]), "order and lead swaps do not change it");
  assert.notEqual(photoSignature(["worker-1", "worker-2"]), photoSignature(["worker-1", "worker-3"]), "a new photo does");
  assert.equal(photoSignature([null, undefined, "cat"]), "cat");
});

test("no sleep on the context (tests): pictures are tracked, no burst is started", () => {
  const redraws = new Redraws();
  redraws.changed("a", { spawn() { throw new Error("should not spawn"); }, notify() {} });
  assert.equal(redraws.seen, "a");
  assert.equal(redraws.running, false);
});
