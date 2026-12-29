import { test } from "node:test";
import assert from "node:assert/strict";
import { columns, gitFacts, lastLines, sent } from "../mods/modern-bento/kanban-model.js";

const agent = (address, status, since = 1) => ({ address, status, since });
const card = (name, kind, more = {}) => ({ name, kind, title: name, created: 1, answer: null, started: null, ...more });
const ids = (list) => list.map((e) => e.key);

test("every agent is in exactly one column", () => {
  const all = ["working", "blocked", "done", "idle", "strange"].map((s) => agent(s, s));
  const c = columns([], all);
  assert.deepEqual([ids(c.queued), ids(c.working), ids(c.needs), ids(c.done).sort()], [[], ["agent:working"], ["agent:blocked"], ["agent:done", "agent:idle", "agent:strange"]]);
});
test("cards are sorted into columns", () => {
  const c = columns([card("p", "plan"), card("q", "question"), card("d", "done"), card("a", "question", { answer: "Yes" }), card("s", "plan", { started: 5 }), { name: "b", broken: true, reason: "x" }], []);
  assert.deepEqual([ids(c.queued), ids(c.working), ids(c.needs), ids(c.done)], [["card:p"], [], ["card:q", "card:b"], ["card:d"]]);
});
test("needs has the longest waiting first, done the latest first, finished before idle", () => {
  const c = columns([card("q", "question", { created: 5 })], [agent("a", "blocked", 9), agent("b", "blocked", 2), agent("i", "idle", 99), agent("x", "done", 3), agent("y", "done", 7)]);
  assert.deepEqual(ids(c.needs), ["agent:b", "card:q", "agent:a"]);
  assert.deepEqual(ids(c.done), ["agent:y", "agent:x", "agent:i"]);
});
test("git's answer in facts", () => {
  const clean = "# branch.oid abc\n# branch.head main\n# branch.upstream origin/main\n# branch.ab +0 -0\n";
  assert.deepEqual(gitFacts(clean), { branch: "main", ahead: 0, behind: 0, changed: 0 });
  assert.deepEqual(gitFacts(clean.replace("+0 -0", "+2 -1") + "1 .M N... 100644 100644 100644 a b x.js\n? new file.js\nu UU N... 1 2 3 4 a b c y.js\n! ignored\n"), { branch: "main", ahead: 2, behind: 1, changed: 3 });
  assert.deepEqual(gitFacts("# branch.oid abc\n# branch.head work\n"), { branch: "work", ahead: null, behind: null, changed: 0 });
  assert.equal(gitFacts("# branch.oid abcdef123456\n# branch.head (detached)\n").branch, "abcdef1");
  assert.equal(gitFacts(""), null);
});
test("the last lines leave out empty and drawn ones", () =>
  assert.deepEqual(lastLines("one\n\n  ─────── \n│ two │\n╭──╮\nthree   \n", 2), ["│ two │", "three"]));
test("what became of a message is said plainly", () => {
  assert.deepEqual([sent(0).ok, sent(1).ok, sent(2).ok, sent(3).ok], [true, false, false, false]);
  assert.match(sent(1).text, /not sent/i); assert.match(sent(3).text, /may have arrived/i);
});
