# Modern Bento Layout and Board Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Herdr layout with a worker sidebar, a live bento Board and a full-size Work page.

**Architecture:** `layouts/modern-bento.json` arranges native blocks. One mod, `modern-bento`, draws every non-terminal block and picks what to draw from `props().part`. Counting, history, ordering and geometry are pure functions in `model.js`, tested with Node; drawing files hold no logic worth testing.

**Tech Stack:** Herdr layout JSON, gpui-kit JavaScript mods, POSIX `sh`, `node --test` (no npm dependencies).

**Spec:** `docs/superpowers/specs/2026-12-30-layout-and-board-design.md`

## Global Constraints

- Colours: charcoal `#1E1E1E`, canvas `#E8E9EB`, card `#FFFFFF`, lime `#D4EE5B` with charcoal text, lavender `#B9B3F8`, muted `#8A8D93`, small labels on white `#63666B`.
- Card radius 22, gaps 12, controls `rounded_full()`, sidebar 240px, UI font Plus Jakarta Sans.
- `mod.json` has `"place": "none"`.
- No made-up numbers; no menu item without a page; no close button.
- Never change the person's other layouts, `keys.json` or `settings.json`. Never edit shipped mods.
- Never close, rename or type into terminals the work did not start.
- Nothing private in the repo: no real space names, home paths or window screenshots.
- Animate natively only. No timer-driven redraws. Never keep a `cx`.
- API truth is `~/.config/herdr-app/herdr.d.ts` and `gpui-kit.d.ts`.
- Work on branch `layout-and-board`. Commit locally; do not push.

## Changes from the spec

- History lives in `shared("modern-bento.history")`, not `localStorage`: Herdr separates `localStorage` by props, so the cards could not read what the sidebar wrote.
- It stores daily totals instead of single events. This is smaller and holds less.
- Uninstall cannot remove that key safely, because Herdr owns `shared.json` while running. The script says so.

## Review Focus

1. Stored history missing or malformed: the cards show zero and do not crash (Task 2).
2. A finished agent being looked at (`done` to `idle`): not counted as activity or a second finish (Task 2).
3. An agent with `since: null`: the bell still works and ranks it last (Task 2).
4. Install target already has someone else's `modern-bento`: refuse and change nothing (Task 7).
5. Very long tab names, or many workers: text truncates, the list scrolls, the lime card stays visible (Task 4).

---

### Task 1: Prove the risky parts in a separate window

**Files:**
- Create: `docs/superpowers/notes/feasibility.md`
- Throwaway layout and mod in the session scratchpad, never committed

**Interfaces:**
- Produces: a yes/no and chosen fallback for each question below, which later tasks follow.

- [ ] **Step 1:** Create branch `layout-and-board` and commit the spec and this plan.
- [ ] **Step 2:** Start `HERDR_APP_HOME=<scratch home> herdr-app` in the background. Confirm `herdr-app status` with the same variable answers for that window and the live window is unaffected. If a second window cannot run, stop and ask before using the live one.
- [ ] **Step 3:** In a throwaway layout, make a two-child `stack` (`board`, `work`) with an `{"agent":"focused"}` block inside a `radius: 22`, padded `#1E1E1E` column. Start an own test terminal with `hc run`, and take `herdr-app shot` pictures.
- [ ] **Step 4:** Record answers:

| Question | Fallback if no |
|---|---|
| Terminal corners clean inside radius 22? | `corners` with 13px radii |
| After `layout.select`, does `pane.focus {terminal}` put typing in the visible terminal? | A mod covers the card; clicking opens Work |
| Does the terminal redraw cleanly at both sizes? | Same |
| Can the sidebar call `run("layout.select", …)` when it sees a changed tab in `render`? | Call it from `cx.spawn` |
| Does `import` from a sibling file and `mods/<name>/fonts/` work? | None expected; stop and report |

- [ ] **Step 5:** Close the test window and test terminal by their own ids. Commit the notes, with no private names.

### Task 2: Model

**Files:**
- Create: `package.json` (`{"private": true, "type": "module", "scripts": {"test": "node --test"}}`), `mods/modern-bento/model.js`
- Test: `tests/model.test.js`

**Interfaces:**
- Produces (all pure; `now` is epoch ms; days and hours are local time):
  - `counts(agents) -> {total, working, needs, idle}`; `blocked` is needs, `done` is idle
  - `longestWaiting(agents) -> address | null`
  - `snapshot(agents) -> {[address]: status}`
  - `record(history, before, after, now) -> history`, same object if nothing changed
  - `today(history, now) -> {finished: number, buckets: number[12]}`
  - `dots(buckets) -> number[12]`, each 0..7
  - `workerRows(spaces, agents, machines) -> Row[]`; Row is `{kind:"machine", name}`, `{kind:"space", id, name}` or `{kind:"tab", id, space, name, status, active, icon, tint}`
  - `agentOrder(rows, agents) -> address[]`
  - `pageAfter({page, lastTab, tab}) -> "board" | "work"`
  - `bubbles(counts, width, height) -> {kind, x, y, r, value}[]`, centres in px
