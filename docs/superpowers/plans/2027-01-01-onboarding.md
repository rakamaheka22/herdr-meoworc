# Onboarding Implementation Plan

> **For agentic workers:** Implement task by task, test first, one commit per task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One setup inside the app for the notes folder, C.A.T's and the workers' agent, Jira and Slack, which ends by showing how to start with C.A.T.

**Architecture:** Choices live in Herdr's `shared.json` and are read by pure functions in `setup-model.js`. Keys live in private files that only Python helpers read; `keys.py` makes, checks, keeps and removes them. `services.js` tells every page live whether Jira and Slack are on. The dialog in `setup.js` only draws and calls these.

**Tech Stack:** Herdr's `gpui-kit` and `herdr` modules, Node's test runner, Python 3.9+ standard library.

**Spec:** `docs/superpowers/specs/2027-01-01-onboarding-design.md`

## Global Constraints

- Everything in `CONTRIBUTING.md`, except one part that is overridden here: its `sh install.sh` and `herdr-app check` lines act on the
  person's live app. Every install, check and test uses a temporary `HOME`, `XDG_CONFIG_HOME` and `HERDR_APP_HOME`. No dependencies. Simple English in the app.
- A token is never in an argument, output, error, log, card, `shared.json`, the notes folder, a test file or a commit.
- `~/.config/opencode` and `~/.config/slack-watch` are only read, and only by the helpers.
- While building and testing, never touch the person's own `~/.config/herdr-app`, `~/.config/meoworc`, `~/.config/opencode`,
  `~/.config/slack-watch` or notes. Use a temporary `HOME`, `XDG_CONFIG_HOME` and `HERDR_APP_HOME`. Never open those files to look.
- Only made-up tokens and the servers in `tests/stand-ins`. No call to a real Jira or Slack.
- Saved state from version 1.0.0 keeps working without the person doing anything.

## Decisions the spec left open

- **Choices:** `shared("meoworc.setup")` = `{ lead?, worker?, jira?: boolean, slack?: boolean, closed?: true }`. Agents are saved by Herdr's `key`.
  What was found on this computer is kept apart, in `shared("meoworc.found")` = `{ jira: "own"|"opencode"|null, slack: "own"|"watch"|null, words: boolean }`,
  and is refreshed at each start by the top bar. A saved choice always wins over it.
- **Key files** in `$XDG_CONFIG_HOME/meoworc` or `~/.config/meoworc`: `jira.json` = `{ "url", "username", "token" }`; `slack.json` = `slack-watch`'s
  `config.json` plus `"token"`. `user.id` may be missing: `slack.py` then asks `auth.test`. Typed values go to `jira.draft.json` / `slack.draft.json` first.
- **A draft without `token`** keeps the saved token, so words or an address can change without typing it again.
- **Changed agent:** the harness state remembers in `agent` which agent C.A.T last ran; missing means `claude`. Starting another one saves
  `talked: false, seen: false` with the new `agent`. A separate `met: true` is set when C.A.T was first talked to and never cleared; a 1.0.0 state with `talked` counts as met.
- **Not checked yet is not off:** while `meoworc.found` is undefined and nothing is chosen, a service is `null`, unknown. Then nothing is hidden,
  no filter or source changes, and nothing is saved. When `status` fails, the previous `found` stays.
- **Remove** sets the service to No when no other source is left.
- **Other sources win nothing by accident:** a service that comes from OpenCode or `slack-watch` offers `Use a key of its own instead`, which first says
  that the old settings are then no longer used; for Slack also that its channels, routing and the channel that may be sent to stay behind.

## Review Focus

1. `install.sh --uninstall` or a test run with another `HERDR_APP_HOME` but the real `HOME`: must not delete real keys by surprise (Task 7).
2. A 1.0.0 user with OpenCode's Jira entry and `slack-watch`: nothing asked, nothing hidden, C.A.T continues its conversation (Tasks 1, 2, 3).
3. Cancel, or a crash, between typing a key and Finish: the saved key still works and no draft stays (Task 2).
4. A pasted site address with a path, spaces or `http:`, and a token with a line break at its end (Tasks 1, 2).
5. An agent chosen earlier that is no longer installed: a sentence that says so, never another agent silently (Tasks 1, 3).

---

### Task 1: The choices

**Files:** Create `mods/meoworc/setup-model.js`. Test: `tests/setup-model.test.js`.

