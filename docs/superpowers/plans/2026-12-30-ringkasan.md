# Ringkasan Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A page that shows what each coding agent uses and costs, its limits, tasks and Inbox per day, and three leaderboards.

**Architecture:** `usage.py` reads the agents' own files and prints counted rows; it alone touches those files. `stats-model.js` turns rows and prices into
what the page shows, with no imports from Herdr. `stats.js` draws it. The Board and the Kanban panel use the same rows.

**Tech Stack:** Python 3.9 standard library, JavaScript for gpui-kit, `node --test`. No dependencies.

**Spec:** `docs/superpowers/specs/2026-12-30-ringkasan-design.md`

## Global Constraints

- The agents' files are only read. OpenCode's database is opened with `mode=ro`, and with `mode=ro&immutable=1` only when that fails and there is no `-wal` file; never for writing; only `session_v2`, `session_message`, `session_part` and, for older versions, `session` and `message` are queried.
- From `~/.claude.json` only `cachedUsageUtilization` is used, and of it only percentages and times. From sessions: times, models, token counts, folders, session titles, skill names. Never message text.
- Saved rows hold ids, folder paths, models, days and counts. No titles, no text.
- Nothing is fetched. No login is read. No new permission is asked for.
- Titles and names from records are untrusted: drawn as plain text, one line, at most 200 characters.
- An estimate is always marked "est.". Missing data is said in words, never shown as $0.
- Days begin at local midnight. All dollars are US dollars.
- Tests use made-up records in temporary folders. Checks on the person's real records print sums and counts only.
- As before: no home paths, private names or real screenshots in the repo; the live Herdr, its settings and GitHub change only after a separate yes.

## Review Focus

1. A session that is being written while it is read, ends in half a line, or is locked: the other numbers still show, and nothing is counted twice at the next load.
2. A clock change, midnight, or a session that runs over several days: each reply counts on its own local day.
3. An agent that deleted or moved old sessions, and two windows that save at once: history neither shrinks nor doubles.
4. A model without a price, a recorded $0, or a price file with a mistake in it: the total says what is missing and is never silently low.
5. Very many sessions, or one of hundreds of megabytes: Herdr stays quick and the load ends in time.

## Facts found before planning

| Fact | Consequence |
|---|---|
| Claude Code writes one reply on several lines, all with the same `message.id` and usage. | Count each id once. |
| Its helpers write to `<session>/subagents/*.jsonl`. | They belong to `<session>`. |
| Its own `cost-state` record matched our formula in 10 of 12 sessions. The other two held small background calls that are not in the records, 7 to 11% more. | The card's tooltip says that estimates can be a little low. `cost-state` is used to check, not to show: it has no days. |
| Newer Codex files (282 of 715) hold a `token_usage_record` for each request, with `response_id`, `thread_id`, `model` and usage. In forks every record had the fork's own id. | Count each `response_id` once, and only with the file's own `thread_id`. |
| In older files the running total starts again (10 times in 715 files), and a `token_count` can repeat. Where both kinds exist, adding up `last_token_usage` equals the records. | Without records: add up `last_token_usage`, skip an event whose total equals the one before. In a fork, skip the first events as long as they equal the parent's. |
| Codex counts reasoning inside output. OpenCode counts it apart: its total is input + output + reasoning + cache, in 1788 of 1788 replies. | `output` is output + reasoning for OpenCode, and output alone for Codex and Claude. |
| OpenCode's `compaction` rows have tokens and cost too. The sessions' own costs are 1.3% above their messages in total, never below. | Count compactions. What is left over goes to the day the session began, as cost without tokens or replies. |
| No OpenCode session here is a fork, so whether a fork copies messages is not known. | In a session with `fork_session_id`, skip messages older than the session, and leave out the left-over cost. |
| A database in WAL mode whose `-wal` file is gone cannot be opened with `mode=ro` in a folder without write access. Reproduced. | The `immutable` way above. |
| Claude's records name a `speed`; fast costs twice as much. All 1587 lines here are standard. | `fast` is part of a row, and has its own prices. |
| OpenAI charges more for a request above 272,000 input tokens, Claude Haiku 5.5 above 100,000. | Rows keep short and long requests apart. |
| `codex-auto-review` has no public price. | "No price for 1 model". |
| Herdr does not know an agent's session id. A terminal's title holds the session's title, after `OC \| ` or a sign. All 3 live terminals had exactly one match. | Match by agent, folder and title; only a single match counts. |

