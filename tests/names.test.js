import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { faceOf, LEAD, LEAD_TITLE, PAGES, shownFrom } from "../mods/modern-bento/names.js";
import { ownPage } from "../mods/modern-bento/model.js";

const mod = new URL("../mods/modern-bento/", import.meta.url);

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
  assert.equal(faceOf("t3v", "t3v"), "cat");
  assert.equal(faceOf("t3v", null), faceOf("t3v", "t1"));
  assert.equal(new Set(["t1y", "t1z", "t20", "t21", "t22"].map((a) => faceOf(a, null))).size, 5);
  const all = Array.from({ length: 50 }, (_x, i) => faceOf(`t${(100 + i).toString(36)}`, null)), turns = new Set();
  for (let i = 0; i < 50; i += 5) { assert.equal(new Set(all.slice(i, i + 5)).size, 5); turns.add(all.slice(i, i + 5).join()); }
  assert.ok(turns.size > 4, "the order looks picked at random");
  assert.equal(faceOf("studio/t7", null), faceOf("t7", null));
  assert.equal(faceOf(null, null), null);
  assert.equal(faceOf(undefined, undefined), null);
  for (const a of ["t1", "t2", "t3", "t4", "t5", "x"]) assert.ok(existsSync(new URL(`icons/avatars/${faceOf(a, "x")}.jpg`, mod)), a);
});
