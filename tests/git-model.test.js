// git-model.js: the pure reading model of the Git panel (log records, lanes, status, changed files, diffs, word
// marks, words). No Herdr, no git, no files.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ageWords, aheadBehind, attachLabels, countText, countWord, diffHeadline, diffNote, diffRows, fileRows, fileTotals, fileWords, filterNote,
  kindOf, lanes, parseDiff, parseForEachRef, parseHunkHeader, parseLog, parseNameStatusZ, parseNumstatZ, parseStatusZ, reflogTime,
  parseBranchRefs, parseWorktrees, repoNameFromRemote, shortParent, untrackedFilesFromZ, wordSegments,
} from "../mods/meoworc/git-model.js";

const NUL = "\x00";
const logRecord = (fields) => fields.join(NUL) + NUL; // the -z record ends in NUL too
const commit = (hash, parents, extra = {}) => ({ hash, parents, ...extra });

const ref = (full, short, object, peeled = "", symref = "") => [full, short, object, peeled, symref].join(NUL) + "\n";

test("labels come from for-each-ref with exact names: commas, a local origin/x, a tag, a remote HEAD skipped", () => {
  const refs = parseForEachRef([
    ref("refs/heads/main", "main", "c1"),
    ref("refs/heads/feat/a,b", "feat/a,b", "c2"),
    ref("refs/heads/origin/x", "origin/x", "c3"),
    ref("refs/remotes/origin/main", "origin/main", "c1"),
    ref("refs/remotes/origin/HEAD", "origin/HEAD", "c1", "", "refs/remotes/origin/main"),
    ref("refs/remotes/origin/feat/a,b", "origin/feat/a,b", "c2"),
    ref("refs/tags/v1,2", "v1,2", "tagobj", "c2"),
    ref("refs/tags/light", "light", "c1"),
  ].join(""));
  assert.deepEqual(refs.map((r) => [r.full, r.short, r.object, r.peeled, r.symref]), [
    ["refs/heads/main", "main", "c1", null, null],
    ["refs/heads/feat/a,b", "feat/a,b", "c2", null, null],
    ["refs/heads/origin/x", "origin/x", "c3", null, null],
    ["refs/remotes/origin/main", "origin/main", "c1", null, null],
    ["refs/remotes/origin/HEAD", "origin/HEAD", "c1", null, "refs/remotes/origin/main"],
    ["refs/remotes/origin/feat/a,b", "origin/feat/a,b", "c2", null, null],
    ["refs/tags/v1,2", "v1,2", "tagobj", "c2", null],
    ["refs/tags/light", "light", "c1", null, null],
  ]);
  const commits = attachLabels([{ hash: "c1" }, { hash: "c2" }, { hash: "c3" }], refs, { headBranch: "main" });
  assert.deepEqual(commits[0].labels.map((l) => `${l.kind}:${l.name}${l.head ? ":head" : ""}`), ["branch:main:head", "tag:light", "remote:origin/main"]);
  assert.deepEqual(commits[1].labels.map((l) => `${l.kind}:${l.name}`), ["branch:feat/a,b", "tag:v1,2", "remote:origin/feat/a,b"], "a comma in a branch and a tag stays whole; an annotated tag points at its commit");
  assert.deepEqual(commits[2].labels.map((l) => `${l.kind}:${l.name}`), ["branch:origin/x"], "a local branch named origin/x is a branch, not a remote");
  // Detached HEAD: a HEAD label on the commit, from the caller's headOid.
  const detached = attachLabels([{ hash: "c1" }], refs, { headBranch: null, headOid: "c1" });
  assert.deepEqual(detached[0].labels.map((l) => `${l.kind}:${l.name}`), ["head:HEAD", "branch:main", "tag:light", "remote:origin/main"]);
  assert.deepEqual(attachLabels([{ hash: "zz" }], refs).length, 1);
  assert.deepEqual(attachLabels([{ hash: "c1" }], []), [{ hash: "c1", labels: [] }]);
});

