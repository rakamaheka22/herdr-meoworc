import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { LEAD, PAGES, shownFrom } from "../mods/modern-bento/names.js";
import { ownPage } from "../mods/modern-bento/model.js";

const mod = new URL("../mods/modern-bento/", import.meta.url);

test("the pages, in the order of the menu", () => {
  assert.equal(LEAD, "J.A.R.V.I.S");
  assert.deepEqual(PAGES, [["board", "Board"], ["stats", "Overview"], ["inbox", "Inbox"], ["pr", "Pull requests"], ["issue", "Issues"], ["kanban", "Tasks"]]);
  assert.ok(PAGES.every(([id]) => ownPage(id)));
});
test("a card from the coordinator is from J.A.R.V.I.S", () => {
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
