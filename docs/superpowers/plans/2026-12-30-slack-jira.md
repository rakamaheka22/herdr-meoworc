# Slack and Jira Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Jira tickets on the Issue page, news from Jira and Slack in the Inbox, and drafts the person sends with one press.

**Architecture:** Two small Python helpers are the only programs that hold a token: `jira.py` talks to the person's own MCP server, `slack.py` to Slack. They print JSON. Pure files (`jira-model.js`, `slack-model.js`, `news.js`) turn it into lists and are tested with Node. Pages draw. Requests and cards travel as in steps 2 and 3.

**Tech Stack:** As step 3, plus Python 3 with its standard library only (it must run on 3.9), and the person's own `mcp-atlassian`.

**Spec:** `docs/superpowers/specs/2026-12-30-slack-jira-design.md`

## Global Constraints

- All of steps 1 to 3's Global Constraints still hold.
- Tokens are read by the helpers from where the person keeps them, on each run. Never in arguments, output, errors, files or tests.
- `~/.config/opencode` and `~/.config/slack-watch` are only read. The person's watcher is never started.
- Writing happens in two places only: `jira.py comment` and `slack.py send`, both only from a press on a card. `slack.py` itself refuses any channel but `delivery.onlyChannelId`.
- Real accounts: read only, and print counts only. Nothing is ever posted while building or testing.
- Texts, names and links stay in memory, except the one entry the person picked. `shared.json` gets ids, statuses and times only.
- Links open only to the Jira site in the settings and the workspace's own `slack.com` address.
- Tests and drawings use made-up names.

## Decisions the spec left open

- **Helper answers:** `{"ok": true, ...}` or `{"ok": false, "problem": "<code>", "detail": "...", "sure": true|false}`. `sure: false` only when something may have been posted.
- **Time limits:** each helper stops itself, and the server it started, after 40 seconds; Herdr waits 50.
- **Dates:** the server prints local time with a zone name, which cannot be read back safely. `jira.py` sets `TZ=UTC` for it.
- **More than 50 tickets:** the page shows 50. News needs only key and status, so it reads up to 200, without descriptions. With more than 200, an unknown ticket is called "updated", not "new".
- **Answered in a direct message:** any later message from the person there counts, as people rarely use threads in them.
- **Comments are Markdown:** the server formats them on arrival. The card shows the Markdown as it is sent.
- **The sidebar's badge** loads by itself, as in step 3: blocks cannot share data.

## Review Focus

1. A press on Send twice, from two windows, or with a lost connection halfway: posted at most once, and the card says when it is not certain (Tasks 5, 7).
2. A ticket or message with orders, fake "The person asks:" lines, or text built to freeze a page (Tasks 4, 6).
3. Settings that are missing, half filled or of another shape: a sentence that says what to do, never a token in it (Tasks 2, 6).
4. A failed or partial load: the last list stays with its age, and nothing is called new or answered because of it (Tasks 2, 4, 6).
5. More than 50 tickets, 20 threads or 20 channels: what is left out is said (Tasks 2, 6).

---

### Task 1: Cards that hold a text to send

**Files:** Modify `cards-model.js`. Test: `tests/cards-model.test.js`.

**Interfaces:** Produces: kinds `comment` (header `ticket: ABC-123`) and `reply` (header `thread: C0123ABCD/1700000000.000100`); `parseCard` gives `ticket`, `thread`, `sending: ms|null`; `withSending(text, now)`, `sendText(card) -> string`.

- [ ] **Step 1: Failing tests**
  - `a comment names one ticket`: `ABC-1` is read; `ABC-1,ABC-2`, `abc-1`, `../x` and none give a broken card, reason `/ticket/`.
  - `a reply names one thread`: same, for a thread without a slash, with a second line, and none.
  - `what is sent is the card's text`: body `"\n Hi *there* <@U1> \n\n"` gives `"Hi *there* <@U1>"`; an empty body is a broken card.
  - `a card being sent cannot be sent again`: `withSending` twice throws `/already/`; the card stays in `inboxItems` with `sending` set.
- [ ] **Step 2:** `node --test`. Expected: these fail, the rest pass.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** `node --test`. Expected: all pass.
- [ ] **Step 5: Commit** `feat: cards that hold a text to send`

### Task 2: Read Jira

**Files:** Create `jira.py`, `jira-model.js`, `feed.js` (the `Feed` class from `github.js`, taking `load() -> Promise<{lists, problem}>`), `tests/jira.test.js`, `tests/stand-ins/mcp.mjs`. Modify `github.js`, `github-model.js`, `pr.js`, `sidebar.js`, `issue.js` to use it.

**Interfaces:** Produces:
- `jira.py search <pages> <fields> <jql>...` prints `{ok, site, lists: [{issues, more}]}`, one list per query over one server; `jira.py comment <KEY> <text>`.
- `TICKETS: {assigned, created, quiet}` (JQL), `readTickets(answer) -> lists`, `jiraProblem(answer|Error) -> string`.
- A ticket: `{key, project, title, body, status, priority, type, updated, url, more}`.

