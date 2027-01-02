// Reading a git repository for the Git panel: log records, the lane graph, uncommitted status, changed-file
// lists and unified diffs with word marks. Pure (no imports), so Node can test it. git.js runs git and hands
// the text here; nothing in this file runs a program or reads a file.

const SEP = "\x00";

/** Commits from `git log -z --format=%H%x00%P%x00%an%x00%ae%x00%at%x00%ct%x00%s%x00%B`: eight NUL-separated
 *  fields per commit. Commit texts may hold any other character (tabs, commas, \x1f, \x1e, line breaks).
 *  Labels are not taken from `%D` (where a comma in a name breaks them); attachLabels() adds them from
 *  git for-each-ref with the exact ref names. */
export function parseLog(text) {
  const tokens = String(text ?? "").split(SEP);
  const out = [];
  for (let i = 0; i + 7 < tokens.length; i += 8) {
    const hash = tokens[i];
    if (!hash) continue;
    const message = String(tokens[i + 7] ?? "").replace(/\s+$/, "");
    out.push({
      hash, short: hash.slice(0, 7), parents: tokens[i + 1] ? tokens[i + 1].split(" ").filter(Boolean) : [],
      author: tokens[i + 2], email: tokens[i + 3], authorTime: Number(tokens[i + 4]) * 1000 || 0,
      time: Number(tokens[i + 5]) * 1000 || 0, subject: tokens[i + 6], message, labels: [],
    });
  }
  return out;
}

/** `git for-each-ref --format=%(refname)%00%(refname:short)%00%(objectname)%00%(*objectname)%00%(symref)`:
 *  one ref per line, fields NUL-separated (ref names hold no newline or NUL). */
export function parseForEachRef(text) {
  const out = [];
  for (const line of String(text ?? "").split("\n")) {
    if (!line) continue;
    const [full, short, object, peeled, symref] = line.split(SEP);
    if (!full) continue;
    out.push({ full, short: short ?? "", object: object ?? "", peeled: peeled || null, symref: symref || null });
  }
  return out;
}

/** Exact labels for commits from parsed refs: a local branch is always a branch (even named origin/x), a
 *  remote-tracking ref is a remote (its <remote>/HEAD is skipped), a tag is a tag (annotated tags peeled to
 *  their commit). The current branch is marked head, or a detached HEAD gets a HEAD label. */
export function attachLabels(commits, refs, { headBranch = null, headOid = null } = {}) {
  const map = new Map();
  const add = (hash, label) => {
    if (!hash) return;
    const list = map.get(hash) ?? [];
    list.push(label);
    map.set(hash, list);
  };
  for (const r of refs) {
    if (!r || r.symref || !r.object) continue;
    if (r.full.startsWith("refs/heads/")) add(r.object, { kind: "branch", name: r.short, ...(headBranch && r.short === headBranch ? { head: true } : {}) });
    else if (r.full.startsWith("refs/remotes/")) {
      if (r.full.endsWith("/HEAD")) continue;
      add(r.object, { kind: "remote", name: r.short });
    } else if (r.full.startsWith("refs/tags/")) add(r.peeled || r.object, { kind: "tag", name: r.short });
  }
  const rank = (l) => (l.kind === "branch" && l.head ? 0 : l.kind === "branch" ? 1 : l.kind === "tag" ? 2 : 3);
  return commits.map((c) => {
    const list = [...(map.get(c.hash) ?? [])].sort((a, b) => rank(a) - rank(b));
    if (headOid && c.hash === headOid && !headBranch) list.unshift({ kind: "head", name: "HEAD", head: true });
    return { ...c, labels: list };
  });
}

/** The lane graph for commits newest first. Slots stay put: a lane never shifts its number once it is open, so
 *  lines run straight where they can and bend where a branch joins another. Each row has the commit's lane,
 *  whether a line comes into it from above, the lanes above (`before`) and below (`after`; null = free), and
 *  the edges from the commit down to its parents' lanes. */