test("parseLog: eight NUL-separated fields; tabs, commas, separators and line breaks in messages stay whole", () => {
  const one = logRecord(["a".repeat(40), "b".repeat(40) + " c".repeat(40), "Mia", "mia@example.com", "1700000000", "1700000001", "first\tsubject \x1f x", "first\tsubject \x1f x\n\nbody line\n\n"]);
  const two = logRecord(["d".repeat(40), "", "Ada", "ada@example.com", "1690000000", "1690000000", "root", "root\n"]);
  const commits = parseLog(one + two);
  assert.equal(commits.length, 2);
  assert.deepEqual([commits[0].short, commits[0].author, commits[0].authorTime, commits[0].time], ["aaaaaaa", "Mia", 1700000000000, 1700000001000]);
  assert.deepEqual(commits[0].parents.length, 41);
  assert.equal(commits[0].subject, "first\tsubject \x1f x", "subject keeps tabs and the unit separator");
  assert.equal(commits[0].message, "first\tsubject \x1f x\n\nbody line", "message keeps the body, trailing breaks trimmed");
  assert.deepEqual(commits[0].labels, [], "labels come from for-each-ref, not from the log text");
  assert.deepEqual(commits[1].parents, []);
  assert.equal(commits[1].message, "root");
  assert.deepEqual(parseLog(""), []);
  assert.deepEqual(parseLog(null), []);
});

test("lanes: linear, a branch and its merge curve, an octopus merge, several roots", () => {
  // linear: one lane straight through, no incoming on the first row
  const lin = lanes([commit("C", ["B"]), commit("B", ["A"]), commit("A", [])]);
  assert.deepEqual(lin.rows.map((r) => [r.lane, r.incoming, r.edges.map((e) => `${e.from}>${e.to}:${e.kind}`)]),
    [[0, false, ["0>0:straight"]], [0, true, ["0>0:straight"]], [0, true, []]]);
  assert.equal(lin.width, 1);

  // merge: M merges P (mainline lane 0) and F (branch lane 1); F's parent A is already waiting in lane 0.
  const merge = lanes([
    commit("M", ["B", "F"]), commit("F", ["A"]), commit("B", ["A"]), commit("A", []),
  ]);
  assert.deepEqual(merge.rows.map((r) => [r.commit.hash, r.lane, r.incoming, r.edges.map((e) => `${e.from}>${e.to}`)]),
    [["M", 0, false, ["0>0", "0>1"]], ["F", 1, true, ["1>1"]], ["B", 0, true, ["0>1"]], ["A", 1, true, []]]);
  // B's line bends to lane 1 where A waits, and the lane closes after A. No lane ever vanishes mid-graph.
  assert.equal(merge.width, 2);
  assert.equal(merge.rows[0].after.length, 2);
  assert.equal(merge.rows[0].before[1] ?? null, null);
  assert.equal(merge.rows[1].before[1], "F", "the line into F comes from above in lane 1");
  assert.equal(merge.rows[2].edges[0].kind, "curve");

  // octopus: three parents, all open at once
  const oct = lanes([commit("O", ["A", "B", "C"]), commit("A", []), commit("B", []), commit("C", [])]);
  assert.deepEqual(oct.rows[0].edges.map((e) => [e.from, e.to, e.kind]), [[0, 0, "straight"], [0, 1, "branch"], [0, 2, "branch"]]);
  assert.equal(oct.width, 3);
  assert.deepEqual(oct.rows.map((r) => r.lane), [0, 0, 1, 2]);

  // several roots: a second root simply starts its own lane when it is not pending anywhere
  const roots = lanes([commit("D", ["B"]), commit("E", []), commit("B", [])]);
  assert.deepEqual(roots.rows.map((r) => r.lane), [0, 1, 0]);
  assert.equal(roots.rows[1].incoming, false);

  // the same lane number is kept for a whole branch; no row claims a lane wider than the graph
  for (const g of [lin, merge, oct, roots]) for (const r of g.rows) assert.ok(r.lane < r.width && r.width <= g.width);
});

