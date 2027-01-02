import { test } from "node:test";
import assert from "node:assert/strict";
import { addresses, openable, agentFor, canStart, preview, formatCard, inboxItems, parseCard, sendText, withAnswer, withoutSending, withSending, withStarted, withWords } from "../mods/meoworc/cards-model.js";

const worker = (name, more = {}) => ({ name, folder: `/code/${name}`, agent: "claude", task: `Do ${name}`, ...more });
const plan = (workers, more = {}) => ({ kind: "plan", title: "Add login", from: "coordinator", created: 1000, replies: [], workers, body: "Why: people asked.\n", answer: null, started: null, ...more });

test("a plan survives being written and read", () => {
  const card = plan([worker("web"), worker("api", { agent: "codex" })]);
  assert.deepEqual(parseCard("a.md", formatCard(card)), { name: "a.md", summary: "", link: null, ...card });
});

test("a question written by hand, with only what it needs", () => {
  const text = '---\nkind: question\ntitle: "Run the migration?"\nreplies: ["Yes", "Show me", "No"]\n---\nIt adds a column.\n';
  assert.deepEqual(parseCard("q.md", text), {
    name: "q.md", kind: "question", title: "Run the migration?", from: "", created: null, replies: ["Yes", "Show me", "No"],
    workers: [], summary: "", link: null, body: "It adds a column.\n", answer: null, started: null });
});

test("plain and dated values, as an agent or Obsidian may write them", () => {
  const c = parseCard("d.md", "---\r\nkind: done\r\ntitle: Login works: try it\r\nfrom: web\r\ncreated: 2026-12-30T10:00:00Z\r\ntags: x\r\n---\r\nOK");
  assert.deepEqual([c.title, c.from, c.created, c.body], ["Login works: try it", "web", Date.parse("2026-12-30T10:00:00Z"), "OK"]);
});

test("awkward text stays plain text", () => {
  const title = 'Say "hi"\nto $(whoami) --- `x`';
  const c = parseCard("x.md", formatCard(plan([worker("w", { task: "-rf $HOME; 'q' \"d\"\n---\nmore" })], { title })));
  assert.equal(c.title, title);
  assert.equal(c.workers[0].task, "-rf $HOME; 'q' \"d\"\n---\nmore");
});

test("a card that cannot be read says why", () => {
  const cases = {
    "": /empty/i, "just text": /header/i, "---\nkind: plan\ntitle: x": /header/i, "---\nkind: poem\ntitle: x\n---\n": /kind/i,
    "---\nkind: question\n---\n": /title/i, '---\nkind: question\ntitle: "x\n---\n': /title/i,
    "---\nkind: question\ntitle: x\nreplies: [Yes\n---\n": /replies/i, '---\nkind: question\ntitle: x\nreplies: [1]\n---\n': /replies/i,
    '---\nkind: plan\ntitle: x\nworkers: [{"name":"a"}]\n---\n': /worker/i,
  };
  for (const [text, reason] of Object.entries(cases)) {
    const c = parseCard("b.md", text);
    assert.equal(c.broken, true, text); assert.equal(c.name, "b.md"); assert.match(c.reason, reason, text);
  }
});

test("an answer is added once and leaves the rest byte for byte", () => {
  const text = '---\nkind: question\ntitle: x\nodd:   kept\n---\n\n  body \n---\nend';
  const out = withAnswer(text, 'Yes\n"now"', 5000);
  assert.ok(out.endsWith("---\n\n  body \n---\nend"));
  assert.ok(out.includes("odd:   kept\n"));
  assert.equal(parseCard("q", out).answer, 'Yes\n"now"');
  assert.throws(() => withAnswer(out, "No", 6000), /already/);
});

test("a plan starts once", () => {
  const out = withStarted(formatCard(plan([worker("web")])), 5000);
  assert.equal(parseCard("p", out).started, 5000);
  assert.throws(() => withStarted(out, 6000), /already/);
  assert.throws(() => withStarted(withAnswer(formatCard(plan([worker("web")])), "dismissed", 1), 2), /already/);
});

test("the list: oldest first, unknown times after, broken last, answered and started gone", () => {
  const q = (name, created, more = {}) => ({ name, kind: "question", title: name, created, answer: null, started: null, ...more });
  const items = inboxItems([q("new", 30), { name: "bad", broken: true, reason: "x" }, q("undated", null), q("old", 10), q("answered", 1, { answer: "y" }), q("going", 1, { started: 5 })],
    [{ address: "t1", name: "api", status: "blocked", since: 20 }, { address: "t2", name: "w", status: "working", since: 1 }]);
  assert.deepEqual(items.map((i) => i.key), ["card:old", "agent:t1", "card:new", "card:undated", "card:bad"]);
  assert.equal(items[1].kind, "waiting");
});