**Interfaces:** Produces (no Herdr imports):
- `serviceOn(name, saved, found) -> boolean | null`: `saved?.[name] ?? (found ? Boolean(found[name]) : null)`.
- `chosenAgent(role, saved, known) -> { key, name, installed } | null`; `role` is `"lead"` or `"worker"`. A saved one is returned even when not installed. Otherwise `claude` / `opencode` if installed, else the first installed, else null.
- `isFirst(harness, saved) -> boolean`: no folder and not `closed`. Only for opening by itself.
- `siteAddress(text) -> string | null`: trims, adds `https://` when no scheme is given, keeps only the origin; null for `http:`, a user name in it, or nonsense.
- `draftOf(service, fields) -> object`: the JSON for a draft; leaves `token` out when empty; trims all; splits words at commas.
- In `shownFor` a `null` service counts as on.
- `shownFor({ jira, slack, words, sending }) -> { filters: string[], sources: string[], sprint: boolean, confluence: boolean }`.
  Filters keep today's order: `all, plan, question, jira, slack, watched, draft, waiting, done`. `draft` is there when `jira || slack || sending`; `watched` when `slack && words`.

- [ ] **Step 1: Failing tests** for each function: a new user (`{}` and nothing found: both off), a 1.0.0 user (found `opencode` and `watch`: both on), saved `false` over a found source, a saved agent that is gone, nobody installed, `shownFor` in all four on/off combinations and with `sending`, and these addresses: `" team.atlassian.net/jira/x "` → `https://team.atlassian.net`, `http://team.atlassian.net` → null, `https://a@team.atlassian.net` → null.
- [ ] **Step 2:** `node --test tests/setup-model.test.js` fails. **Step 3:** implement. **Step 4:** it passes.
- [ ] **Step 5: Commit** `feat: the choices of the setup`

### Task 2: The keys

**Files:** Create `mods/meoworc/keys.py`. Modify `outside.py`, `jira.py` (`entry`), `slack.py` (`settings`), `jira-model.js` and `slack-model.js` (problem sentences). Test: `tests/keys.test.js`, `tests/jira.test.js`, `tests/slack.test.js`, stand-ins as needed.

**Interfaces:** Produces:
- `keys.py status` → `{ok, jira, slack, words, tools: {uvx: bool}}`, values as in `meoworc.found`. Says only where a source is, never what is in it. Null only when a source is truly missing or switched off: one that is malformed, unreadable or without a
  valid token is still named, so that its page says what is wrong instead of hiding.
- `keys.py draft <jira|slack>` → makes the folder (0700) and an empty draft (0600, replacing an old one), prints `{ok, path}`.
- `keys.py keep <service>` → merges the draft over the saved file, writes that with 0600 through a temporary file and `os.replace`, deletes the draft. Problem `token` when neither has one.
- `keys.py drop` → deletes both drafts. `keys.py remove <service>` → deletes that service's file and draft.
- `jira.py test` and `slack.py test` → read the draft merged over the saved file when a draft exists, else what a load would use; correct its mode to 0600 first, and delete it with problem `private` when that fails. `{ok, who}` is the account's own name. They only read.
  Jira's asks `GET <site>/rest/api/3/myself` directly, without following redirects, as `slack.py` does: a search that finds nothing proves no login, and `uvx` is not started.
  Check this endpoint in Atlassian's current documentation first. Slack's asks `auth.test`.
- The first `uvx mcp-atlassian` may download for longer than the 40 seconds. A timeout of the own Jira source says: `Jira's helper may still be downloading. Try again in a minute.`
- Order of sources in `jira.py` and `slack.py`: own file, then OpenCode / `slack-watch` unchanged. The own Jira file runs `["uvx", "mcp-atlassian"]` with `JIRA_URL`, `JIRA_USERNAME`, `JIRA_API_TOKEN`; Confluence follows as today.
- A file `MEOWORC_UVX`-style override is not added: tests put a stand-in `uvx` first on `PATH`.

- [ ] **Step 1: Failing tests:** modes of folder and files, also after the draft was replaced with mode 0644; keep without a new token; keep fails and the saved file is unchanged; drop after a draft leaves the saved file; remove; own file before the others; a refused token, offline and missing `uvx` each give their own sentence; a token with a line break is trimmed; for every command and failure, the made-up token is in neither output nor the process arguments; `slack.py` without `user.id` asks `auth.test`; `status` names malformed OpenCode settings and a `slack-watch` without a token.
- [ ] **Step 2:** they fail. **Step 3:** implement. **Step 4:** they and all old Jira and Slack tests pass.
- [ ] **Step 5: Commit** `feat: keys for Jira and Slack in private files`

### Task 3: C.A.T and workers in any agent

