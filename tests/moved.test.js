import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { KEYS, moveSettings } from "../mods/meoworc/moved.js";

const store = (all) => ({ all, get: (k) => all[k], set: (k, v) => { all[k] = v; } });
test("settings under the old name are taken over once, and newer ones stay", () => {
  const s = store({ "modern-bento.harness": { folder: "/v" }, "modern-bento.space": "DEV", "meoworc.space": "OPS", other: 1 });
  assert.equal(moveSettings(s.get, s.set), true);
  assert.deepEqual([s.all["meoworc.harness"], s.all["meoworc.space"]], [{ folder: "/v" }, "OPS"]);
  assert.equal(moveSettings(s.get, s.set), false);
  assert.equal(moveSettings(store({}).get, assert.fail), false);
});
const NEW = ["inbox-at", "pr-at", "found", "setup", "sprint", "board-cards", "folded", "colours", "avatars"]; // kept now, never under the old name
test("every setting the mod keeps is moved", () => {
  const mod = new URL("../mods/meoworc/", import.meta.url), used = new Set();
  for (const f of readdirSync(mod).filter((f) => f.endsWith(".js"))) for (const [, k] of readFileSync(new URL(f, mod), "utf8").matchAll(/"meoworc\.([a-z-]+)"/g)) used.add(k);
  assert.deepEqual([...used].filter((k) => !NEW.includes(k)).sort(), [...KEYS].sort());
});