test("what may start", () => {
  const no = (card, running, reason) => { const r = canStart(card, running); assert.equal(r.ok, false); assert.match(r.reason, reason); };
  assert.deepEqual(canStart(plan([worker("a"), worker("b")]), 4), { ok: true });
  no(plan([]), 0, /no workers/i);
  no(plan([worker("a"), worker("a")]), 0, /same name/i);
  no(plan([worker("a", { folder: "code/a" })]), 0, /full path/i);
  no(plan([worker("a"), worker("b")]), 5, /6/);
  for (const name of ["../x", "a/b", "$(x)", 'a"b', "a`b", "-x", "a\nb", "x".repeat(50)]) no(plan([worker(name, { folder: "/code" })]), 0, /name/i);
  assert.deepEqual(canStart(plan([worker("Café api_2.0")]), 0), { ok: true });
  no({ ...plan([worker("a")]), kind: "question" }, 0, /plan/i);
});

test("preview keeps short Markdown, cuts long text at a word, and never loads a picture", () => {
  assert.equal(preview("  **a** `b`\n", 100), "**a** `b`");
  assert.equal(preview("one two three", 9), "one two…");
  assert.equal(preview("x".repeat(20), 9), `${"x".repeat(9)}…`);
  assert.equal(preview("see ![pic](https://example.com/p.png) and ![r][1]", 100), "see pic (<https://example.com/p.png>) and [r][1]");
  assert.equal(preview("a\n\n```sh\nrun this now please", 19), "a\n\n```sh\nrun this…\n```");
  assert.equal(preview(undefined, 9), "");
});

const KNOWN = [
  { key: "claude", name: "Claude Code", run: ["claude"], installed: true },
  { key: "codex", name: "Codex", run: ["codex", "--no-daemon"], installed: true },
  { key: "opencode", name: "OpenCode", run: ["opencode"], installed: true },
  { key: "antigravity", name: "Antigravity", run: ["agy"], installed: true },
  { key: "amp", name: "Amp", run: ["amp"], installed: false },
];
test("a worker uses OpenCode unless its plan names another agent", () => {
  const card = parseCard("a.md", '---\nkind: plan\ntitle: x\nworkers: [{"name":"web","folder":"/w","task":"t"}]\n---\n');
  assert.equal(card.workers[0].agent, "opencode");
});
test("an agent is found by any of its names and started Herdr's way", () => {
  for (const n of ["claude", "Claude Code", "claude-code", " CLAUDE "]) assert.deepEqual(agentFor(n, KNOWN).run, ["claude"], n);
  assert.deepEqual(agentFor("codex", KNOWN).run, ["codex", "--no-daemon"]);
  for (const n of ["antigravity", "agy"]) assert.deepEqual(agentFor(n, KNOWN).run, ["agy"], n);
});
test("an agent that is unknown or not installed is refused, naming the ones there are", () => {
  assert.throws(() => agentFor("rm", KNOWN), /rm.*Claude Code, Codex, OpenCode, Antigravity/);
  assert.throws(() => agentFor("rm -rf /", KNOWN), /does not know/);
  assert.throws(() => agentFor("amp", KNOWN), /Amp is not installed/);
});

const headed = (...lines) => `---\nkind: question\ntitle: x\n${lines.join("\n")}\n---\nBody`;
test("an empty answer or start time does not hide a card", () => {
  for (const line of ["answer:", "answer: null", 'answer: ""', "answer: ~", "started: 0", "started:"]) {
    const card = parseCard("a.md", headed(line));
    assert.equal(inboxItems([card], []).length, 1, line);
    const text = withAnswer(headed(line), "Yes", 5);
    assert.equal(parseCard("a.md", text).answer, "Yes", line);
  }
});
test("replies over several lines are read", () => {
  assert.deepEqual(parseCard("a.md", headed("replies:", "  - Yes", '  - "No, wait"', "from: web")).replies, ["Yes", "No, wait"]);
  assert.equal(parseCard("a.md", headed("replies:", "- Yes", "from: web")).from, "web");
  const plan = parseCard("a.md", "---\nkind: plan\ntitle: x\nworkers:\n  - name: web\n    folder: /w\n---\n");
  assert.equal(plan.broken, true); assert.match(plan.reason, /workers/);
});