test("parseStatusZ: branch, upstream, ahead/behind, staged, not staged, renamed and untracked files", () => {
  const text = [
    "# branch.oid " + "f".repeat(40),
    "# branch.head main",
    "# branch.upstream origin/main",
    "# branch.ab +2 -1",
    "1 .M N... 100644 100644 100644 aaa bbb src/a file.txt",
    "1 A. N... 000000 100644 100644 aaa bbb new.txt",
    "2 RM N... 100644 100644 100644 aaa bbb R100 c name.txt",
    "b name.txt",
    "u UU N... 100644 100644 100644 100644 aaa bbb ccc both.txt",
    "? new dir",
    "? top file.txt",
    "! ignored.log",
    "",
  ].join(NUL);
  const s = parseStatusZ(text);
  assert.deepEqual([s.oid, s.branch, s.upstream, s.ahead, s.behind], ["f".repeat(40), "main", "origin/main", 2, 1]);
  assert.deepEqual(s.entries.map((e) => [e.path, e.x, e.y, e.untracked, e.conflicted]), [
    ["src/a file.txt", ".", "M", false, false],
    ["new.txt", "A", ".", false, false],
    ["c name.txt", "R", "M", false, false],
    ["both.txt", "U", "U", false, true],
    ["new dir", "?", "?", true, false],
    ["top file.txt", "?", "?", true, false],
  ]);
  assert.equal(s.entries[2].origPath, "b name.txt");
  assert.deepEqual([s.staged, s.unstaged, s.untracked, s.conflicted], [2, 2, 2, 1]);
  // empty repository and detached HEAD
  const empty = parseStatusZ(["# branch.oid (initial)", "# branch.head main", ""].join(NUL));
  assert.deepEqual([empty.oid, empty.branch, empty.ahead, empty.behind], [null, "main", 0, 0]);
  const det = parseStatusZ(["# branch.oid " + "a".repeat(40), "# branch.head (detached)", ""].join(NUL));
  assert.deepEqual([det.oid, det.branch], ["a".repeat(40), null]);
});

test("name-status and numstat -z: added, modified, deleted, renamed with a score and a binary file", () => {
  const names = parseNameStatusZ(["M", "src/a.ts", "A", "b c.txt", "D", "old.txt", "R100", "was.txt", "now.txt", ""].join(NUL));
  assert.deepEqual(names, [
    { code: "M", origPath: null, path: "src/a.ts" }, { code: "A", origPath: null, path: "b c.txt" },
    { code: "D", origPath: null, path: "old.txt" }, { code: "R100", origPath: "was.txt", path: "now.txt" },
  ]);
  const nums = parseNumstatZ(["12\t3\tsrc/a.ts", "1\t0\tb c.txt", "0\t5\told.txt", "0\t0\t", "was.txt", "now.txt", "-\t-\tpic.png", ""].join(NUL));
  assert.deepEqual(nums, [
    { added: 12, removed: 3, path: "src/a.ts", origPath: null }, { added: 1, removed: 0, path: "b c.txt", origPath: null },
    { added: 0, removed: 5, path: "old.txt", origPath: null }, { added: 0, removed: 0, path: "now.txt", origPath: "was.txt" },
    { added: null, removed: null, path: "pic.png", origPath: null },
  ]);
  const files = fileRows(names, nums);
  assert.deepEqual(files.map((f) => [f.name, f.folder, f.letter, f.word, f.added, f.removed, f.binary]),
    [["a.ts", "src", "M", "Modified", 12, 3, false], ["b c.txt", "", "A", "Added", 1, 0, false],
      ["old.txt", "", "D", "Deleted", 0, 5, false], ["now.txt", "", "R", "Renamed", 0, 0, false]]);
  assert.equal(files[3].origPath, "was.txt");
  assert.equal(kindOf("R100")[1], "Renamed");
  assert.equal(kindOf("T")[1], "Type change");
  assert.equal(kindOf("")[1], "Modified");
  assert.deepEqual(fileTotals(files), { added: 13, removed: 8 });
  assert.deepEqual(fileTotals([]), { added: 0, removed: 0 });
});

