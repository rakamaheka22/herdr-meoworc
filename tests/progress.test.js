import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { progressWords, readProgress } from "../mods/modern-bento/progress-model.js";

const mod = (f) => fileURLToPath(new URL(`../mods/modern-bento/${f}`, import.meta.url));
function folder() {
  const dir = mkdtempSync(join(tmpdir(), "bento it's "));
  for (const f of ["progress.sh", "report.sh", "tell.sh"]) copyFileSync(mod(f), join(dir, f));
  mkdirSync(join(dir, "Inbox/Reports"), { recursive: true });
  return dir;
}
const sh = (dir, id, file, ...args) => spawnSync("sh", [join(dir, file), ...args], { encoding: "utf8", input: "web: done", env: { PATH: "/usr/bin:/bin", ...(id && { HC_TERMINAL_ID: id }) } });
const read = (dir) => readProgress(readFileSync(join(dir, ".progress"), "utf8"), Date.now());

test("a worker says how far it is, and the last word counts", () => {
  const dir = folder();
  for (const [id, a, b] of [["t4b", 0, 7], ["t5", 1, 2], ["t4b", 3, 7]]) assert.equal(sh(dir, id, "progress.sh", String(a), String(b)).status, 0);
  assert.deepEqual(read(dir).get("t4b"), { done: 3, total: 7, percent: 43 });
  assert.equal(read(dir).get("t5").percent, 50);
  assert.equal(read(dir).get("t6"), undefined);
});
test("what is no progress is refused and changes nothing", () => {
  const dir = folder();
  sh(dir, "t1", "progress.sh", "1", "4");
  for (const args of [[], ["1"], ["5", "4"], ["-1", "4"], ["1", "0"], ["a", "4"], ["1", "1000"], ["1", "4\n9 t2 1 1"], ["50%", "100"], ["08", "9x"]]) {
    const r = sh(dir, "t1", "progress.sh", ...args);
    assert.equal(r.status, 2, args.join()); assert.match(r.stderr, /progress\.sh 3 7/);
  }
  assert.equal(sh(dir, null, "progress.sh", "1", "4").status, 2);
  assert.equal(sh(dir, "t 1", "progress.sh", "1", "4").status, 2);
  assert.deepEqual([...read(dir)], [["t1", { done: 1, total: 4, percent: 25 }]]);
});
test("a finished task is at 100%, a question is not", () => {
  const dir = folder();
  writeFileSync(join(dir, "Inbox/c.md"), "");
  sh(dir, "t1", "progress.sh", "2", "5");
  sh(dir, "t1", "report.sh");
  assert.equal(read(dir).get("t1").percent, 40);
  sh(dir, "t1", "report.sh", "done", "c.md", "1");
  assert.deepEqual(read(dir).get("t1"), { done: 5, total: 5, percent: 100 });
  sh(dir, "t2", "report.sh", "done", "c.md", "1"); // it never counted
  assert.deepEqual(read(dir).get("t2"), { done: 1, total: 1, percent: 100 });
});
test("the words beside the bar", () => {
  assert.equal(progressWords({ done: 3, total: 7, percent: 43 }), "3/7 · 43%");
  assert.equal(progressWords({ done: 1, total: 1, percent: 100 }), "100%");
});
test("nearly done is not done, and old or odd lines do not count", () => {
  const now = 1_800_000_000_000, at = now / 1000;
  const of = (text) => [...readProgress(text, now)].map(([id, p]) => [id, p.percent]);
  assert.deepEqual(of(`${at} t1 199 200\n${at} t2 1 900`), [["t1", 99], ["t2", 0]]);
  assert.deepEqual(of(`${at - 8 * 86400} t1 1 2\nx\n${at} t2 3 2\n${at} t3 1 0\n${at} t4 1`), []);
  assert.deepEqual(of(null), []);
});
