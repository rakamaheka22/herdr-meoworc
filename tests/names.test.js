import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { faceFrom, faceOf, LEAD, LEAD_TITLE, ORIGINAL_PHOTOS, PAGES, shownFrom, WORKER_PHOTOS } from "../mods/meoworc/names.js";
import { ownPage } from "../mods/meoworc/model.js";

const mod = new URL("../mods/meoworc/", import.meta.url);

test("the pages, in the order of the menu", () => {
  assert.equal(LEAD, "C.A.T");
  assert.equal(LEAD_TITLE, "C.A.T — Coordinated Agent Taskmaster");
  assert.deepEqual(PAGES, [["board", "Board"], ["stats", "Statistics"], ["inbox", "Inbox"], ["pr", "Pull requests"], ["issue", "Issues"], ["kanban", "Tasks"]]);
  assert.ok(PAGES.every(([id]) => ownPage(id)));
});
test("a card from the coordinator is from C.A.T", () => {
  assert.deepEqual(["coordinator", "Coordinator", "web, t5", "", "coordinator-web"].map(shownFrom), [LEAD, LEAD, "web, t5", "", "coordinator-web"]);
});
test("no old name is shown to the person", () => {
  const old = [];
  for (const file of readdirSync(mod).filter((f) => f.endsWith(".js"))) {
    readFileSync(new URL(file, mod), "utf8").split("\n").forEach((line, i) => {
      if (/^\s*(\/\/|\*|\/\*|import)/.test(line)) return;
      for (const [, , text] of line.replace(/\s\/\/ .*$/, "").matchAll(/(["`])((?:(?!\1).)*)\1/g)) {
        const words = text.replace(/\$\{[^}]*\}/g, "");
        if (/Ringkasan|Kanban|Coordinator/.test(words) || /\b(the|a|open) coordinator\b/i.test(words)) old.push(`${file}:${i + 1} ${words}`);
      }
    });
  }
  assert.deepEqual(old, []);
});

test("each worker keeps one avatar, and those opened together have different ones", () => {
  assert.equal(WORKER_PHOTOS, 10, "ten worker photos beside C.A.T's cat");
  assert.equal(faceOf("t3v", "t3v"), "cat");
  assert.equal(faceOf("t3v", null), faceOf("t3v", "t1"));
  // Ten in a row (one block of ten): the ten photos, each once. An address keeps the same one every time.
  const ten = Array.from({ length: WORKER_PHOTOS }, (_x, i) => `t${(200 + i).toString(36)}`);
  const first = ten.map((a) => faceOf(a, null));
  assert.equal(new Set(first).size, WORKER_PHOTOS, "ten workers opened together get ten different photos");
  assert.deepEqual(ten.map((a) => faceOf(a, null)), first, "each keeps its photo");
  const all = Array.from({ length: WORKER_PHOTOS * 5 }, (_x, i) => faceOf(`t${(200 + i).toString(36)}`, null)), turns = new Set();
  for (let i = 0; i < all.length; i += WORKER_PHOTOS) { assert.equal(new Set(all.slice(i, i + WORKER_PHOTOS)).size, WORKER_PHOTOS, `block at ${i}: all ten`); turns.add(all.slice(i, i + WORKER_PHOTOS).join()); }
  assert.ok(turns.size > 4, "the order looks picked at random");
  assert.equal(faceOf("studio/t7", null), faceOf("t7", null));
  // An odd address (a negative or empty number) still gets one of the photos, never "worker-undefined".
  for (const odd of ["t-1", "t-10", "t", "-1", "x"]) {
    const picked = faceOf(odd, null);
    assert.match(picked, /^worker-([1-9]|10)$/, odd);
    assert.ok(existsSync(new URL(`icons/avatars/${picked}.jpg`, mod)), odd);
  }
  assert.equal(faceOf(null, null), null);
  assert.equal(faceOf(undefined, undefined), null);
  // Each photo the chooser can name is a file: every worker-1..N.jpg and cat.jpg.
  for (let i = 1; i <= WORKER_PHOTOS; i++) assert.ok(existsSync(new URL(`icons/avatars/worker-${i}.jpg`, mod)), `worker-${i}.jpg`);
  assert.ok(existsSync(new URL("icons/avatars/cat.jpg", mod)), "cat.jpg");
  for (const a of ten) assert.ok(existsSync(new URL(`icons/avatars/${faceOf(a, "x")}.jpg`, mod)), a);
  assert.ok(!existsSync(new URL(`icons/avatars/worker-${WORKER_PHOTOS + 1}.jpg`, mod)), "no photo beyond the count");
});

test("every avatar is a 192 px JPEG, 20 KB or less, with no metadata", () => {
  for (const name of ["cat.jpg", ...Array.from({ length: WORKER_PHOTOS }, (_x, i) => `worker-${i + 1}.jpg`)]) {
    const b = readFileSync(new URL(`icons/avatars/${name}`, mod));
    assert.deepEqual([b[0], b[1]], [0xFF, 0xD8], `${name}: a JPEG`);
    assert.ok(b.length <= 20 * 1024, `${name}: ${b.length} bytes is at most 20 KB`);
    let dims = null, i = 2;
    while (i + 4 <= b.length && b[i] === 0xFF) {
      const m = b[i + 1];
      if (m === 0xDA) break;
      const len = b.readUInt16BE(i + 2);
      assert.ok(!((m >= 0xE1 && m <= 0xEF) || m === 0xFE), `${name}: no metadata segment ${m.toString(16)}`);
      if (m === 0xC0 || m === 0xC2) dims = [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)]; // width, height
      i += 2 + len;
    }
    assert.deepEqual(dims, [192, 192], `${name}: 192 x 192`);
  }
});

test("with another photo list: neighbours differ while there are enough, a worker keeps its photo for the same list, and the original ten keep today's choice", () => {
  // The original ten: exactly the choice of 1.4.0 and before, for every address.
  for (let i = 0; i < 90; i++) {
    const a = `t${(i * 7 + 3).toString(36)}`;
    assert.equal(faceFrom(a, ORIGINAL_PHOTOS, "t1"), faceOf(a, "t1"), a);
  }
  const list = ["worker-2", "meoworc-avatar-0123456789abcdef.jpg", "worker-9", "meoworc-avatar-fedcba9876543210.png"];
  const picks = (a) => faceFrom(a, list, null);
  for (let b = 0; b < 6; b++) {
    const block = Array.from({ length: list.length }, (_x, i) => picks(`t${(200 + list.length * b + i).toString(36)}`));
    assert.deepEqual([...block].sort(), [...list].sort(), `block ${b}: all ${list.length} photos, once each`);
  }
  assert.equal(picks("t2k"), picks("t2k"), "a worker keeps its photo while the list stays the same");
  assert.ok(list.includes(picks("t2k")), "the photo comes from the list");
  assert.equal(faceFrom("t2k", list.slice(), null), picks("t2k"), "a copy of the same list gives the same photo");
  assert.equal(faceFrom("t1", list, "t1"), "cat", "C.A.T keeps cat.jpg");
  assert.equal(faceFrom("studio/t2k", list, null), picks("t2k"), "the same address on another machine");
  // Lists of other lengths: every aligned block gets all of them while there are enough; one photo: all get it.
  for (const m of [1, 2, 3, 7, 10, 13]) {
    const l = Array.from({ length: m }, (_x, i) => (i < 10 ? `worker-${i + 1}` : `meoworc-avatar-${String(i).padStart(16, "0")}.jpg`));
    const block = Array.from({ length: m }, (_x, i) => faceFrom(`t${(m * 100 + i).toString(36)}`, l, null));
    assert.equal(new Set(block).size, m, `a list of ${m}: ${m} neighbours get ${m} different photos`);
    assert.ok(block.every((p) => l.includes(p)), "each photo is from the list");
  }
  assert.deepEqual(["t1", "t2", "t3", "t4"].map((a) => faceFrom(a, ["worker-4"], null)), ["worker-4", "worker-4", "worker-4", "worker-4"]);
  assert.equal(faceFrom(null, list, null), null);
});