**Files:** Modify `coordinator-args.js`, `coordinator.js`, `harness.js`, `cards-model.js`, `actions.js`, `model.js` (`coordinatorPlan`), `coordinator.md`. Test: `tests/harness.test.js`, `tests/model.test.js`, `tests/cards-model.test.js`, `tests/actions.test.js`.

**Interfaces:**
- Consumes: `chosenAgent`.
- Produces: `leadTab({ agent: {key, run}, again, instructions, programs, waiting }) -> { argv, task? }` in `coordinator-args.js`. For `claude` the same arguments and task as today. For others `argv = run` and the task
  `Read <instructions> and follow it as your rules for this whole conversation. Then run sh unread.sh and carry on from there.`
- `coordinatorPlan(h, program, lead)`: `again` also needs `lead === "claude"` and `(h.agent ?? "claude") === "claude"`. `harness()` gives `agent`; starting saves it.
- `parseCard(name, text, agent = DEFAULT_AGENT)`; every caller in the app passes the chosen worker agent.
- `.agents` starts with `Default for workers: <key>` and then today's list. It is rewritten when the choice changes and before C.A.T starts.
- Deny rules: `TOKENS` gains `~/.config/meoworc/**`.
- `coordinator.md`: `agent` is the default named in `.agents` unless the person asks for another; the sample no longer suggests that it is always OpenCode. Say that the rules also hold in agents that do not enforce them.

- [ ] **Step 1: Failing tests:** Claude's arguments unchanged for a 1.0.0 state; Codex gets no Claude flags and the task above; Claude → Codex (talked) → Claude, closed without typing → opened again never passes `--continue`, and `met` stays; a plan without an agent opens the chosen default; a default that is not installed throws today's "is not installed" sentence and opens nothing; an agent's folder with spaces and quotes in the path.
- [ ] **Step 2:** they fail. **Step 3:** implement. **Step 4:** all pass.
- [ ] **Step 5: Commit** `feat: choose the agent for C.A.T and for workers`

### Task 4: Nothing of a service that is off

**Files:** Create `mods/meoworc/services.js`. Modify `topbar.js`, `inbox.js`, `sidebar.js`, `issue.js`, `investigate.js`, `board-lists.js`, `stats.js`, `feed.js` if needed. Test: `tests/setup-model.test.js`, `tests/layout.test.js`.

**Interfaces:**
- Consumes: `serviceOn`, `shownFor`, `keys.py status`.
- Produces: `services() -> { jira, slack, words }` (live, from `shared`), `findServices() -> Promise<void>` (runs `status`, saves `meoworc.found` only when it succeeded and changed), `showSprint(on)` (runs `layout.show` / `layout.hide` for `card-sprint`).

- The top bar runs `findServices` once at the start, and the setup after Finish, a new key and Remove, so nothing needs a restart. It calls `showSprint` only when the on/off value differs from the one last applied, kept in `shared("meoworc.sprint")`; a missing value counts as on, and an unknown service does nothing.
- Every `Feed` for Jira or Slack gets the service as a condition, so an off service runs no `python3` at all, and its old lists do not count in badges, notices or totals. Turned on, it loads at once.
- Inbox filters and the Issues switch come from `shownFor`. An active filter that disappears becomes `all`; Issues shows GitHub, without the switch.
- Investigate without Jira: only HTML report. Statistics names only the services that are on.
- A comment or reply card of an off service: text stays readable, no Send, and the sentence `Jira is off. Turn it on in Setup to send this.` (or Slack). `cardActions().send` refuses it too.

- [ ] **Step 1: Failing tests** for what is not yet covered in Task 1: an active filter that disappears, `send` refused for an off service, the sprint card applied only on a change, and a 1.0.0 user's first start with `found` undefined: nothing hidden, no filter or source changed.
- [ ] **Step 2:** they fail. **Step 3:** implement. **Step 4:** all pass.
- [ ] **Step 5: Commit** `feat: hide Jira and Slack when they are off`

### Task 5: The setup dialog

**Files:** Modify `setup.js`, `harness.js` (`createHarness`), `harness.sh`, `inbox.js`, `topbar.js`, `sidebar.js` (Setup button). Test: `tests/harness.test.js`, `tests/setup-model.test.js`.

**Interfaces:**
- Consumes: everything above.
- Produces: `openSetup()` as today. `finishSteps({ folder, agents, jira, slack }, io) -> Promise<{ problem: string|null, at: step|null }>` in `setup-model.js`. Order: for each
  service on Yes with typed changes, write a new draft from the fields as they are now, whether Test ran or not, and `keep` it; for one on No, drop its draft;
  then make the folder; then save the choices. A failure stops there, names its step and leaves the choices as they were.