- History shape: `{"YYYY-MM-DD": {"finished": n, "buckets": [12 numbers]}}`

- [ ] **Step 1: Write the failing tests**

```js
const at = (h, d = 10) => new Date(2027, 0, d, h).getTime();
const a = (address, status, since = 1) => ({ address, status, since, tab: "t-" + address });

test("counts blocked as needs and done as idle", () =>
  assert.deepEqual(counts([a("1","working"), a("2","blocked"), a("3","done"), a("4","idle")]),
    { total: 4, working: 1, needs: 1, idle: 2 }));
test("longest waiting ranks unknown times last", () => {
  assert.equal(longestWaiting([a("1","blocked",null), a("2","blocked",9), a("3","blocked",5), a("4","working",1)]), "3");
  assert.equal(longestWaiting([a("1","blocked",null)]), "1");
  assert.equal(longestWaiting([]), null);
});
test("working to done is one finish and one activity", () => {
  const h = record({}, { x: "working" }, { x: "done" }, at(13));
  assert.equal(today(h, at(14)).finished, 1);
  assert.equal(today(h, at(14)).buckets[6], 1);
});
test("looking at a finished agent records nothing", () => {
  const h = {};
  assert.equal(record(h, { x: "done" }, { x: "idle" }, at(13)), h);
});
test("new and vanished agents record nothing", () => {
  const h = {};
  assert.equal(record(h, { x: "working" }, { y: "working" }, at(13)), h);
});
test("starts from zero after midnight", () => {
  const h = record({}, { x: "working" }, { x: "idle" }, at(23, 10));
  assert.equal(today(h, at(0, 11)).finished, 0);
});
test("keeps 14 days including today", () => {
  let h = {};
  for (let d = 1; d <= 20; d++) h = record(h, { x: "working" }, { x: "done" }, at(9, d));
  assert.equal(Object.keys(h).length, 14);
  assert.ok(h["2027-01-07"] && !h["2027-01-06"]);
});
test("malformed history reads as zero and can be recorded over", () => {
  for (const bad of [undefined, null, "x", [], { "2027-01-10": { finished: "a", buckets: [1] } }]) {
    assert.deepEqual(today(bad, at(9)), { finished: 0, buckets: Array(12).fill(0) });
    assert.equal(today(record(bad, { x: "working" }, { x: "done" }, at(9)), at(9)).finished, 1);
  }
});
test("dots are exact up to 7, then scaled, and never hide activity", () => {
  assert.deepEqual(dots([0,1,7,...Array(9).fill(0)]).slice(0, 3), [0, 1, 7]);
  assert.deepEqual(dots([1,70,...Array(10).fill(0)]).slice(0, 2), [1, 7]);
});
test("page follows a tab change but not the first sight of one", () => {
  assert.equal(pageAfter({ page: "board", lastTab: undefined, tab: "a" }), "board");
  assert.equal(pageAfter({ page: "board", lastTab: "a", tab: "b" }), "work");
  assert.equal(pageAfter({ page: "board", lastTab: "a", tab: "a" }), "board");
});
```

Also write, with small literal fixtures:
  - `every tab gets a row, shells and settled tabs included`
  - `machine rows appear only with two or more machines`
  - `agentOrder follows row order`, including two agents in one tab
  - `bubbles skips zero counts, stays inside the box, and the largest count has the largest radius`

- [ ] **Step 2:** Run `node --test`. Expected: FAIL, `model.js` not found.
- [ ] **Step 3:** Implement `model.js` with no imports. `bubbles` uses radius proportional to the square root of the count, a minimum radius of 28, and fixed centres for lavender (upper left), charcoal (upper right) and lime (lower middle), scaled to fit.
- [ ] **Step 4:** Run `node --test`. Expected: all pass.
- [ ] **Step 5:** Commit `feat: add agent counts, history and ordering`.

### Task 3: Layout shell, theme and fonts

**Files:**
- Create: `layouts/modern-bento.json`, `layouts/modern-bento.svg`, `mods/modern-bento/{mod.json,main.js,palette.js}`, `mods/modern-bento/fonts/` (static Plus Jakarta Sans Regular, Medium, SemiBold, Bold from the official `tokotype/PlusJakartaSans` repo, with `OFL.txt`)
- Test: `tests/layout.test.js`

