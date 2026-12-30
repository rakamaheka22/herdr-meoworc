import { test } from "node:test";
import assert from "node:assert/strict";
import { columns, gitFacts, Letters, placeOf, sent, who } from "../mods/modern-bento/kanban-model.js";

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
test("which repository and worktree a folder belongs to", () => {
  const at = (top, git, common) => `${top}\n${git}\n${common}\n`, main = at("/x/shop", "/x/shop/.git", "/x/shop/.git");
  assert.deepEqual(placeOf(main, "git@github.com:team/web.git\n"), { repo: "team/web", worktree: null });
  assert.deepEqual(placeOf(main, "https://user@github.com/team/web"), { repo: "team/web", worktree: null });
  assert.deepEqual(placeOf(main, "ssh://git@git.example:22/a/b/web.git"), { repo: "b/web", worktree: null });
  assert.deepEqual(placeOf(main, ""), { repo: "shop", worktree: null });
  assert.deepEqual(placeOf(at("/y/fix login", "/x/shop/.git/worktrees/fix", "/x/shop/.git"), ""), { repo: "shop", worktree: "/y/fix login" });
  assert.deepEqual(placeOf(at("/x/app/lib", "/x/app/.git/modules/lib", "/x/app/.git/modules/lib"), ""), { repo: "lib", worktree: null });
  assert.equal(placeOf("", ""), null);
});
test("what became of a message is said plainly", () => {
  assert.deepEqual([sent(0).ok, sent(1).ok, sent(2).ok, sent(3).ok], [true, false, false, false]);
  assert.match(sent(1).text, /not sent/i); assert.match(sent(3).text, /may have arrived/i);
});

const web = { address: "t1", icon: "claude", name: "web", status: "working" }, api = { address: "t2", icon: "codex", name: "api", status: "idle" };
test("what is typed stays with its worker", () => {
  const l = new Letters();
  l.of(web).text = "one"; l.of(api).text = "two";
  assert.deepEqual([l.of(web).text, l.of(api).text], ["one", "two"]);
  l.of(web).text = "";
  assert.equal(l.begin(api, "two"), true); assert.equal(l.begin(api, "two"), false); // once
  assert.equal(l.begin(web, "x"), true); // the other one is not held up
});
test("words for a worker and words about it stay apart", () => {
  const l = new Letters(), about = { ...web, to: "lead" };
  l.of(web).text = "do it"; l.of(about).text = "is it slow?";
  assert.deepEqual([l.of(web).text, l.of(about).text], ["do it", "is it slow?"]);
  assert.equal(l.begin(web, "do it"), true); assert.equal(l.begin(about, "is it slow?"), true);
  l.end(about, { ok: true, text: "Sent." });
  assert.deepEqual([l.of(web).text, l.of(about).text], ["do it", ""]);
  l.of(about).text = "draft"; l.end(web, { ok: true, text: "Sent." });
  assert.deepEqual(l.gone([web]), []);
  assert.deepEqual(l.gone([]), ["web ended. Your message was not sent: draft"]);
});
test("a sent text goes, a failed one stays, and newer words are never taken", () => {
  const l = new Letters();
  l.of(web).text = "hi"; l.begin(web, "hi"); assert.equal(l.end(web, { ok: true, text: "Sent." }), null); assert.equal(l.of(web).text, "");
  l.of(web).text = "hi"; l.begin(web, "hi"); l.end(web, { ok: false, text: "Not sent." }); assert.deepEqual([l.of(web).text, l.of(web).result.text, l.of(web).sending], ["hi", "Not sent.", null]);
  l.begin(web, "hi"); l.of(web).text = "hi and more"; l.end(web, { ok: true, text: "Sent." }); assert.equal(l.of(web).text, "hi and more");
});
test("an agent that ended or was replaced gives its unsent text back, once", () => {
  const l = new Letters();
  l.of(web).text = "draft"; l.of(api).text = "stays";
  assert.deepEqual(l.gone([web, api]), []);
  assert.deepEqual(l.gone([{ ...web, icon: "codex" }, api]), ["web ended. Your message was not sent: draft"]);
  assert.deepEqual(l.gone([api]), []);
  assert.deepEqual(l.gone([{ ...api, status: null }]), ["api ended. Your message was not sent: stays"]); // a plain shell now
  assert.notEqual(who(web), who({ ...web, icon: "codex" }));
});
test("an agent that ends during a send is judged by how the send went", () => {
  for (const [ok, said] of [[true, null], [false, "web: Not sent. Your message: hi"]]) {
    const l = new Letters(); l.of(web).text = "hi"; l.begin(web, "hi");
    assert.deepEqual(l.gone([]), []);
    assert.equal(l.end(web, { ok, text: ok ? "Sent." : "Not sent." }), said);
  }
});
test("a comment or reply that waits to be sent needs the person", () => {
  const c = columns([card("j", "comment"), card("r", "reply")], []);
  assert.deepEqual([c.needs.length, c.queued.length + c.working.length + c.done.length], [2, 0]);
});
