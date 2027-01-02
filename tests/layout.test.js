import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const layout = () => JSON.parse(read("layouts/meoworc.json"));
const nodes = (n) => [n, ...(n.children ?? []).flatMap(nodes)];

test("node ids are unique", () => {
  const ids = nodes(layout()).map((n) => n.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.every(Boolean));
});

test("pages holds every page, starting on the board", () => {
  const pages = nodes(layout()).find((n) => n.id === "pages");
  assert.deepEqual([pages.type, pages.active, pages.children.map((c) => c.id)], ["stack", "board", ["board", "inbox", "pr", "issue", "kanban", "stats", "work"]]);
});

test("the Board has the sprint and the Inbox card below the agents, and the pull requests above the terminal", () => {
  const board = nodes(layout()).find((n) => n.id === "board"), [left, right] = board.children;
  assert.deepEqual(left.children.map((c) => c.content.props.part), ["agents", "sprint", "todo"]);
  assert.deepEqual([right.children[0].children.map((c) => c.id), right.children[1].id], [["card-pulls", "card-activity"], "card-terminal"]);
});

test("the preview stands beside every page, and starts closed", () => {
  const body = nodes(layout()).find((n) => n.id === "body");
  assert.deepEqual([body.type, body.children.map((c) => c.id), body.children[1].hidden], ["row", ["pages", "preview"], true]);
});

test("every part the layout asks for is one the mod has", () => {
  const parts = [...read("mods/meoworc/main.js").match(/const PARTS = \{([^}]*)\}/)[1].matchAll(/(\w+)\s*[:,]/g)].map((m) => m[1]);
  const contents = nodes(layout()).flatMap((n) => [n.content, n.content?.pane?.header?.content]);
  const used = contents.filter((c) => c?.mod === "meoworc").map((c) => c.props.part);
  assert.equal(used.length, 16);
  for (const part of used) assert.ok(parts.includes(part), part);
});

test("the side panel has no black frame: Files and Changes keep their dark card, Git draws its cards on the canvas", () => {
  const all = nodes(layout());
  const panel = all.find((n) => n.id === "panel"), files = all.find((n) => n.id === "files"), changes = all.find((n) => n.id === "changes"), git = all.find((n) => n.id === "git");
  assert.deepEqual([panel.background, panel.padding, panel.radius], [undefined, undefined, undefined], "the column itself paints nothing");
  for (const block of [files, changes]) {
    assert.deepEqual([block.background, block.radius, block.padding], ["#1E1E1E", 22, [8, 8]], `${block.id} keeps the dark panel it had`);
  }
  assert.deepEqual([git.background, git.radius, git.padding], [undefined, undefined, undefined], "the Git block sits on the canvas");
  assert.equal(git.content.props.part, "git");
  assert.deepEqual(panel.children[0].children.map((c) => c.id), ["files", "changes", "git"]);
});

test("Git has the branch-graph icon and Changes a file with plus and minus; the other controls have icons too", () => {
  const git = read("mods/meoworc/icons/git.svg"), changes = read("mods/meoworc/icons/changes.svg");
  assert.notEqual(git, changes);
  assert.equal((git.match(/<circle\b/g) ?? []).length, 3, "the branch graph's nodes");
  assert.ok(git.includes("<path d=\"M7 8v8M17 11c0 3-4 3-8 5\"/>"), "a line with two nodes and a side branch");
  assert.equal((changes.match(/<circle\b/g) ?? []).length, 0, "Changes is a file, not a graph");
  assert.ok(changes.includes('M9 11.5h4M11 9.5v4') && changes.includes('M9 17h4'), "a file with a plus and a minus");
  for (const name of ["chevron-left", "chevron-right", "wide", "narrow", "wrap", "copy"]) assert.ok(read(`mods/meoworc/icons/${name}.svg`).includes("<svg"), name);
  assert.equal(existsSync(new URL("../mods/meoworc/icons/scroll.svg", import.meta.url)), false, "no second arrows icon for wrap: it uses the wrap-text icon");
});

test("no terminal of this machine is named in the layout", () =>
  assert.ok(nodes(layout()).every((n) => !n.content?.terminal)));

test("the mod never docks itself into another layout", () =>
  assert.equal(JSON.parse(read("mods/meoworc/mod.json")).place, "none"));

test("the palette has the blueprint's colours", () => {
  const source = read("mods/meoworc/palette.js");
  for (const hex of ["#1E1E1E", "#E8E9EB", "#FFFFFF", "#D4EE5B", "#B9B3F8", "#8A8D93"]) assert.ok(source.includes(hex), hex);
});

test("the font ships with its licence, and the preview exists", () => {
  for (const f of ["Regular", "Medium", "SemiBold", "Bold"]) assert.ok(existsSync(new URL(`mods/meoworc/fonts/PlusJakartaSans-${f}.ttf`, root)), f);
  assert.match(read("mods/meoworc/fonts/OFL.txt"), /SIL OPEN FONT LICENSE/i);
  assert.ok(existsSync(new URL(layout().preview, root)));
});


test("the left Board cards share the height by weight, and the Inbox card takes the sprint's place when Jira is off", () => {
  const left = nodes(layout()).find((n) => n.id === "board-left");
  const byPart = Object.fromEntries(left.children.map((c) => [c.content.props.part, c]));
  assert.deepEqual([byPart.agents.size, byPart.sprint.size, byPart.todo.size], [{ weight: 1 }, { weight: 1 }, { weight: 1 }]);
  assert.equal(byPart.sprint.hidden, undefined);
  assert.equal(byPart.todo.hidden, true); // shown by services.js when Jira is known to be off
  assert.deepEqual([byPart.sprint.content.props, byPart.todo.content.props], [{ part: "sprint" }, { part: "todo" }]);
  assert.deepEqual([byPart.sprint.background, byPart.todo.background, byPart.sprint.radius, byPart.todo.radius], ["#FFFFFF", "#FFFFFF", 22, 22]);
});

test("the layout carries the dark_pages switch: light first, dark canvas and cards through the option's set", () => {
  const src = readFileSync(new URL("../layouts/meoworc.json", import.meta.url), "utf8"), lay = JSON.parse(src);
  const opt = lay.options?.dark_pages;
  assert.equal(opt?.kind, "switch");
  assert.equal(opt?.default, false, "light first");
  assert.equal(opt?.label, "Dark pages");
  const on = opt.set.on;
  assert.deepEqual(on.canvas, { background: "#141416" });
  for (const id of ["card-agents", "card-sprint", "card-todo", "card-pulls", "card-activity", "preview"]) assert.deepEqual(on[id], { background: "#262627" }, id);
  // Terminals, dark cards and root colours are not touched: terminals, sidebar and Herdr menus stay as they are.
  for (const id of ["card-terminal", "work-card", "panel", "root"]) assert.equal(on[id], undefined, id);
  assert.equal(lay.theme, "graphite");
  assert.equal(lay.colors.background, "#1E1E1E");
  // Light backgrounds stay in the file for the default (off).
  const node = (id) => { let found; const walkL = (n) => { if (!n || typeof n !== "object") return; if (n.id === id) found = n; for (const c of [...(n.children ?? []), ...Object.values(n)]) if (typeof c === "object") walkL(c); }; walkL(lay); return found; };
  assert.equal(node("canvas").background, "#E8E9EB");
  assert.equal(node("card-agents").background, "#FFFFFF");
});