---

### Task 1: The reader

**Files:** Create `mods/modern-bento/usage.py`, `tests/usage.test.js`, `tests/stand-ins/records.mjs` (writes made-up records of the three agents). Modify `outside.py` only if `run` needs it.

**Interfaces — Produces:**
- `python3 usage.py load <saved folder> [<harness folder>]` prints
  `{ok, rows, sessions, skills, limits, tasks, skipped, agents}` through `outside.run`:
  - `rows: [{day:"YYYY-MM-DD", agent:"claude-code"|"codex"|"opencode", session, model, long:bool, fast:bool, cwd, repo, replies, input, write5, write1h, cached, output, cost:number|null}]`; `input` excludes cached and written tokens; `cost` only for OpenCode.
  - `sessions: {"<agent>:<session>": {title, parent|null}}`; `skills: [{day, agent, name, count}]`
  - `limits: [{agent, minutes, percent, resets, at}]` (times in ms)
  - `tasks: {plans:{day:n}, done:{day:n}, cards:{day:n}}`; `skipped: number`; `agents: {name: "ok"|"none"|"unreadable"}`
- Records are found under `HOME`; tests set `HOME`, and `CODEX_HOME`, `CLAUDE_CONFIG_DIR` and `XDG_DATA_HOME` are respected as those agents do.
- Saved: `<saved folder>/totals.json`, `{version:1, sources:{"<agent>:<session>": {size, mtime, parent, limits, rows, skills}}}`, folder mode 700. The key is the session's id, not its path, so a moved file is not counted twice. A source that changed is read again whole and replaces its rows; one that is gone keeps them; rows older than 90 days go. Written to a temporary file and renamed, under `fcntl.flock`, which ends with the program.
- Titles are not saved but read at each load: from OpenCode's session table, Codex's `session_index.jsonl` (`id`, `thread_name`), and the last 64 KB of a Claude file (`ai-title`; whole file if it is not there and the file changed). Without one the folder's name is shown. Only sessions with rows in the last 30 days need a title.

- [ ] **Step 1: Failing tests**, one for each line, with exact sums:
  - `a reply written on three lines counts once`; `a helper's tokens belong to its session` (parent set)
  - `each reply counts on its local day` (`TZ=Asia/Jakarta`, 23:59 and 00:01; and a day with a clock change in `TZ=Europe/Berlin`)
  - `Codex: records count once by response_id; a file without records: repeated totals, totals that start again, a fork`
  - `OpenCode: thinking is output, a compaction counts, the left-over cost is on the first day, a fork does not count its parent's messages`
  - `OpenCode's database opens when OpenCode is closed and its folder is read-only, and is unchanged afterwards`
  - `a fast reply is kept apart`
  - `Codex: input leaves out cached tokens`; `a request of 272001 tokens is long, 272000 is not`
  - `OpenCode: new and old tables, no message twice`; `OpenCode: recorded cost is kept, 0 stays 0`
  - `repo: a subfolder, a worktree (its .git is a file), a folder without git, a folder that is gone`
  - `skills: Claude's Skill tool, OpenCode's skill tool (input.id), Codex's <skill><name>`
  - `limits: Claude's saved copy, Codex's newest; no account id in the output`
  - `half a line at the end is ignored, and counted once it is whole`; `a file of nonsense is skipped and counted`; `no agents at all gives empty lists`
  - `a deleted session keeps its rows; a second load with nothing changed prints exactly the same; two loads at once leave a readable file; a moved file counts once; a killed load does not block the next`
  - `an unreadable totals.json is put aside as totals.bad.json, not overwritten`
  - `nothing but the listed fields is saved` (records hold the marker text `SECRET-TEXT` in messages, titles and logins; it is in no saved file, and only titles are in the output)
- [ ] **Step 2:** `node --test tests/usage.test.js`. Expected: all fail, no program.
- [ ] **Step 3:** Write `usage.py`. Look for `"usage"`, `"token_count"`, `"session_meta"`, `"turn_context"`, `"ai-title"`, `<skill>` and the like in the raw line before parsing it. Files last changed over 90 days ago are not opened. At 60% of the time limit it stops opening files, saves what it has and adds `"partial": true`.
- [ ] **Step 4:** Run again. Expected: pass.
- [ ] **Step 5: Real records, read only, sums only:** first and second load times; for three days and each agent compare tokens with a separate count (for OpenCode `session_v2.cost`, for Codex `thread_token_usage` of the last record, for Claude `cost-state`). Expected: equal, Claude's cost within 12% below; second load under 1 s. The first load may take longer; note it.
- [ ] **Step 6:** Commit `feat: count what the agents recorded`.

