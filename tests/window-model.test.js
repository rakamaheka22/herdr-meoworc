import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { windowButtons } from "../mods/meoworc/window-model.js";

test("window buttons are drawn only where the system draws none", () => {
  const win = { platform: "windows", buttons: true, maximized: false };
  const list = windowButtons(win);
  assert.deepEqual(list.map((b) => [b.id, b.label, b.icon, b.action]), [
    ["window-minimize", "Minimize", "win-min", "window.minimize"],
    ["window-maximize", "Maximize", "win-max", "window.maximize"],
    ["window-close", "Close", "win-close", "window.close"],
  ]);
  assert.deepEqual(windowButtons({ ...win, maximized: true })[1], { id: "window-maximize", label: "Restore", icon: "win-restore", action: "window.maximize" });
  // macOS draws its own traffic lights; a system title bar draws its own buttons too.
  assert.deepEqual([windowButtons({ platform: "macos", buttons: false, maximized: false }), windowButtons({ platform: "windows", buttons: false }), windowButtons(null)], [[], [], []]);
  // Linux with no buttons drawn by the system gets the same three.
  assert.equal(windowButtons({ platform: "linux", buttons: true, maximized: false }).length, 3);
});

test("every window button's icon is a vector in the mod", () => {
  for (const icon of ["win-min", "win-max", "win-restore", "win-close"]) {
    assert.ok(existsSync(new URL(`../mods/meoworc/icons/${icon}.svg`, import.meta.url)), icon);
  }
});