**Interfaces:**
- Produces: `palette.js` exports `C` (`charcoal, canvas, card, lime, lavender, muted, label`) and `S` (`radius: 22, gap: 12, sidebar: 240`).
- `main.js` maps `props().part` to a class with `init(props, cx)` and `render(cx)`: `sidebar`, `topbar`, `agents`, `active`, `finished`, `activity`, `termhead`, `pane`. With no part, as in `herdr-app check`, it renders all of them in a column.
- Node ids used by later tasks:

```
root (row, titlebar none, charcoal, theme graphite + colour overrides)
├ sidebar        block  part=sidebar   240px
└ canvas (column, #E8E9EB, radius 28, padding 16, gap 12)
  ├ topbar       block  part=topbar    56px, window_drag
  └ pages (stack, active board)
    ├ board (row, gap 12)
    │ ├ card-agents    part=agents     weight 4
    │ └ board-right (column, weight 7)
    │   ├ board-top (row, weight 4)
    │   │ ├ board-small (column): card-active part=active, card-finished part=finished
    │   │ └ card-activity  part=activity
    │   └ card-terminal (column, charcoal, weight 6): term-head part=termhead 44px, term {"agent":"focused"}
    └ work (row, gap 12)
      ├ main    {"tab":"active"}, header part=pane 34px, lone true, program_background true
      └ panel (column, hidden, 368px) > panel-body (stack): files, changes  (shipped mods, bare)
```

- [ ] **Step 1:** Write failing tests that parse the layout and assert: ids are unique; `pages` has children `board` and `work`; every `part` is one that `main.js` lists; no `terminal` content with a fixed address; `mod.json.place === "none"`; the six palette hex values appear in `palette.js`.
- [ ] **Step 2:** Run `node --test`. Expected: the layout tests fail.
- [ ] **Step 3:** Write the files. Override the theme colours `background`, `chrome`, `canvas`, `surface` to charcoal shades, `accent` to lime and `accent_foreground` to charcoal. Parts draw only their name for now. Draw the preview SVG by hand from the spec's window sketch, with no text from a real window.
- [ ] **Step 4:** Run `node --test`, then copy into the scratch home, run `herdr-app check` on the mod, and `layout.switch` there. Expected: tests pass, check passes, `status` has no errors, and a shot shows the regions in place in Plus Jakarta Sans.
- [ ] **Step 5:** Commit `feat: add modern-bento layout shell`.

### Task 4: Sidebar and page switching

**Files:**
- Create: `mods/modern-bento/sidebar.js`, `mods/modern-bento/ui.js`, `mods/modern-bento/icons/*.svg` (own outline icons)
- Modify: `mods/modern-bento/main.js`

**Interfaces:**
- Consumes: all of Task 2 except `today`, `dots`, `bubbles`; the node ids from Task 3.
- Produces: `ui.js` exports `pill(id, label, {bg, fg, icon, badge, onClick})`, `badge(n)`, `iconCircle(name, {dark})`, `cardHeader(title, icon, {dark})`, `page()` (reads the active child of `pages` from `layout()`), `showPage(name)`.

- [ ] **Step 1:** Build the sidebar: 40px clear above the logo on macOS outside full screen, logo, Board pill, scrolling worker list, lime card, gear.
  - Row click: `tab.select {id}` then `showPage("work")`. Right-click: the shipped `menu` popup with `{tab: "tab", target: {id, space}}`; on a space row, `{tab: "space", target: {id}}`.
  - Status dots: working lavender, blocked lime with "!", unseen done lime, idle muted.
  - New worker: popup `new-menu`, 250x512. Gear: `app.settings`.
- [ ] **Step 2:** On every render call `setAgentOrder(agentOrder(...))` only if it changed; apply `pageAfter`; and `record(...)` into `shared("modern-bento.history")` only if the result is a new object. Skip writes when `checking()`. The first snapshot after start is only a baseline.
- [ ] **Step 3:** `showPage` moves the keyboard: Board focuses the terminal card's agent, Work focuses the shown tab's pane, as settled in Task 1.
- [ ] **Step 4:** Verify in the scratch window with own test spaces: check passes; clicking, next-agent keys and `tab.select` from the command line all open Work; typing goes only to the visible terminal; a 60-character tab name truncates; 30 tabs scroll with the lime card still visible; the menu's Close works on an own test tab.
- [ ] **Step 5:** Run `node --test`; commit `feat: add worker sidebar and page switching`.

### Task 5: Top bar and pane header