### Task 2: Prices and the numbers of the page

**Files:** Create `mods/modern-bento/prices.json`, `mods/modern-bento/stats-model.js`, `tests/stats-model.test.js`.

**Interfaces — Consumes:** Task 1's output. **Produces:**
- `prices.json`: `{checked:"2026-12-30", sources:[2 addresses], models:{"<id>": {input, write5, write1h, cached, output, longOver?, long?:{…}, fast?:{…}}}}`, dollars for a million tokens. Every Claude and GPT model in the two official tables, read again on the day of building. A model id with a date at its end (`-20260115`) uses the entry without it.
- `readPrices(shipped, ownText) -> {models, problem|null}`: the person's `~/.config/herdr-app/modern-bento-prices.json` wins for each model; a mistake in it is a sentence naming the file, and the shipped prices stay.
- `cost(row, prices) -> {dollars|null, estimated}`
- `summary(data, prices, {range:"today"|"7"|"30", now, harness, live}) -> {agents, days, total, repos, workers, skills, tasks, limits, notes}`
  - `agents: [{agent, fresh, cached, dollars, estimated, unpriced:[model], zero}]`; `fresh = input + write5 + write1h + output`
  - `days: [{day, byAgent:{agent: dollars}, dollars}]`, every day of the range, 7 for today
  - `workers`, `skills`: 5; `repos`: 5, always 7 days, by replies. `live: [{agent, cwd, title, name}]`
- `sessionOf(live, sessions, rows) -> key|null`; `money(n)`: `$0.004`→`<$0.01`, `$14.2`→`$14.20`, `$1234`→`$1,234`; `tokens(n)`: `950`, `12K`, `2.1M`, `1.2B`
- Repos use the row's `repo`, which Task 1 sets: the nearest folder upwards that holds `.git`; for a worktree the repository it belongs to; else the folder itself.

- [ ] **Step 1: Failing tests:** `cost of a short and a long request` (gpt-6.2-sol, 1M input/output: $12, long $19); `five-minute and one-hour writes differ` (Opus 5.6: $5, $8); `a fast reply costs its own price, or is named as unpriced`; `a dated model id`; `a model without a price is named, its tokens count, its dollars do not`; `a recorded 0 with tokens is "zero", not free`; `a total with one estimate is an estimate`; `own prices win, a broken file does not break the page`; `helpers add to their session, the coordinator's folder is one row`; `a worker's name only with a single match, also for a shortened title`; `today shows 7 days, empty days are there`; `ties are in a fixed order`; `a limit after its reset is empty and says so`; `names such as "constructor" are ordinary`; `10 000 rows take under 50 ms of processor time`; the examples of `money` and `tokens`.
- [ ] **Step 2:** Run. Expected: fail. **Step 3:** Implement. **Step 4:** Run. Expected: pass.
- [ ] **Step 5:** Commit `feat: prices and totals`.

### Task 3: The page with cost, agents and limits

**Files:** Create `stats.js`; modify `charts.js`, `main.js`, `model.js` (`ownPage`), `sidebar.js`, `topbar.js`, `ui.js` (icon), `icons/`, `layouts/modern-bento.json`, `install.sh` if it lists files. Tests: `layout.test.js`, `model.test.js`, `install.test.js`, `stats-model.test.js`.

**Interfaces — Produces:** page id `stats`, titled "Ringkasan"; `usageFeed(cx, wanted) -> Feed` with `lists = {data, prices}`; `stripedBars({days, series, height, solid})` in `charts.js`; in `stats-model.js` `barHeights(days, height) -> [[{agent, h}]]`: parts add up to the bar, every amount above 0 is at least 2 px, all days 0 gives no bars.

- [ ] **Step 1:** Failing tests: `stats` is the page after `kanban` in the layout and an own page; `barHeights`; every sentence for a problem (no Python, too slow, no agents, sessions skipped, partial, saved totals unreadable).
- [ ] **Step 2:** Run, fail. **Step 3:** Build: range switch, dark card with bars (`pattern_slash` for the striped ones; colors: OpenCode lime, Codex lavender, Claude Code white), one card for each agent, limits with `pillBar`, notes. Each bar has a tooltip and an accessibility label with the day and amounts. The page scrolls; cards stack below 900 px.
- [ ] **Step 4:** Tests pass; `herdr-app check` passes.
- [ ] **Step 5: Test window, made-up records, pictures of:** none, one agent, 30 days, narrow, a refused read. The keyboard check of step 4 with the new page: typing never reaches a hidden terminal.
- [ ] **Step 6:** Commit `feat: the Ringkasan page`.