export function lanes(commits) {
  let slots = [];
  const rows = [];
  let width = 0;
  for (const commit of commits) {
    let lane = slots.indexOf(commit.hash);
    const incoming = lane >= 0;
    if (!incoming) {
      lane = slots.indexOf(null);
      if (lane < 0) { lane = slots.length; slots.push(null); }
    }
    const before = slots.slice(); // lane holds the commit when a line comes in from above
    slots[lane] = null;
    const edges = [];
    for (let k = 0; k < commit.parents.length; k++) {
      const parent = commit.parents[k];
      let target = slots.indexOf(parent);
      if (target < 0) {
        if (k === 0) target = lane; // the first parent goes straight down the commit's own lane
        else {
          target = firstFreeRight(slots, lane);
          if (target < 0) { target = slots.length; slots.push(null); }
        }
        slots[target] = parent;
      }
      edges.push({ from: lane, to: target, kind: target === lane ? "straight" : k === 0 ? "curve" : "branch" });
    }
    let end = slots.length;
    while (end > 0 && slots[end - 1] === null) end--;
    slots = slots.slice(0, end);
    const after = slots.slice();
    const rowWidth = Math.max(lane + 1, before.length, after.length, ...edges.map((e) => e.to + 1));
    width = Math.max(width, rowWidth);
    rows.push({ commit, lane, incoming, before, after, edges, width: rowWidth });
  }
  return { rows, width };
}
function firstFreeRight(slots, lane) {
  for (let i = lane + 1; i < slots.length; i++) if (slots[i] === null) return i;
  for (let i = 0; i < lane; i++) if (slots[i] === null) return i;
  return -1;
}

/** The changed files of a commit or the uncommitted list: `name-status -z` and `numstat -z` joined by path. */
export function parseNameStatusZ(text) {
  const t = String(text ?? "").split(SEP);
  const out = [];
  for (let i = 0; i < t.length;) {
    const code = t[i];
    if (!code) { i++; continue; }
    if (code[0] === "R" || code[0] === "C") { out.push({ code, origPath: t[i + 1] ?? "", path: t[i + 2] ?? "" }); i += 3; }
    else { out.push({ code, origPath: null, path: t[i + 1] ?? "" }); i += 2; }
  }
  return out;
}

/** `git diff --numstat -z`: "added\tremoved\tpath\0", or for a rename "added\tremoved\t\0old\0new\0". */
export function parseNumstatZ(text) {
  const t = String(text ?? "").split(SEP);
  const out = [];
  for (let i = 0; i < t.length;) {
    const rec = t[i];
    if (!rec) { i++; continue; }
    const [a, r, ...rest] = rec.split("\t");
    const path0 = rest.join("\t");
    if (path0 !== "") { out.push({ added: num(a), removed: num(r), path: path0, origPath: null }); i++; }
    else { out.push({ added: num(a), removed: num(r), path: t[i + 2] ?? "", origPath: t[i + 1] ?? null }); i += 3; }
  }
  return out;
}
const num = (v) => (/^\d+$/.test(String(v)) ? Number(v) : null);

const KIND = { A: ["A", "Added"], M: ["M", "Modified"], D: ["D", "Deleted"], R: ["R", "Renamed"], C: ["C", "Copied"], T: ["T", "Type change"], U: ["U", "Unmerged"], "?": ["A", "Added"], "!": ["!", "Ignored"] };
export const kindOf = (code) => KIND[String(code ?? "")[0]] ?? ["M", "Modified"];
const base = (p) => String(p).split(/[\\/]/).filter(Boolean).pop() ?? String(p);
const dirOf = (p) => { const s = String(p).replaceAll("\\", "/"), at = s.lastIndexOf("/"); return at > 0 ? s.slice(0, at) : ""; };