- Four steps and their fields as in the spec, with Back and Next. `~/Meoworc` is made with `harness.sh init "$HOME" Meoworc`; if the name is taken by something else, the script's sentence shows and the name can be changed.
- `openSetup` drops old drafts first; Cancel and closing drop them. The top bar opens it once when `isFirst` (never during
  `checking()`) and saves `closed` right then, so it opens by itself once; Setup in the sidebar and the Inbox open it again.
- Token inputs use `set_masked(true)`. Writing a draft: `keys.py draft`, then `writeTextFile(path, text, "")`. The input is emptied after Finish.
- Opened again: current folder, locked only when `folderExists()` is true (one that is missing can be chosen anew, as the Inbox's `Choose again` needs), chosen agents, and per service its source: `Saved` with Replace and Remove, `Connected through your OpenCode settings`, or `Connected through slack-watch`.
- Yes without the needed fields and without a source: Finish goes to that step and says what is missing.
- Another agent than Claude Code for C.A.T shows: `These limits are only instructions in <name>. It follows your own permission settings for it.`
- Missing `uvx` or `python3` is said in the Jira step, with a link. Jira's step links to `https://id.atlassian.com/manage-profile/security/api-tokens`. The links must be openable through the existing list of allowed sites.
- Slack's step lists `search:read`, the `history` and `read` permissions of the channels, `usergroups:read`, `users:read`, and says: `If this is a work Slack, check that its rules allow this.`

- [ ] **Step 1: Failing tests** for `finishSteps` (order, each failure, nothing saved after a failed keep, never tested, edited after Test, tested and then set to No), for a missing folder that can be chosen again, and `harness.sh init` in a home folder with spaces, twice, and with the name taken.
- [ ] **Step 2:** they fail. **Step 3:** implement. **Step 4:** all pass.
- [ ] **Step 5: Commit** `feat: one setup for folder, agents, Jira and Slack`

### Task 6: Start with C.A.T

**Files:** Modify `setup.js`, `setup-model.js`, `inbox.js`, `coordinator.js`. Test: `tests/setup-model.test.js`.

**Interfaces:** Produces: `EXAMPLES` (three `[label, text]`), `endsWith(hadFolder, agent) -> "start" | "install" | "close"`, and `startSteps()` in `ui.js` or `setup.js`, drawn by both the closing screen and the empty Inbox. `hadFolder` is taken when the dialog opens, so a person who closed the first dialog and sets up later still sees the screen.

- The screen, its three steps, buttons and behaviour as in the spec's "After Finish". Examples: `Get to know my project in ~/code/shop: how to run and test it`, `Fix this bug in ~/code/shop: `, `Build this in ~/code/shop: `.
- Send and open C.A.T: `ask(text)`, then `openCoordinator()`. An empty box only opens it. If saving the message fails, the text stays and the reason shows.
- The line for the first start: `The first time, your agent may ask in its terminal whether to trust this folder, or to sign in. Answer it there.`
- `install`: `Install an agent first, such as Claude Code, then open C.A.T from the top bar.` No Send button.
- The empty Inbox shows the same three steps while `harness().met` is false.

- [ ] **Step 1: Failing tests** for `endsWith` (first setup, later change, no agent) and that no example starts work by itself.
- [ ] **Step 2:** they fail. **Step 3:** implement. **Step 4:** all pass.
- [ ] **Step 5: Commit** `feat: show how to start with C.A.T after the setup`

### Task 7: Uninstall, documents, and the whole

**Files:** Modify `install.sh`, `README.md`, `docs/guide.md`, `CHANGELOG.md`. Test: `tests/install.test.js`.

- `--uninstall` deletes only `jira.json`, `slack.json` and their drafts in the key folder, then the folder when empty, and says so. With `HERDR_APP_HOME` set to another place than the default, it leaves the keys and says where they are. Installing never touches them.
- README: prerequisites and installation steps point to the setup; C.A.T no longer needs Claude Code, with the note about limits. Guide: where keys are kept, that the file is plain text, what off hides, and the optional parts of `slack.json`. Changelog under **Unreleased**.

- [ ] **Step 1: Failing tests** for uninstall: keys gone, an unknown file in the folder stays, another `HERDR_APP_HOME` leaves the keys. Every install test sets a temporary `HOME` and `XDG_CONFIG_HOME`.
- [ ] **Step 2:** they fail. **Step 3:** implement. **Step 4:** `node --test` passes completely.
- [ ] **Step 5:** install into a temporary `HERDR_APP_HOME` and run `herdr-app check <it>/mods/meoworc`: no error.
- [ ] **Step 6: Commit** `docs: the setup, and keys on uninstall`