test("repoNameFromRemote, reflogTime, hunk header, short parent, counts and ages", () => {
  assert.equal(repoNameFromRemote("git@github.com:rakamaheka22/herdr-meoworc.git"), "herdr-meoworc");
  assert.equal(repoNameFromRemote("https://github.com/example/proj.git"), "example/proj".split("/")[1]);
  assert.equal(repoNameFromRemote("C:\\repos\\mine.git"), "mine");
  assert.equal(repoNameFromRemote("/srv/git/team/repo.git/"), "repo");
  assert.equal(repoNameFromRemote(""), null);
  assert.equal(reflogTime("refs/remotes/origin/main@{1700000000}"), 1700000000000);
  assert.equal(reflogTime("nope"), null);
  assert.deepEqual(parseHunkHeader("@@ -1,4 +2,5 @@ function name"), { oldStart: 1, oldCount: 4, newStart: 2, newCount: 5, section: "function name" });
  assert.deepEqual(parseHunkHeader("@@ -0,0 +1 @@"), { oldStart: 0, oldCount: 0, newStart: 1, newCount: 1, section: "" });
  assert.equal(parseHunkHeader("not a hunk"), null);
  assert.equal(shortParent("abcdef1234567890"), "abcdef1");
  assert.equal(aheadBehind(2, 1), "2 ahead, 1 behind");
  assert.equal(aheadBehind(1, 0), "1 ahead");
  assert.equal(aheadBehind(0, 1), "1 behind");
  assert.equal(aheadBehind(0, 0), "");
  const now = 1_700_000_000_000;
  assert.equal(ageWords(now - 10e3, now), "just now");
  assert.equal(ageWords(now - 5 * 60e3, now), "5 min ago");
  assert.equal(ageWords(now - 3 * 3600e3, now), "3 h ago");
  assert.equal(ageWords(now - 3 * 86400e3, now), "3 days ago");
  assert.equal(ageWords(null, now), "");
  assert.equal(countWord(1, "file"), "1 file");
  assert.equal(countWord(3, "file"), "3 files");
  assert.equal(countWord(2, "commit"), "2 commits");
});

test("parseDiff: hunks with old and new numbers, a content line that looks like a header, CRLF and word marks", () => {
  const diff = [
    "diff --git a/src/app.ts b/src/app.ts",
    "index 1111111..2222222 100644",
    "--- a/src/app.ts",
    "+++ b/src/app.ts",
    "@@ -1,4 +1,5 @@ function count()",
    " const x = 1;",
    "-const count = 10;",
    "+const count = 20;",
    "+const extra = true;",
    "--- not a header, a removed line of text -- text",
    "+return count;",
    " ",
    "@@ -20,2 +21,2 @@",
    " line 20",
    "-old 21",
    "+new 21",
    "\\ No newline at end of file",
    "",
  ].join("\n");
  const d = parseDiff(diff);
  assert.deepEqual([d.added, d.removed, d.hunks.length, d.binary, d.empty], [4, 3, 2, false, false]);
  const h = d.hunks[0];
  assert.deepEqual(h.lines.map((l) => [l.kind, l.oldNo ?? null, l.newNo ?? null, l.text]), [
    ["ctx", 1, 1, "const x = 1;"],
    ["del", 2, null, "const count = 10;"],
    ["add", null, 2, "const count = 20;"],
    ["add", null, 3, "const extra = true;"],
    ["del", 3, null, "-- not a header, a removed line of text -- text"],
    ["add", null, 4, "return count;"],
    ["ctx", 4, 5, ""],
  ]);
  assert.deepEqual(d.hunks[1].lines.map((l) => [l.kind, l.oldNo ?? null, l.newNo ?? null]), [["ctx", 20, 21], ["del", 21, null], ["add", null, 22], ["mark", null, null]]);
  // Changed pair: "10" and "20" marked whole, the shared "const count = " plain.
  const del = h.lines[1], add = h.lines[2];
  assert.deepEqual(del.words, [{ text: "const count = ", changed: false }, { text: "10", changed: true }, { text: ";", changed: false }]);
  assert.deepEqual(add.words, [{ text: "const count = ", changed: false }, { text: "20", changed: true }, { text: ";", changed: false }]);
  assert.equal(h.lines[3].words, undefined, "no pair for the extra added line");
  // A content line starting with "++" or "--" is content, not a header.
  const tricky = parseDiff(["diff --git a/x b/x", "@@ -1,1 +1,1 @@", "--- old text", "+++ new text", ""].join("\n"));
  assert.deepEqual(tricky.hunks[0].lines.map((l) => [l.kind, l.text]), [["del", "-- old text"], ["add", "++ new text"]]);
  assert.deepEqual([tricky.removed, tricky.added], [1, 1]);
  // CRLF file contents: the trailing CR is not shown.
  const crlf = parseDiff("diff --git a/w.txt b/w.txt\n@@ -1 +1 @@\n-old\r\n+new\r\n");
  assert.deepEqual(crlf.hunks[0].lines.map((l) => l.text), ["old", "new"]);
});