/** The file list rows: path, original path of a rename, kind and words, added/removed (null = binary or not counted). */
export function fileRows(names, nums) {
  const byPath = new Map(nums.map((n) => [n.path, n]));
  return names.map((n) => {
    const stat = byPath.get(n.path) ?? (n.origPath ? byPath.get(n.origPath) : null) ?? null;
    const [letter, word] = kindOf(n.code);
    return {
      path: n.path, origPath: n.origPath && n.origPath !== n.path ? n.origPath : null, code: n.code, letter, word,
      name: base(n.path), folder: dirOf(n.path), added: stat ? stat.added : null, removed: stat ? stat.removed : null,
      binary: Boolean(stat && stat.added === null && stat.removed === null),
    };
  });
}

/** The totals of a file list: { added, removed }. */
export function fileTotals(files) {
  return (files ?? []).reduce((t, f) => ({ added: t.added + (f.added ?? 0), removed: t.removed + (f.removed ?? 0) }), { added: 0, removed: 0 });
}

/** `git status --porcelain=v2 --branch -z`: the branch, upstream, ahead/behind and the changed paths. */
export function parseStatusZ(text) {
  const t = String(text ?? "").split(SEP);
  const out = { oid: null, branch: null, upstream: null, ahead: 0, behind: 0, entries: [], staged: 0, unstaged: 0, untracked: 0, conflicted: 0 };
  for (let i = 0; i < t.length; i++) {
    const rec = t[i];
    if (!rec) continue;
    if (rec.startsWith("# ")) {
      const [key, ...rest] = rec.slice(2).split(" ");
      if (key === "branch.oid") out.oid = rest[0] && rest[0] !== "(initial)" ? rest[0] : null;
      else if (key === "branch.head") out.branch = rest[0] && rest[0] !== "(detached)" ? rest.join(" ") : null;
      else if (key === "branch.upstream") out.upstream = rest.join(" ");
      else if (key === "branch.ab") { const m = /\+(\d+) -(\d+)/.exec(rest.join(" ")); if (m) { out.ahead = Number(m[1]); out.behind = Number(m[2]); } }
      continue;
    }
    if (rec[0] === "1" || rec[0] === "2") {
      const parts = rec.split(" ");
      const [x, y] = parts[1] ?? "..";
      // type 1: 1 XY sub mH mI mW hH hI <path>; type 2 has an extra X<score> before the path.
      const path = parts.slice(rec[0] === "2" ? 9 : 8).join(" ");
      let origPath = null, next = i;
      if (rec[0] === "2") { origPath = t[i + 1] ?? null; next = i + 1; }
      out.entries.push({ path, origPath, x, y, untracked: false, conflicted: false });
      if (x !== ".") out.staged++;
      if (y !== ".") out.unstaged++;
      i = next; continue;
    }
    if (rec[0] === "u") {
      const parts = rec.split(" "), path = parts.slice(10).join(" ");
      out.entries.push({ path, origPath: null, x: "U", y: "U", untracked: false, conflicted: true });
      out.conflicted++;
      continue;
    }
    if (rec[0] === "?") { out.entries.push({ path: rec.slice(2), origPath: null, x: "?", y: "?", untracked: true, conflicted: false }); out.untracked++; continue; }
    if (rec[0] === "!") continue;
  }
  return out;
}

/** `git worktree list --porcelain`: each worktree's folder, head, branch (short, from refs/heads/) or detached. */
export function parseWorktrees(text) {
  const out = [];
  let cur = null;
  for (const line of String(text ?? "").split(/\r?\n/)) {
    if (!line.trim()) { if (cur) { out.push(cur); cur = null; } continue; }
    const at = line.indexOf(" ");
    const key = at < 0 ? line : line.slice(0, at);
    const value = at < 0 ? "" : line.slice(at + 1);
    if (key === "worktree") {
      if (cur) out.push(cur);
      cur = { path: value, head: null, branch: null, detached: false, bare: false };
    } else if (cur) {
      if (key === "HEAD") cur.head = value || null;
      else if (key === "branch") cur.branch = value.startsWith("refs/heads/") ? value.slice("refs/heads/".length) : value || null;
      else if (key === "detached") cur.detached = true;
      else if (key === "bare") cur.bare = true;
    }
  }
  if (cur) out.push(cur);
  return out;
}