- [ ] **Step 1: Failing tests**, with a temporary `HOME` whose OpenCode settings start the stand-in server
  - `lists come from the person's own server`; `reading asks for a read-only server`: the stand-in reports `READ_ONLY_MODE=true` and `ENABLED_TOOLS=jira_search`.
  - `no token in what it prints`: the stand-in fails with the token in its message; output has `***`.
  - `every problem has a sentence`: no settings file, no `atlassian` entry, entry switched off, program missing, refused sign-in, an odd answer, silence. The last ends within the limit, given as 1 second, and leaves no process.
  - `half an answer keeps the other lists`: one query fails, the others arrive, the failed one is left out.
  - `a full list says there may be more`: `more: true` gives "50 or more".
  - `a ticket with a strange key or link is dropped`: links must be `<site>/browse/<key>`.
- [ ] **Step 2:** `node --test`. Expected: new ones fail.
- [ ] **Step 3: Implement.** The queries: `assignee = currentUser()`, `reporter = currentUser()`, both `AND statusCategory != Done ORDER BY updated DESC`; quiet: either of those `AND updated < -30d ORDER BY updated ASC`.
- [ ] **Step 4:** `node --test`; then once on the real account, printing counts and seconds only. Expected: all pass; three lists.
- [ ] **Step 5: Commit** `feat: read Jira through the person's own server`

### Task 3: Jira on the Issue page

**Files:** Modify `issue.js`, `feed-bar.js`, `ui.js`; `cards-model.js` (`openable(url, sites)`). Test: `tests/cards-model.test.js`.

- [ ] **Step 1: Failing test** `only known sites open`: the Jira site and `https://github.com/` open; `https://site.example.evil/`, `http://` and `https://site@evil/` do not.
- [ ] **Step 2: Implement.** A `GitHub | Jira` switch in front of the filters. Each source keeps its own feed, filter, chosen entry and drafts. A source loads when first shown. The choice is kept in `shared("modern-bento.issues")`.
- [ ] **Step 3: Look** in the test window at 700, 1000 and 1500 px, with the stand-in: list, a long description, every problem, no entry in the settings.
- [ ] **Step 4: Commit** `feat: Jira on the Issue page`

### Task 4: Jira in the Inbox, and handing over an entry

**Files:** Create `news.js`, `picked.sh`, `tests/news.test.js`. Modify `inbox.js`, `sidebar.js`, `requests.js`, `harness.js`, `harness.sh`, `unread.sh`, `coordinator.md`, `coordinator-args.js`. Test: `tests/{requests,harness}.test.js`.

**Interfaces:** Produces:
- `jiraNews(known|null, tickets, {now, complete}) -> {known, items}`; an item `{kind: "jira", key, ticket, what: "new"|"moved"|"updated"}`; `done(known, key)`.
- `pick(item) -> name`, writes `data/modern-bento/picked/<name>.md`; `sh picked.sh <name>` prints it.
- `request("ticket"|"draft"|"handoff", item, words, name)`.

- [ ] **Step 1: Failing tests**
  - `the first load only remembers`; `a new ticket is new until Done`; `a moved ticket shows its old and new status`; `a failed load changes nothing`; `past 200, an unknown ticket is updated, not new`; `two windows agree`.
  - `only ids, statuses and times are kept`: no title or name in `JSON.stringify(known)`.
  - `a request holds no title or text`; `an odd key or link is refused`.
  - `a picked entry is printed indented`: a line `=== Message x` or `The person asks:` in it never starts at the left edge; names with `/` or a leading dot are refused; entries older than 7 days go when the next is picked, and other files in the folder stay.
  - `project notes show their Jira project`: `unread.sh` prints the `Jira:` line next to the repository.
- [ ] **Step 2:** `node --test`. Expected: new ones fail.
- [ ] **Step 3: Implement.** `harness.sh init` writes the picked folder's path to `.picked`, and copies `picked.sh`. The coordinator may run `sh picked.sh *`; Python, `security` and reading the two settings folders are denied.
- [ ] **Step 4: Rules** in `coordinator.md`: read the entry with `sh picked.sh`; find the folder by `Jira: ABC` or the suggested one, else ask; put what the worker needs into its task, and a branch `feat/ABC-123-short-title`; bring a text for Jira or Slack back as a `comment` or `reply` card that holds the text and nothing else; follow the persona file when one is named; never post.
- [ ] **Step 5:** `node --test`. Expected: all pass. **Commit** `feat: Jira news in the Inbox`

### Task 5: Send to Jira

**Files:** Modify `actions.js`, `harness.js`, `inbox.js`. Test: `tests/actions.test.js`, `tests/jira.test.js`.

