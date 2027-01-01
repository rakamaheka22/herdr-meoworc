import { test } from "node:test";
import assert from "node:assert/strict";
import { briefLine, briefName, BRIEF_REFUSED, plainLine } from "../mods/meoworc/brief-model.js";

test("the line that stands for the brief is plain for PowerShell and cmd.exe", () => {
  const line = briefLine("C:/Users/mia/AppData/Local/herdr app/data/meoworc/picked/brief-1-a1.md");
  assert.equal(line, "Read the brief at C:/Users/mia/AppData/Local/herdr app/data/meoworc/picked/brief-1-a1.md and follow it.");
  assert.equal(plainLine(line), true);
  for (const bad of ["Read & run", "100% done", "a ^ b", 'a "b"', "it's here", "line\nline"]) assert.equal(plainLine(briefLine(`C:/x/${bad}`)), false, bad);
  assert.equal(plainLine(briefLine("C:/Users/it's/picked/brief-1-a1.md")), false, "a folder with a quote is refused before a brief is written");
  assert.equal(plainLine(""), false);
  assert.match(BRIEF_REFUSED, /Windows reads as a command/);
});

test("a brief's name holds only letters, digits and dashes, so it is safe in the picked folder", () => {
  assert.equal(briefName(1700000000000, "ab/../cd"), "brief-1700000000000-abcd.md");
  assert.match(briefName(1, "x:y?"), /^brief-1-xy\.md$/);
});