test("preview shows where a link leads, and each address is a link", () => {
  const p = (t) => preview(t, 999);
  assert.equal(p("a [name](https://x.test/a?b=1 \"T\") and https://x.test/b, <https://x.test/c>."), "a name (<https://x.test/a?b=1>) and <https://x.test/b>, <https://x.test/c>.");
  assert.equal(p("[doc](docs/a.md) [1]: https://x.test"), "doc (`docs/a.md`) [1]: <https://x.test>");
  assert.equal(p("[[ABC-1] nested](https://x.test/a) and [https://x.test/a](https://x.test/a)"), "[ABC-1] nested (<https://x.test/a>) and <https://x.test/a>");
  for (const code of ["`https://x.test`", "```\ncurl https://x.test\n[a](b)\n```"]) assert.equal(p(code), code);
  assert.equal(p("- [ ] todo [x] and a[0](b)"), "- [ ] todo [x] and a0 (`b`)");
});

test("hostile text is drawn fast", () => {
  for (const part of ["[](a", "[", "[a](b ", "`", "```", "https://", "![x](<", "[](a>b", "http://.", "\n[a"]) {
    const from = process.cpuUsage(); preview(part.repeat(30_000), 20_000);
    const ms = process.cpuUsage(from).user / 1000; // not the clock: other tests run at the same time
    assert.ok(ms < 500, `${part}: ${Math.round(ms)} ms`);
  }
  assert.ok(preview("[a](https://x.test/1) ".repeat(9000), 20_000).length < 40_000);
});
test("only links to github.com may open", () => {
  assert.equal(openable("https://github.com/team/web"), true);
  for (const u of ["HTTPS://evil.test", "https://github.com.evil.test/", "https://github.com@evil.test/", "http://github.com/a", "file:///etc", "", null]) assert.equal(openable(u), false, String(u));
  assert.equal(preview("<HTTPS://x.test/a>", 99), "<HTTPS://x.test/a>");
});

const draft = (head, body = "Hi") => `---\ntitle: "Tell Mia"\n${head}\n---\n${body}`;

test("a comment names one ticket", () => {
  assert.equal(parseCard("a.md", draft("kind: comment\nticket: ABC-1")).ticket, "ABC-1");
  assert.equal(parseCard("a.md", draft('kind: comment\nticket: "A_2-10"')).ticket, "A_2-10");
  for (const t of ["ticket: ABC-1,ABC-2", "ticket: abc-1", "ticket: ../x", "ticket:\n  - ABC-1", "ticket:", "from: x"]) {
    const c = parseCard("a.md", draft(`kind: comment\n${t}`));
    assert.ok(c.broken, t);
    assert.match(c.reason, /ticket/);
  }
});
test("a reply names one thread", () => {
  assert.equal(parseCard("a.md", draft("kind: reply\nthread: C0123ABCD/1700000000.000100")).thread, "C0123ABCD/1700000000.000100");
  for (const t of ["thread: C0123ABCD", "thread: C0123ABCD/17", "thread: C0123ABCD/1700000000.000100 C2/1", "thread:\n  - C0123ABCD/1700000000.000100", "from: x"]) {
    const c = parseCard("a.md", draft(`kind: reply\n${t}`));
    assert.ok(c.broken, t);
    assert.match(c.reason, /thread/);
  }
});
test("what is sent is the card's text", () => {
  assert.equal(sendText(parseCard("a.md", draft("kind: comment\nticket: ABC-1", "\n Hi *there* <@U1> \n\n"))), "Hi *there* <@U1>");
  const empty = parseCard("a.md", draft("kind: comment\nticket: ABC-1", " \n"));
  assert.ok(empty.broken);
  assert.match(empty.reason, /text/);
});
test("a card being sent cannot be sent again", () => {
  const text = draft("kind: comment\nticket: ABC-1"), once = withSending(text, 5000), card = parseCard("a.md", once);
  assert.equal(card.sending, 5000);
  assert.throws(() => withSending(once, 6000), /already/);
  assert.equal(inboxItems([card], [])[0].sending, 5000);
  assert.equal(sendText(card), "Hi");
  assert.equal(withoutSending(once), text);
  assert.equal(parseCard("a.md", withAnswer(once, "Sent", 7000)).answer, "Sent");
});