### Task 4: Leaderboards

**Files:** Modify `stats.js`, `charts.js`; tests in `stats-model.test.js`.

- [ ] **Step 1:** Failing tests for the row's words: `1.2M new · 60M cached · $3.10 est.`; repos `212 replies · 3 agents`; skills `14 · OpenCode, Codex`; a title with line breaks or 5000 characters is one line of 200; empty lists say what will fill them.
- [ ] **Step 2:** Three cards of 5 rows with a thin bar. Pressing a worker that is running opens it through `openWorker`; others are not pressable.
- [ ] **Step 3:** Tests pass; test window with long names and one entry. Commit `feat: leaderboards`.

### Task 5: Tasks and Inbox per day

**Files:** Modify `report.sh`, `actions.js` (first message), `usage.py` (`tasks`), `news.js`, `inbox.js`, `sidebar.js`, `stats.js`, `coordinator.md`; tests `report.test.js`, `actions.test.js`, `usage.test.js`, `news.test.js`.

**Interfaces — Produces:**
- `sh report.sh done <card name>` with the report on standard input: sends the report as before, then adds `<seconds> <card name>` to `<harness>/.done`. A name with `/`, a leading dot, or that is no file in `Inbox` or `Inbox/Archive` is refused before anything is sent.
- `arrived(known, items, now) -> known`: `items: [{key, at}]`; `shared("modern-bento.arrivals")`, `{key: "YYYY-MM-DD"}`, ids only, kept 31 days, unchanged object when nothing is new. A Slack item counts on the day of its message, a Jira item on the day it was first new.

- [ ] **Step 1: Failing tests:** `done is noted once for a plan, though reported twice`; `done with a wrong name sends nothing`; `a plain report stays as it was`; `the first message holds the done command with the card's name, safely quoted`; `plans and cards count on the day they were created, in the Inbox or the archive, broken ones not`; `two windows count an arrival once`; `the first Jira load counts nothing`; `the first Slack load does not put a week of mentions on today`.
- [ ] **Step 2:** Run, fail. **Step 3:** Implement; the card shows pairs of bars and "Inbox items: 4 today". Only the header of a card is read, for `kind` and `created`. Until something is there: "Counts from now on: plans that reach your Inbox".
- [ ] **Step 4:** Tests pass. In the test window with a stand-in worker: start a plan, report done, see 1 and 1. Commit `feat: tasks and Inbox per day`.

### Task 6: Board and Kanban

**Files:** Modify `cards.js` (AgentsCard), `worker-panel.js`, `stats-model.js`; tests in `stats-model.test.js`.

- [ ] **Step 1:** Failing tests: `todayLine(summary)` gives `$4.10 est. today`, or null without data; `workerLine` gives tokens and cost, or null when the match is not certain, the worker is on another machine, or its session has no rows.
- [ ] **Step 2:** Implement. The Board loads every 5 minutes only while it is visible, and shares the saved totals.
- [ ] **Step 3:** Tests pass; pictures of the Board (full, 1200 px, no agents) and the panel. Commit `feat: cost on the Board and in the worker panel`.

### Task 7: Explain, try, review

- [ ] **Step 1:** README: what the page shows, what the numbers mean and leave out, prices and the own price file, where totals are kept and how to remove them, privacy. Mark step 5 as done. Update the spec's Claude row (it does record a session total).
- [ ] **Step 2:** On the real records, read-only, sums only: each agent's 30-day tokens and dollars against a separate count; search `totals.json` for the logins and for 20 random pieces of message text. Expected: equal; 0 found.
- [ ] **Step 3:** Measure in the test window: a refresh with the real number of rows does not delay a key press by more than one frame longer than without.
- [ ] **Step 4:** `node --test`, `herdr-app check`, scan of the diff for private names. Commit `docs: explain Ringkasan`.
- [ ] **Step 5:** One fresh reviewer on the most capable model for the whole branch, if the person agrees; else a review by the author, said openly. One fix pass, test first. Then ask, each on its own: update the live Herdr, push to GitHub.
