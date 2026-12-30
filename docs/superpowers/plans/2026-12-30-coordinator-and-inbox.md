# Coordinator, Inbox and Memory Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A coordinator agent that proposes plans, an Inbox page that answers them in one click, and notes kept in the person's Obsidian vault.

**Architecture:** Cards are Markdown files in `<vault>/AI Harness/Inbox`. `cards-model.js` parses and writes them as pure functions, tested with Node. `harness.js` is the only file that touches disk, starts terminals or sends messages. `inbox.js` draws. The coordinator is Claude Code, started in a tab with instructions shipped in the mod.

**Tech Stack:** As step 1: gpui-kit JavaScript mods, POSIX `sh`, `node --test`, no npm dependencies. Plus the `hc` and `claude` commands.

**Spec:** `docs/superpowers/specs/2026-12-30-coordinator-and-inbox-design.md`

## Global Constraints

- All of step 1's Global Constraints still hold.
- Only the Inbox page starts workers, and only from Start. At most 6 running workers from plans.
- Never answer an agent's own permission prompt from the Inbox. Never use `hc send --force`.
- Write only inside `AI Harness`; never write `Preferences.md` after creating it. Never delete a card: move it with `mv -n`.
- Settings live in `<herdr home>/data/modern-bento/harness.json` as `{ "folder": string, "coordinator": string | null }`, never in the repo.
- Pass text to programs as separate arguments, never inside a shell string.
- Tests use a vault made in a temporary folder, never the person's.

## Decisions the spec left open

- **Reports:** `tab.new` cannot name a terminal for `hc send`, and addresses change on restart. Workers run `report.sh`, which reads the current address from `harness.json` and falls back to a file in `Inbox/Reports`.
- **Answers:** saved in the card first, then sent. If sending fails, the card stays answered and the coordinator reads it later.
- **Blocked commands** for the coordinator: `herdr-app`, `claude`, `codex`, and `hc` with `run`, `exec`, `kill`, `rm`, `keys`, `attach`. This stops mistakes, not a hostile agent.

## Review Focus

1. A half-written or malformed card: listed with Open file, the rest still show (Task 1).
2. Start clicked twice, or in two windows: workers start once (Task 3).
3. The card changed on disk between drawing and clicking: the click is refused and the card redrawn (Task 3).
4. Titles, tasks and folders with quotes, newlines, `$()` or a leading `-`: arrive as plain text (Tasks 1, 3).
5. The vault folder is moved or missing: the page says so and offers setup; nothing is recreated silently (Task 2).

---

### Task 1: Cards as data

**Files:** Create `mods/modern-bento/cards-model.js`, `tests/cards-model.test.js`

**Interfaces — produces:**
- `parseCard(name, text) → Card | { name, broken: true, reason }`
- `Card = { name, kind: "plan"|"question"|"done", title, from, created: number|null, replies: string[], workers: Worker[], body, answer: string|null, started: boolean }`
- `Worker = { name, folder, agent, task }`; `agent` defaults to `"claude"`
- `withAnswer(text, answer, now) → string`, `withStarted(text, now) → string` (throws when already set)
- `inboxItems(cards, waiting) → Item[]`: unanswered cards and waiting agents, oldest first, broken ones last
- `canStart(card, running, limit = 6) → { ok: true } | { ok: false, reason }`

Header: YAML-like lines between `---`, values as JSON strings or arrays, so nothing needs a YAML parser.

- [ ] **Step 1:** Write failing tests: a full plan round-trips; a question with three replies; missing header, unknown `kind`, bad JSON and an empty file give `broken` with a reason; a title with quotes, a newline and `$(x)` survives; `withAnswer` keeps the body byte for byte; a second `withStarted` throws; order; `canStart` refuses 0 workers, two workers with one name, a relative folder, and `running + workers > 6`.
- [ ] **Step 2:** Run `node --test tests/cards-model.test.js`. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run `node --test`. Expected: all pass.
- [ ] **Step 5:** Commit `feat: read and write Inbox cards`.

### Task 2: Folder and setup

**Files:** Create `mods/modern-bento/harness.sh`, `mods/modern-bento/harness.js`, `mods/modern-bento/setup.js`, `tests/harness.test.js`

**Interfaces — produces:**
- `harness.sh init <vault> <folder name>`: creates the tree from the spec and a `.modern-bento` marker; exit 2 when the folder exists without the marker; running it again on our own folder changes nothing.
- `harness.sh archive <folder> <card>`: `mv -n` into `Inbox/Archive`, with a numbered name when taken; refuses names containing `/`.
- `harness.js`: `config()`, `saveConfig(value)`, `obsidianVaults() → string[]`, `state() → "unset"|"missing"|"ready"`
- `Setup`: a dialog listing the vaults, a folder name, and Create.