test("only known sites open", () => {
  const sites = ["https://github.com", "https://site.example", "https://old.example/jira"];
  for (const u of ["https://site.example/browse/ABC-1", "https://github.com/team/web", "https://old.example/jira/browse/A-1"]) assert.equal(openable(u, sites), true, u);
  for (const u of ["https://site.example.evil/", "http://site.example/", "https://site.example@evil/", "https://site.example", "https://old.example/x", "javascript:x"]) assert.equal(openable(u, sites), false, u);
  assert.equal(openable("https://site.example/browse/ABC-1"), false);
});
test("a card may bring a summary and a link", () => {
  const card = (more) => parseCard("a.md", `---\nkind: question\ntitle: x\n${more}---\nText\n`);
  assert.deepEqual([card("").summary, card("").link], ["", null]);
  const c = card('summary: "Two \\"ways\\""\nlink: https://github.com/a/b/pull/1\n');
  assert.deepEqual([c.summary, c.link], ['Two "ways"', "https://github.com/a/b/pull/1"]);
  assert.equal(card('link: "https://github.com/a/b/pull/1"\n').link, "https://github.com/a/b/pull/1");
  for (const bad of ["javascript:x", "http://e.x/1", "https://a@e.x/1", "https://e.x/a b", '"open']) assert.deepEqual([card(`link: ${bad}\n`).link, card(`link: ${bad}\n`).broken], [null, undefined], bad);
  assert.equal(card('summary: "never closed\n').summary, "");
});
test("words in the box go along with a pressed reply", () => {
  assert.equal(withWords("Yes, run it", "  "), "Yes, run it");
  assert.equal(withWords("Yes, run it", " Only on staging "), "Yes, run it. In their words: Only on staging");
});

test("the addresses in a text are found where they stand", () => {
  const text = preview("See [the page](https://x.test/a) or https://x.test/b, not `npm i`.\n\n```\ncurl https://x.test/c\n```", 500);
  assert.deepEqual(addresses(text).map(([from, to]) => text.slice(from, to)), ["https://x.test/a", "https://x.test/b"]);
  assert.deepEqual(addresses(""), []);
  const more = "www.x.test/a, mia@x.test. `www.x.test` awww.x ```\nwww.x.test\n```";
  assert.deepEqual(addresses(more).map(([from, to]) => more.slice(from, to)), ["www.x.test/a", "mia@x.test"]);
  const named = "a [ref][1] and b[0][2]\n\n[1]: https://x.test/c";
  assert.deepEqual(addresses(named).map(([from, to]) => named.slice(from, to)), ["ref"]);
  for (const part of ["www.", "[a][b]", "a@", "a.", "<https://", "`", "a@a."]) { const from = process.cpuUsage(); addresses(part.repeat(10_000)); assert.ok(process.cpuUsage(from).user < 500_000, part); }
});

test("a plan's workers take the chosen default agent when they name none", () => {
  const text = '---\nkind: plan\ntitle: x\nworkers: [{"name":"web","folder":"/w","task":"t"}]\n---\n';
  assert.equal(parseCard("a.md", text, "codex").workers[0].agent, "codex");
  assert.equal(parseCard("a.md", text).workers[0].agent, "opencode");
  const named = parseCard("b.md", '---\nkind: plan\ntitle: x\nworkers: [{"name":"web","folder":"/w","agent":"claude","task":"t"}]\n---\n', "codex");
  assert.equal(named.workers[0].agent, "claude");
});

test("a plan's folder may be a Windows full path, and backslashes become slashes", () => {
  const c = parseCard("x.md", formatCard(plan([worker("web", { folder: "C:\\code\\web" })])));
  assert.equal(c.workers[0].folder, "C:/code/web");
  const ok = (folder) => canStart(plan([worker("web", { folder })]), 0);
  assert.deepEqual([ok("C:/code/web"), ok("C:\\code\\web")], [{ ok: true }, { ok: true }]);
  assert.match(ok("C:web").reason, /full path/);
  assert.match(ok("code/web").reason, /full path/);
});

test("a network share is refused with a sentence", () => {
  // A plan a person or C.A.T writes: backslashes become slashes when the card is read.
  const share = (folder) => canStart(parseCard("c.md", formatCard(plan([worker("web", { folder })]))), 0);
  for (const folder of ["//server/share/web", "\\\\server\\share\\web"]) assert.match(share(folder).reason, /network share, which is not supported yet/);
});