const samePath = (a, b) => {
  const n = (p) => String(p ?? "").replaceAll("\\", "/").replace(/\/+$/, "");
  const x = n(a), y = n(b);
  if (!x || !y) return false;
  return /^[A-Za-z]:\//.test(x) ? x.toLowerCase() === y.toLowerCase() : x === y;
};

/** The Branches tab's rows from `for-each-ref`: local branches (the current one first, then newest commit
 *  first) with last commit, upstream and ahead/behind, and remote branches. A local branch checked out in
 *  another worktree says which folder (`worktree`); a remote branch says whether a local branch of that name
 *  already exists. */
export function parseBranchRefs(localText, remoteText, { current = null, remotes = [], worktrees = [], folder = "" } = {}) {
  const worktreeFor = (name) => {
    const w = worktrees.find((x) => x.branch === name);
    if (!w) return null;
    return samePath(w.path, folder) ? null : w.path;
  };
  const locals = [];
  for (const line of String(localText ?? "").split("\n")) {
    if (!line.trim()) continue;
    const [ref, head, at, subject, upstream, track] = line.split("\0");
    if (!ref || !ref.startsWith("refs/heads/")) continue;
    const name = ref.slice("refs/heads/".length);
    const ahead = /ahead (\d+)/.exec(track ?? "");
    const behind = /behind (\d+)/.exec(track ?? "");
    locals.push({
      kind: "local", name, current: name === current, head: head || null,
      at: at ? Number(at) * 1000 : null, subject: String(subject ?? "").replace(/\s+/g, " ").trim(),
      upstream: upstream || null, ahead: ahead ? Number(ahead[1]) : 0, behind: behind ? Number(behind[1]) : 0,
      gone: /gone/.test(track ?? ""), worktree: worktreeFor(name),
    });
  }
  locals.sort((a, b) => (Number(b.current) - Number(a.current)) || ((b.at ?? 0) - (a.at ?? 0)) || a.name.localeCompare(b.name));
  const byLength = [...remotes].filter(Boolean).sort((a, b) => b.length - a.length);
  const names = new Set(locals.map((l) => l.name));
  const remoteBranches = [];
  for (const line of String(remoteText ?? "").split("\n")) {
    if (!line.trim()) continue;
    const [ref, head, at, subject, symref] = line.split("\0");
    if (!ref || !ref.startsWith("refs/remotes/") || symref) continue;
    const rest = ref.slice("refs/remotes/".length);
    if (rest.endsWith("/HEAD")) continue;
    const remote = byLength.find((r) => rest.startsWith(r + "/")) ?? rest.split("/")[0];
    const branch = rest.slice(remote.length + 1);
    if (!branch) continue;
    remoteBranches.push({
      kind: "remote", name: `${remote}/${branch}`, remote, branch, local: branch, localExists: names.has(branch),
      head: head || null, at: at ? Number(at) * 1000 : null, subject: String(subject ?? "").replace(/\s+/g, " ").trim(),
    });
  }
  remoteBranches.sort((a, b) => ((b.at ?? 0) - (a.at ?? 0)) || a.name.localeCompare(b.name));
  return { locals, remotes: remoteBranches };
}

/** A repository's name from its remote's address: the last part of the path (owner/repo, host:owner/repo.git,
 *  \\server\share\repo). Null when there is no address. */