test("parseDiff: binary, new, deleted, empty, mode only, renamed, copied and submodule in words", () => {
  const binary = parseDiff("diff --git a/pic.png b/pic.png\nindex 1..2 100644\nBinary files a/pic.png and b/pic.png differ\n");
  assert.equal(binary.binary, true);
  assert.equal(diffNote(binary), "A binary file: its lines cannot be shown.");
  assert.equal(diffRows(binary).total, 0);

  const newFile = parseDiff("diff --git a/a.txt b/a.txt\nnew file mode 100644\nindex 0000000..1111111\n--- /dev/null\n+++ b/a.txt\n@@ -0,0 +1,2 @@\n+hello\n+world\n");
  assert.deepEqual([newFile.newFile, newFile.added, newFile.removed, newFile.empty], [true, 2, 0, false]);
  assert.equal(diffHeadline(newFile, { path: "a.txt" }), "A new file");
  assert.equal(diffNote(newFile, { path: "a.txt" }), null, "new with lines: the lines are the note");

  const deleted = parseDiff("diff --git a/b.txt b/b.txt\ndeleted file mode 100644\n--- a/b.txt\n+++ /dev/null\n@@ -1,1 +0,0 @@\n-bye\n");
  assert.deepEqual([deleted.deleted, deleted.added, deleted.removed], [true, 0, 1]);
  assert.equal(diffHeadline(deleted, { path: "b.txt" }), "A deleted file");

  const emptyNew = parseDiff("diff --git a/e.txt b/e.txt\nnew file mode 100644\nindex 0000000..e69de29\n");
  assert.equal(diffNote(emptyNew, { path: "e.txt" }), "A new empty file.");
  const emptyDel = parseDiff("diff --git a/e.txt b/e.txt\ndeleted file mode 100644\nindex e69de29..0000000\n");
  assert.equal(diffNote(emptyDel, { path: "e.txt" }), "A deleted empty file.");

  const mode = parseDiff("diff --git a/run.sh b/run.sh\nold mode 100644\nnew mode 100755\n");
  assert.deepEqual([mode.modeOnly, mode.oldMode, mode.newMode], [true, "100644", "100755"]);
  assert.equal(diffNote(mode, { path: "run.sh" }), "Only the file's mode changed: 100644 to 100755.");
  assert.equal(diffHeadline(mode, { path: "run.sh" }), "Mode 100644 to 100755");

  const renamed = parseDiff("diff --git a/old name.txt b/new name.txt\nsimilarity index 100%\nrename from old name.txt\nrename to new name.txt\n");
  assert.equal(renamed.renamed, true);
  assert.equal(diffNote(renamed, { path: "new name.txt", origPath: "old name.txt" }), "Renamed from old name.txt, with no change inside.");
  assert.equal(diffHeadline(renamed, { path: "new name.txt", origPath: "old name.txt" }), "Renamed from old name.txt");
  const renamedChanged = parseDiff("diff --git a/a b/b\nsimilarity index 80%\nrename from a\nrename to b\n--- a/a\n+++ b/b\n@@ -1 +1 @@\n-x\n+y\n");
  assert.equal(diffHeadline(renamedChanged, { origPath: "a" }), "Renamed from a");
  assert.equal(diffNote(renamedChanged, { origPath: "a" }), null);
  const copied = parseDiff("diff --git a/a b/b\nsimilarity index 100%\ncopy from a\ncopy to b\n");
  assert.equal(diffNote(copied), "Copied, with no change inside.");

  const sub = parseDiff("diff --git a/lib b/lib\nindex 1..2 160000\n--- a/lib\n+++ b/lib\n@@ -1 +1 @@\n-Subproject commit 1111111111111111111111111111111111111111\n+Subproject commit 2222222222222222222222222222222222222222\n");
  assert.equal(sub.submodule, true);
  assert.equal(diffHeadline(sub), "A submodule");
  assert.equal(diffNote(sub), "A submodule: its lines show which commit it points to.");
  assert.equal(diffRows(sub).total, 3);
});