**Files:**
- Create: `mods/modern-bento/topbar.js`, `mods/modern-bento/pane.js`
- Modify: `mods/modern-bento/main.js`

**Interfaces:**
- Consumes: `ui.js`, `longestWaiting`, `counts`.

- [ ] **Step 1:** Top bar. Left: "Board", or the tab's name with its branch beneath. Right: Files and Changes on Work only (toggle `panel`, select in `panel-body`), search pill (`app.palette`, showing its real key from `keys()`), bell (`agent.focus` on `longestWaiting`, then Work; badge hidden and bell inactive at zero). Controls stop mouse-down so they do not drag the window.
- [ ] **Step 2:** Below 1000px of canvas width, divided by zoom, hide `card-activity`; show it again above. Run the command only when crossing the line.
- [ ] **Step 3:** Pane header: program icon and name, folder, branch, status. No close button. Text colour contrasts with `program_background` when it is set.
- [ ] **Step 4:** Verify in the scratch window: check passes; each control works; Activity toggles once on crossing 1000px; the header is readable over a full-screen program; macOS full screen leaves no empty gap.
- [ ] **Step 5:** Commit `feat: add top bar and pane header`.

### Task 6: Board cards

**Files:**
- Create: `mods/modern-bento/cards.js`, `mods/modern-bento/charts.js`
- Modify: `mods/modern-bento/main.js`

**Interfaces:**
- Consumes: `counts`, `bubbles`, `today`, `dots`, `ui.js`.
- Produces: `charts.js` exports `bubbleChart(items)`, `pillBar(fraction, color)`, `dotMatrix(heights)`.

- [ ] **Step 1:** Agents card: total, bubbles, then Working (lavender), Needs you (lime) and Idle (charcoal) bars as shares of the total. The label and number are always shown, so colour is never the only cue. With no agents: "No agents running" and New worker.
- [ ] **Step 2:** Active ("3 of 6"), Finished today (number, "today") and Activity (12 columns, labels every 6 hours, tooltip with the exact count). While today has no records: "Counts while this layout is open".
- [ ] **Step 3:** Terminal card header: the agent's program and space, status, and an open-in-Work button. With no agent, show "No agent running" and New worker, and hide `term`.
- [ ] **Step 4:** Refresh the two recorded cards at midnight with a one-minute timer that calls `cx.notify()` only when the day changed.
- [ ] **Step 5:** Verify with shots of no agents, one, many, and one blocked, at full size and 1200px wide. Compare each with the spec's sketch and the colour table.
- [ ] **Step 6:** Run `node --test` and `herdr-app check`; commit `feat: add Board cards`.

### Task 7: Install script and README

**Files:**
- Create: `install.sh`, `README.md`
- Test: `tests/install.test.js`

**Interfaces:**
- `sh install.sh [--uninstall]`; target is `${HERDR_APP_HOME:-$HOME/.config/herdr-app}`. Ownership marker: `mods/modern-bento/.installed-by-modern-bento`.

- [ ] **Step 1:** Write failing tests that run the script against a temporary home whose path contains a space:
  - `installs the mod and layout and nothing else`
  - `running it twice succeeds and removes files dropped from the source`
  - `refuses with exit 1 and changes nothing when an unmarked mod folder exists`, and the same for an unmarked layout file
  - `uninstall removes the mod, layout, preview and layouts/.state/modern-bento.json, and leaves other files`
  - `uninstall refuses when the marker is missing`
  - `fails clearly when the Herdr folder does not exist`
- [ ] **Step 2:** Run `node --test`. Expected: the install tests fail.
- [ ] **Step 3:** Write the script: check everything before changing anything, copy the mod first and the layout last. It never switches layouts. It prints how to switch (`herdr-app do layout.switch '{"name":"modern-bento"}'`), how to go back (`ctrl-shift-l`, or `ctrl-alt-shift-escape` in trouble), and on uninstall that daily totals stay in Herdr's shared state.
- [ ] **Step 4:** Run `node --test`. Expected: all pass.
- [ ] **Step 5:** Write the README: what it shows, install, uninstall, what the recorded cards do and do not count, later steps, font licence. Commit `feat: add installer and README`.

### Task 8: Final check and handover

- [ ] **Step 1:** Install into a fresh scratch home with the script and walk through every "Done when" line in the spec. Record the result of each.
- [ ] **Step 2:** Search all tracked files for home paths, the person's name, email and space names. Expected: none.
- [ ] **Step 3:** Fix what failed, rerun `node --test` and `herdr-app check`, and commit.
- [ ] **Step 4:** Ask the person before installing into the live Herdr folder or switching to the layout. Ask separately before pushing to the public repo.