export function repoNameFromRemote(url) {
  let s = String(url ?? "").trim().replace(/[?#].*$/, "").replace(/\/+$/, "");
  if (!s) return null;
  s = s.replace(/\.git$/i, "");
  const m = /([^\\/:]+)$/.exec(s);
  return m ? m[1] : null;
}

/** The time of a reflog entry from `git reflog --date=unix -n 1 --format=%gd <ref>`: "ref@{1700000000}". */
export function reflogTime(text) {
  const m = /@\{(\d+)\}/.exec(String(text ?? ""));
  return m ? Number(m[1]) * 1000 : null;
}

/** A hunk header: "@@ -1,4 +1,5 @@ function name". */
export function parseHunkHeader(line) {
  const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/.exec(line);
  if (!m) return null;
  return { oldStart: Number(m[1]), oldCount: m[2] === undefined ? 1 : Number(m[2]), newStart: Number(m[3]), newCount: m[4] === undefined ? 1 : Number(m[4]), section: m[5] ?? "" };
}

/** A unified diff of one file, parsed: flags and hunks with old and new line numbers. Header lines come before
 *  the first hunk; inside a hunk every "+", "-", " " or "\\" line is content, even one that looks like a header. */
export function parseDiff(text) {
  const lines = String(text ?? "").split("\n");
  const out = { binary: false, modeOnly: false, newFile: false, deleted: false, renamed: false, copied: false, submodule: false, empty: false, cut: false, oldMode: null, newMode: null, hunks: [], added: 0, removed: 0, index: null };
  let hunk = null;
  for (const raw of lines) {
    const line = raw.replace(/\r$/, "");
    if (hunk) {
      if (line.startsWith("@@ ")) {
        const h = parseHunkHeader(line);
        if (h) { hunk = { ...h, lines: [] }; out.hunks.push(hunk); }
        continue;
      }
      if (line.startsWith("\\")) { hunk.lines.push({ kind: "mark", text: line }); continue; }
      const c = line[0] ?? "";
      if (c === "+") { out.added++; hunk.lines.push({ kind: "add", text: line.slice(1) }); continue; }
      if (c === "-") { out.removed++; hunk.lines.push({ kind: "del", text: line.slice(1) }); continue; }
      if (c === " ") { hunk.lines.push({ kind: "ctx", text: line.slice(1) }); continue; }
      if (line === "" && raw === "") continue; // the end of the text
      continue;
    }
    if (line.startsWith("new file mode")) out.newFile = true;
    else if (line.startsWith("deleted file mode")) out.deleted = true;
    else if (line.startsWith("old mode ")) out.oldMode = line.slice(9).trim();
    else if (line.startsWith("new mode ")) out.newMode = line.slice(9).trim();
    else if (line.startsWith("rename from ")) out.renamed = true;
    else if (line.startsWith("copy from ")) out.copied = true;
    else if (line.startsWith("index ")) out.index = line.slice(6).split(" ")[0];
    else if (line.startsWith("Binary files ") || line.startsWith("GIT binary patch")) out.binary = true;
    else if (line.startsWith("@@ ")) { const h = parseHunkHeader(line); if (h) { hunk = { ...h, lines: [] }; out.hunks.push(hunk); } }
  }
  for (const h of out.hunks) {
    let oldNo = h.oldStart, newNo = h.newStart, seenOld = 0, seenNew = 0;
    for (const l of h.lines) {
      if (l.kind === "ctx") { l.oldNo = oldNo++; l.newNo = newNo++; seenOld++; seenNew++; }
      else if (l.kind === "add") { l.newNo = newNo++; seenNew++; }
      else if (l.kind === "del") { l.oldNo = oldNo++; seenOld++; }
      if (l.kind !== "mark" && /^[+-]?Subproject commit /.test(l.text)) out.submodule = true;
    }
    // A hunk that ends before the counts in its header is a piece of a cut diff, never shown as the whole.
    if (seenOld !== h.oldCount || seenNew !== h.newCount) out.cut = true;
    markWords(h.lines);
  }
  if (String(text ?? "").length && !String(text).endsWith("\n")) out.cut = true;
  out.empty = !out.hunks.length && !out.binary && !out.cut;
  if (out.empty && out.oldMode && out.newMode && out.oldMode !== out.newMode) out.modeOnly = true;
  return out;
}

/** Word marks for one changed line pair: the common start and end stay plain and the changed middle is
 *  marked, grown to whole word edges so a number or a name changes as a whole. Returns [{text, changed}] for
 *  the old and the new line. */
export function wordSegments(oldText, newText) {
  const a = String(oldText), b = String(newText);
  if (!a.length && !b.length) return [[], []];
  const max = Math.min(a.length, b.length);
  let p = 0;
  while (p < max && a[p] === b[p]) p++;
  let s = 0;
  while (s < max - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  // Grow the mark to whole words: take back the equal start of a changed word (stopping at a camelCase hump,
  // so fooBar/fooBaz marks Bar/Baz) and take back an equal end of one (so 10/20 marks the whole number).
  const word = (c) => /[\p{L}\p{N}_]/u.test(c ?? "");
  while (p > 0 && p < a.length && p < b.length && word(a[p]) && word(b[p]) && word(a[p - 1]) && word(b[p - 1])) {
    if (/[a-z0-9]/.test(a[p - 1]) && /[A-Z]/.test(a[p])) break;
    p--;
  }
  while (s > 0 && s < a.length && s < b.length && word(a[a.length - s - 1]) && word(a[a.length - s]) && word(b[b.length - s - 1]) && word(b[b.length - s])) s--;
  // Never let the plain parts overlap the middle.
  while (p + s > max) { if (s > 0) s--; else if (p > 0) p--; else break; }
  const split = (t) => {
    const head = t.slice(0, p), mid = t.slice(p, t.length - s), tail = s ? t.slice(t.length - s) : "";
    return [[head, false], [mid, true], [tail, false]].filter(([text]) => text.length).map(([text, changed]) => ({ text, changed }));
  };
  return [split(a), split(b)];
}
function markWords(lines) {
  let i = 0;
  while (i < lines.length) {
    if (lines[i].kind !== "del") { i++; continue; }
    let d = i; while (d < lines.length && lines[d].kind === "del") d++;
    let a = d; while (a < lines.length && lines[a].kind === "add") a++;
    const pairs = Math.min(d - i, a - d);
    for (let k = 0; k < pairs; k++) {
      // Changed lines standing one for one: mark the words that differ, when the two lines have enough in common
      // that a pairing makes sense. Two unrelated lines stay plain.
      const oldL = lines[i + k], newL = lines[d + k];
      const [oldSeg, newSeg] = wordSegments(oldL.text, newL.text);
      const shared = oldSeg.filter((x) => !x.changed).reduce((n, x) => n + x.text.length, 0);
      const longer = Math.max(oldL.text.length, newL.text.length, 1);
      if (shared >= 2 && shared / longer >= 0.3) { oldL.words = oldSeg; newL.words = newSeg; }
    }
    i = a > i ? a : i + 1;
  }
}

/** A line of words saying what kind of change a file has, beside its lines (renamed, new, deleted, binary,
 *  a submodule, a mode change). Null for an ordinary change. */
export function diffHeadline(diff, file = {}) {
  if (!diff) return null;
  const parts = [];
  if (diff.renamed) parts.push(file.origPath ? `Renamed from ${file.origPath}` : "Renamed");
  else if (diff.copied) parts.push(file.origPath ? `Copied from ${file.origPath}` : "Copied");
  if (diff.newFile) parts.push("A new file");
  else if (diff.deleted) parts.push("A deleted file");
  if (diff.oldMode && diff.newMode && diff.oldMode !== diff.newMode) parts.push(`Mode ${diff.oldMode} to ${diff.newMode}`);
  if (diff.submodule) parts.push("A submodule");
  if (diff.binary) parts.push("A binary file");
  return parts.length ? parts.join(" · ") : null;
}

/** What a filtered file (such as Git LFS) shows in words: reading does not run the filter, so the panel shows
 *  what git stores (for LFS, the small pointer text), never a broken or rewritten file without explanation. */
export function filterNote(filter) {
  if (!filter) return null;
  const lfs = String(filter).toLowerCase() === "lfs";
  return `A ${lfs ? "Git LFS" : filter} filtered file: the panel shows what git stores${lfs ? " (its small pointer text)" : ""} and does not run the filter.`;
}

/** What a file's diff says in words when it has no lines to show (or is binary or a submodule). Null when the
 *  lines speak for themselves. */
export function diffNote(diff, file = {}) {
  if (!diff) return null;
  if (diff.binary) return "A binary file: its lines cannot be shown.";
  if (diff.submodule) return "A submodule: its lines show which commit it points to.";
  if (diff.hunks?.length) return null;
  if (diff.modeOnly) return `Only the file's mode changed: ${diff.oldMode} to ${diff.newMode}.`;
  if (diff.renamed) return file.origPath ? `Renamed from ${file.origPath}, with no change inside.` : "Renamed, with no change inside.";
  if (diff.copied) return "Copied, with no change inside.";
  if (diff.newFile) return "A new empty file.";
  if (diff.deleted) return "A deleted empty file.";
  return "No lines differ.";
}

/** The rows a diff shows: each hunk's header, then its lines; at most `limit` rows, and how many there are. */
export function diffRows(diff, limit = Infinity) {
  const rows = [];
  for (const h of diff?.hunks ?? []) {
    rows.push({ kind: "hunk", text: `@@ -${h.oldStart},${h.oldCount} +${h.newStart},${h.newCount} @@${h.section ? ` ${h.section}` : ""}` });
    for (const l of h.lines) rows.push(l);
  }
  return { rows: rows.slice(0, limit), total: rows.length, more: Math.max(0, rows.length - limit) };
}

/** The short id of a commit's parent for the detail card ("parents" line), or "". */
export const shortParent = (hash) => String(hash ?? "").slice(0, 7);

/** "2 ahead, 1 behind", "1 ahead", "1 behind", or "" when level. */
export function aheadBehind(ahead, behind) {
  const parts = [];
  if (ahead > 0) parts.push(`${ahead} ahead`);
  if (behind > 0) parts.push(`${behind} behind`);
  return parts.join(", ");
}

/** An age in words: "just now", "5 min ago", "3 h ago", "2 days ago". */
export function ageWords(ms, now = Date.now()) {
  if (ms == null || !Number.isFinite(ms)) return "";
  const min = Math.floor((now - ms) / 60e3);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.floor(h / 24)} days ago`;
}

/** "1 file", "3 files". */
export const countWord = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const UNTRACKED_CAP = 1000;
/** Untracked paths from `git ls-files --others --exclude-standard -z`: the first `limit` names, how many files
 *  there are (counted up to `cap`, then "capped" means at least one more), without splitting a huge output into
 *  an array. `capped` says the count is "1,000+" and more files follow. */
export function untrackedFilesFromZ(text, { limit = 40, cap = UNTRACKED_CAP } = {}) {
  const s = String(text ?? "");
  const names = [];
  let count = 0, capped = false, at = 0;
  while (at < s.length) {
    const end = s.indexOf("\0", at);
    if (end < 0) break;
    const name = s.slice(at, end);
    at = end + 1;
    if (!name) continue;
    if (count < cap) { count++; if (names.length < limit) names.push(name); }
    else { capped = true; break; }
  }
  return { names, count, capped };
}
/** A capped count in words: "3" or "1,000+". */
export const countText = (n, capped = false) => (capped ? "1,000+" : String(n ?? 0));
/** "1 file", "3 files", "1,000+ files". */
export const fileWords = (n, capped = false) => (capped ? "1,000+ files" : countWord(n ?? 0, "file"));