test("wordSegments: whole words grow, shared text stays plain, different lines share nothing", () => {
  assert.deepEqual(wordSegments("fooBar", "fooBaz"), [[{ text: "foo", changed: false }, { text: "Bar", changed: true }], [{ text: "foo", changed: false }, { text: "Baz", changed: true }]]);
  assert.deepEqual(wordSegments("    indent()", "    span()"), [[{ text: "    ", changed: false }, { text: "indent", changed: true }, { text: "()", changed: false }], [{ text: "    ", changed: false }, { text: "span", changed: true }, { text: "()", changed: false }]]);
  assert.deepEqual(wordSegments("abc", "xyz"), [[{ text: "abc", changed: true }], [{ text: "xyz", changed: true }]]);
  assert.deepEqual(wordSegments("", "new"), [[], [{ text: "new", changed: true }]]);
  assert.deepEqual(wordSegments("same", "same"), [[{ text: "same", changed: false }], [{ text: "same", changed: false }]]);
  // A paired block of lines with nothing in common stays unmarked (no words on the pair).
  const d = parseDiff("diff --git a/f b/f\n@@ -1,2 +1,2 @@\n-alpha beta gamma\n-one two three\n+totally different\n+another thing\n");
  assert.equal(d.hunks[0].lines[0].words, undefined);
  // Paired alike lines do get marks.
  const w = parseDiff("diff --git a/f b/f\n@@ -1 +1 @@\n-let total = 10;\n+let total = 20;\n");
  assert.deepEqual(w.hunks[0].lines[1].words, [{ text: "let total = ", changed: false }, { text: "20", changed: true }, { text: ";", changed: false }]);
});

test("parseDiff: a cut diff is marked; filterNote says what a filtered file shows", () => {
  const whole = parseDiff("diff --git a/f b/f\n@@ -1,2 +1,2 @@\n one\n-two\n+two!\n");
  assert.equal(whole.cut, false);
  // Cut in the middle of a hunk: the header asks for two old and two new lines, only one of each arrived.
  const cut = parseDiff("diff --git a/f b/f\n@@ -1,2 +1,2 @@\n one\n-two\n");
  assert.equal(cut.cut, true);
  // Cut without its final newline after a closed hunk is still known as cut.
  const noEnd = parseDiff("diff --git a/f b/f\n@@ -1,1 +1,1 @@\n-x\n+y");
  assert.equal(noEnd.cut, true);
  const cutEmpty = parseDiff("diff --git a/f b/f\n@@ -1,1 +1,1 @@\n-x\n");
  assert.equal(cutEmpty.cut, true);
  // A whole diff ending in a newline is fine; so is a binary one.
  assert.equal(parseDiff("diff --git a/f b/f\n@@ -1 +1 @@\n-x\n+y\n").cut, false);
  assert.equal(parseDiff("diff --git a/p b/p\nBinary files a/p and b/p differ\n").cut, false);
  assert.equal(filterNote(null), null);
  assert.match(filterNote("lfs"), /Git LFS filtered file/);
  assert.match(filterNote("lfs"), /pointer text/);
  assert.match(filterNote("lfs"), /does not run the filter/);
  assert.match(filterNote("encrypt"), /encrypt filtered file/);
});

test("diffRows: hunk headers then lines, with a limit and how many are left", () => {
  const d = parseDiff("diff --git a/f b/f\n@@ -1,3 +1,3 @@ a\n one\n-two\n+two!\n three\n@@ -10,1 +10,1 @@\n-x\n+y\n");
  const all = diffRows(d);
  assert.equal(all.total, 8);
  assert.equal(all.more, 0);
  assert.deepEqual(all.rows.map((r) => r.kind), ["hunk", "ctx", "del", "add", "ctx", "hunk", "del", "add"]);
  const part = diffRows(d, 4);
  assert.equal(part.rows.length, 4);
  assert.equal(part.more, 4);
  assert.deepEqual(part.rows[0], { kind: "hunk", text: "@@ -1,3 +1,3 @@ a" });
  assert.equal(part.rows[2].oldNo, 2);
  assert.equal(part.rows[3].newNo, 2);
  assert.equal(diffRows(null).total, 0);
});

