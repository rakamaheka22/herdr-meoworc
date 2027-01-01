import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { python } from "./helpers.mjs";

const dir = fileURLToPath(new URL("../mods/meoworc", import.meta.url));

/** Runs a small script against outside.py with the alarm taken away, as on Windows. */
function noAlarm(body, env = {}) {
  const script = `
import signal, sys, time
if hasattr(signal, "SIGALRM"): del signal.SIGALRM
import outside
${body}
`;
  return python(["-c", script], { env: { ...process.env, PYTHONPATH: dir, MEOWORC_LIMIT: "0.4", ...env } });
}

test("without a signal alarm the time limit still answers once, with the same JSON", () => {
  const before = Date.now();
  const r = noAlarm(`
outside.late.sure = False  # as while something is being posted
def work(_):
    time.sleep(8)
    return {"ok": True}
outside.run(work, [])
`);
  assert.ok(Date.now() - before < 5000, "the answer came late");
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.trim().split("\n");
  assert.equal(lines.length, 1, r.stdout);
  assert.deepEqual(JSON.parse(lines[0]), { ok: false, problem: "time", detail: "", sure: false });
});

test("without a signal alarm a quick answer still comes, and only once", () => {
  const r = noAlarm(`outside.run(lambda _args: {"answer": 7}, [])`);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.stdout.trim().split("\n").map((l) => JSON.parse(l)), [{ ok: true, answer: 7 }]);
});

test("the timer does not print a second answer after the work ended", () => {
  const r = noAlarm(`outside.run(lambda _args: (time.sleep(0.1), {"ok2": 1})[1], [])`, { MEOWORC_LIMIT: "0.3" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.stdout.trim().split("\n").map((l) => JSON.parse(l)), [{ ok: true, ok2: 1 }]);
});

test("the SDDL line is chosen by its shape, also when the saved path is on drive D:", () => {
  const r = noAlarm(`
import outside
texts = [
    r"D:\\Users\\mia\\AppData\\meoworc\\jira.json" + chr(13) + chr(10) + r"D:PAI(A;;FA;;;S-1-5-21-1-2-3-1001)(A;;FA;;;SY)(A;;FA;;;BA)" + chr(13) + chr(10),
    r"C:\\Users\\mia\\jira.json" + chr(13) + chr(10) + "D:PAI(A;;FA;;;S-1-5-21-1-2-3-1001)" + chr(13) + chr(10),
    r"D:\\Users\\mia\\jira.json" + chr(13) + chr(10),  # only a path line: no SDDL
    "D:PAI" + chr(13) + chr(10),
]
print("|".join(outside._sddl_line(t) for t in texts))
`);
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.trim().split("|");
  assert.equal(lines[0], "D:PAI(A;;FA;;;S-1-5-21-1-2-3-1001)(A;;FA;;;SY)(A;;FA;;;BA)");
  assert.equal(lines[1], "D:PAI(A;;FA;;;S-1-5-21-1-2-3-1001)");
  assert.equal(lines[2], "", "a bare path on D: is not the SDDL line");
  assert.equal(lines[3], "D:PAI");
});