- [ ] **Step 1:** Write failing tests that run `harness.sh` on a temporary vault whose path has a space: the tree; exit 2 and nothing changed for a foreign folder; an edited `Preferences.md` survives a second run; archive twice with one name keeps both; `../x` refused.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement the script, then the module and dialog. Obsidian's vault list is `obsidian.json` in its settings folder; when unreadable, ask for a folder with `pickFolder()`.
- [ ] **Step 4:** Run `node --test` and `herdr-app check`. Expected: both pass.
- [ ] **Step 5:** In the test window, set up a temporary vault; then rename it and see "missing". Commit `feat: set up the harness folder`.

### Task 3: Start and answer

**Files:** Modify `harness.js`; create `mods/modern-bento/actions.js`, `tests/actions.test.js`

**Interfaces — produces:** `makeActions(io) → { start(card), answer(card, text), dismiss(card) }`, with `io = { read, write, isFolder, newTab, send, archive, running, now }`. Tests pass a fake `io`; `harness.js` exports the real one.

- `start`: read again and compare with the drawn text; `canStart`; every folder exists; write `withStarted` with the text read as `expected`; then `newTab({ name, folder, argv: [agent], task, focus: false })` for each. The write comes first, so a second click fails before opening anything.
- A worker's first message: its task, then where its project note and `Preferences.md` are, then how to report.
- `answer`: write `withAnswer`, send `Inbox answer to "<title>": <text>`, archive. A failed send still archives.

- [ ] **Step 1:** Write failing tests: order of calls; two `start` calls at once open each worker once; changed card, missing folder and limit open nothing; one tab failing reports which and keeps the others; answer kept when `send` rejects; dismiss sends "dismissed" and opens nothing.
- [ ] **Step 2:** Run. Expected: FAIL. **Step 3:** Implement. **Step 4:** `node --test` passes.
- [ ] **Step 5:** Commit `feat: start workers and answer from cards`.

### Task 4: The Inbox page

**Files:** Create `mods/modern-bento/inbox.js`, `icons/inbox.svg`; modify `main.js`, `sidebar.js`, `topbar.js`, `ui.js`, `watch.js`, `layouts/modern-bento.json`, `tests/layout.test.js`

- [ ] **Step 1:** Failing layout test: `pages` holds `board`, `inbox`, `work`. Then add the block.
- [ ] **Step 2:** `page()` may be `"inbox"`. A hidden terminal must not get the keyboard there either: extend the test of when the page holds it, then `watch.js`. Tab changes on the Inbox follow the same `pageStep` rules as the Board.
- [ ] **Step 3:** Draw cards, filters, Reply and Change boxes, broken cards, the empty and "missing" states as in the spec. Reload with `watchFolder`. The sidebar badge counts `inboxItems`.
- [ ] **Step 4:** Buttons are disabled while their action runs; errors show in the card.
- [ ] **Step 5:** In the test window: each kind, a broken card, 20 cards, a 300-character title, 1200px wide; replay the keyboard sequences from step 1 on the Inbox. Commit `feat: add the Inbox page`.

### Task 5: The coordinator

**Files:** Create `mods/modern-bento/coordinator.md`, `mods/modern-bento/report.sh`, `mods/modern-bento/coordinator.js`, `tests/report.test.js`; modify `sidebar.js`

**Interfaces — produces:** `coordinatorArgs({ again }) → string[]`: `claude`, `--continue` when `again`, `--append-system-prompt-file`, `--disallowedTools` with the list above and `Edit(/Preferences.md)`.

- [ ] **Step 1:** Failing tests: the arguments; `report.sh` with a fake `hc` on `PATH` sends to the saved address, and writes a file in `Inbox/Reports` when `hc` fails or no address is saved.
- [ ] **Step 2:** Implement. `coordinator.md` states its role, card format with one example per kind, the note rules, no secrets in notes, no timers, and to read answered cards and `Reports` first.
- [ ] **Step 3:** Pinned sidebar row: opens it when its saved address is live, else starts it; not repeated in the worker list.
- [ ] **Step 4:** Start Claude Code with these flags in a scratch folder and ask it to run `herdr-app status` and `hc run true`. Expected: both denied.
- [ ] **Step 5:** `node --test` and check pass. Commit `feat: add the coordinator`.

### Task 6: End to end, documents, install

- [ ] **Step 1:** Installer test: the new files arrive, uninstall forgets `harness.json` and leaves the vault folder untouched.
- [ ] **Step 2:** README: what the coordinator may do, what it costs, where notes go, the limits of blocking commands.
- [ ] **Step 3:** With real Claude Code in the test window, a scratch repo and a temporary vault: goal, plan, Start, a question, an answer, done. Then restart Herdr with a card open.
- [ ] **Step 4:** Walk every "Done when" line of the spec. Scan tracked files for private data.
- [ ] **Step 5:** Commit `docs: explain the coordinator and Inbox`. Final whole-branch review by one fresh reviewer, then one fix pass.

Ask before updating the live Herdr, before creating the folder in the person's own vault, and before pushing.