test("untracked files: the first 40 names, a count up to 1,000, then 1,000+", () => {
  const z = (names) => names.map((n) => `${n}\0`).join("");
  const few = untrackedFilesFromZ(z(["a.txt", "newdir/b.txt"]));
  assert.deepEqual(few, { names: ["a.txt", "newdir/b.txt"], count: 2, capped: false });
  const many = untrackedFilesFromZ(z(Array.from({ length: 45 }, (_, i) => `u${i}.txt`)));
  assert.equal(many.names.length, 40, "only the first 40 are named");
  assert.deepEqual([many.count, many.capped], [45, false]);
  const exact = untrackedFilesFromZ(z(Array.from({ length: 1000 }, (_, i) => `u${i}.txt`)));
  assert.deepEqual([exact.count, exact.capped], [1000, false], "exactly 1,000 is not 1,000+");
  const over = untrackedFilesFromZ(z(Array.from({ length: 1500 }, (_, i) => `u${i}.txt`)));
  assert.deepEqual([over.names.length, over.count, over.capped], [40, 1000, true], "past the cap it stops counting");
  assert.equal(countText(over.count, over.capped), "1,000+");
  assert.equal(fileWords(over.count, over.capped), "1,000+ files");
  assert.equal(fileWords(0), "0 files"); assert.equal(fileWords(1), "1 file"); assert.equal(countText(7), "7");
});

test("parseWorktrees: main and linked worktrees, their folders, branch or detached", () => {
  const text = [
    "worktree /home/mia/projects/web-shop",
    "HEAD 1111111111111111111111111111111111111111",
    "branch refs/heads/main",
    "",
    "worktree /home/mia/projects/web-shop review",
    "HEAD 2222222222222222222222222222222222222222",
    "branch refs/heads/feat/x",
    "",
    "worktree /home/mia/projects/detached",
    "HEAD 3333333333333333333333333333333333333333",
    "detached",
    "",
  ].join("\n");
  const list = parseWorktrees(text);
  assert.deepEqual(list.map((w) => [w.path, w.branch, w.detached]), [
    ["/home/mia/projects/web-shop", "main", false],
    ["/home/mia/projects/web-shop review", "feat/x", false],
    ["/home/mia/projects/detached", null, true],
  ]);
  assert.deepEqual(parseWorktrees(""), []);
  assert.equal(parseWorktrees("worktree /x\nHEAD abc\nbare\n")[0].bare, true);
});

test("parseBranchRefs: current local first, newest next, ahead/behind, worktrees, remote branches with slashy remotes", () => {
  const N = "\0";
  const local = [
    ["refs/heads/feat/x", "b".repeat(40), "1700000100", "second thing", "origin/feat/x", "[ahead 1, behind 2]"].join(N),
    ["refs/heads/main", "a".repeat(40), "1700000200", "first", "origin/main", "[gone]"].join(N),
    ["refs/heads/wt", "c".repeat(40), "1700000050", "in another worktree", "", ""].join(N),
  ].join("\n");
  const remote = [
    ["refs/remotes/origin/feat/x", "b".repeat(40), "1700000100", "second thing", ""].join(N),
    ["refs/remotes/origin/HEAD", "a".repeat(40), "1700000200", "first", "refs/remotes/origin/main"].join(N),
    ["refs/remotes/team/one/main", "d".repeat(40), "1700000250", "from team remote", ""].join(N),
  ].join("\n");
  const out = parseBranchRefs(local, remote, {
    current: "main", remotes: ["origin", "team/one"], folder: "/work/repo",
    worktrees: [{ path: "/work/repo", branch: "main" }, { path: "/work/other", branch: "wt" }],
  });
  assert.deepEqual(out.locals.map((b) => b.name), ["main", "feat/x", "wt"], "current first, then newest");
  const main = out.locals[0], feat = out.locals[1], wt = out.locals[2];
  assert.deepEqual([main.current, main.gone, main.ahead, main.behind, main.worktree], [true, true, 0, 0, null]);
  assert.deepEqual([feat.current, feat.ahead, feat.behind, feat.upstream, feat.subject], [false, 1, 2, "origin/feat/x", "second thing"]);
  assert.equal(feat.at, 1700000100000);
  assert.equal(wt.worktree, "/work/other", "a branch checked out in another worktree says where");
  assert.deepEqual(out.remotes.map((b) => [b.name, b.remote, b.branch, b.localExists]), [
    ["team/one/main", "team/one", "main", true],
    ["origin/feat/x", "origin", "feat/x", true],
  ]);
  assert.equal(out.remotes.some((b) => b.name.endsWith("/HEAD")), false, "remote HEAD is not a branch");
});