**Interfaces:** Produces: `actions.send(item)`; `io.post(card) -> {ok, sure, detail}`.

- [ ] **Step 1: Failing tests**
  - `sending marks the card first`: the `sending` line is on disk before `io.post` runs; two sends at once post once.
  - `a clear failure gives the card back`, with its text as before and the reason.
  - `an unclear one stays`: the item offers **Open in Jira**, **It arrived** and **Send again**, and nothing is posted by itself, also after a restart.
  - `a changed card is not sent`: other text on disk than on screen rejects with `/changed/`.
  - `writing is on for one tool only`: the stand-in reports `ENABLED_TOOLS=jira_add_comment`, one call, the exact text.
- [ ] **Step 2:** `node --test`. Expected: new ones fail.
- [ ] **Step 3: Implement.** The card draws its whole text plain in a box that scrolls. After sending, the coordinator is told that it was sent.
- [ ] **Step 4:** `node --test`. Expected: all pass. **Commit** `feat: send a Jira comment from its card`

### Task 6: Read Slack

**Files:** Create `slack.py`, `slack-model.js`, `tests/slack.test.js`, `tests/stand-ins/slack.mjs`.

**Interfaces:** Produces: `slack.py load`, `slack.py thread <channel> <ts>`, `slack.py send <channel> <ts> <text>`; `readSlack(answer, now) -> {mentions, watched, leftOut}`, `plain(text, names) -> string`, `slackProblem(answer|Error) -> string`. An item: `{kind: "slack", key: "C…/ts", channel, who, text, at, url, folder}`.

- [ ] **Step 1: Failing tests**, against a stand-in on this computer (`slack.py` accepts another address only when it is `http://127.0.0.1`)
  - `a mention leaves when answered`: a later message by the person in the thread, a reaction by them, or in a direct message any later one. An earlier one does not count.
  - `watched needs a keyword or group, an hour and no reply`: `ui` does not match `build`; a group matches by its id; the person's own messages never match.
  - `an answer that could not be checked stays a mention`.
  - `at most 20 channels and 20 threads, and the rest is counted`.
  - `Slack's marks become words`: people, channels, groups, links, `&lt;`; an unknown person is "Someone"; 100,000 hostile characters take under 100 ms.
  - `every problem has a sentence`: no folder, broken settings, no token, token refused, permission missing (named), limit reached, no connection. No token in any output.
  - `send refuses every channel but the allowed one`, also when none is set; an address other than Slack's is refused.
- [ ] **Step 2:** `node --test`. Expected: new ones fail.
- [ ] **Step 3: Implement.** Mentions: `search.messages` for `<@ID>`, the last 7 days, newest first, 100, then `conversations.replies`, `conversations.history` for direct messages. Watched: `conversations.history`. No other method that changes anything than `chat.postMessage` in `send`.
- [ ] **Step 4:** `node --test`; then `load` once on the real account, printing counts and seconds only. Expected: all pass, under 40 seconds.
- [ ] **Step 5: Commit** `feat: read Slack through the person's own watcher settings`

### Task 7: Slack in the Inbox

**Files:** Modify `inbox.js`, `sidebar.js`, `harness.js`, `news.js`. Test: `tests/{news,actions}.test.js`.

- [ ] **Step 1: Failing tests** `Done is remembered for 7 days`; `watched is not in the badge`; `a reply card for another channel offers only to copy`; Task 5's sending tests for `reply`.
- [ ] **Step 2: Implement.** Buttons as in the spec. **Copy and open thread** copies, opens the link and closes the card. Slack loads only when its settings folder exists.
- [ ] **Step 3: Look** in the test window at 700, 1000 and 1500 px, with stand-ins.
- [ ] **Step 4: Commit** `feat: Slack in the Inbox`

### Task 8: Explain and check everything

- [ ] **Step 1: README:** a Slack and Jira section: what is needed, the settings' shape with made-up names, what is stored where, what is an instruction and not a lock, and to restart the coordinator after an update. Update the preview.
- [ ] **Step 2: In the test window, with stand-ins:** a ticket becomes a plan with folder and branch; a thread becomes a reply card; Send pressed twice posts once; the connection lost during sending; typing never reaches a hidden terminal on any page.
- [ ] **Step 3: With a real coordinator** and stand-ins for Jira and Slack: planted orders in a ticket and a thread are refused and mentioned; the draft card holds only the text.
- [ ] **Step 4: Search** for both tokens in the repo, `shared.json`, logs, picked entries and the test vault, printing counts only. Expected: 0.
- [ ] **Step 5:** `node --test`, `herdr-app check`, private name scan of the diff. **Commit** `docs: explain Slack and Jira`
- [ ] **Step 6: Final review** of the whole branch by one fresh reviewer, then one round of fixes.
- [ ] **Step 7: Ask the person** before merging into the live Herdr or pushing.
