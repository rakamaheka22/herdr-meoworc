# Modern Bento, step 5: Ringkasan

Status: approved 2026-12-30. Builds on steps 1 to 4. The last step of the blueprint.

## Why

The person runs several coding agents and cannot see in one place what each one uses, what it costs, how close it
is to its limit, and whether work gets finished.

## Goals

- Tokens and dollars for each coding agent, and dollars per day.
- The usage limit of each agent that has one, as a bar.
- Tasks to do and done per day, and Inbox items per day.
- Leaderboards: agents and workers by tokens, coordinator included; repos by activity this week; skills by use.

## Non-goals

- Exact bills. Budgets, alerts, or stopping an agent that costs too much.
- Asking a provider for anything, or using the person's logins.
- Usage from other computers, or from chats outside the coding agents.
- Judging how well an agent works.

## It has failed if

- An estimate looks like a bill, or missing data looks like $0.
- The same reply is counted twice.
- An old limit looks current.
- Text of a conversation, or a login, ends up in a file, a log or this repo.
- Herdr feels slower.

## Approaches

| | Trade-off |
|---|---|
| **A. A small local reader (chosen)** | Covers everything, costs no tokens, sends nothing. Has to follow changes in the agents' files. |
| B. A ready-made usage tool | Others keep formats and prices up to date. One more program, and tasks and the Inbox still need a reader. |
| C. The coordinator writes a daily report | Explains in words. Costs tokens, can be wrong, stops when it is closed. |

## The page

"Ringkasan" in the sidebar, below Kanban. Made-up numbers:

```
 Ringkasan          ( Today | 7 days | 30 days )             as of 10:42  (refresh)
 +-- Cost per day (dark, striped) ------------+ +-- Usage limits ----------------+
 | $14.20   7 days · $2.03 a day              | | Claude Code · 5 hours     41%  |
 |  ▨  ▨  █  ▨  ▨  █  ▨                        | | ███████░░░░░░  resets 14:00    |
 |  one color for each agent                  | | Codex · 30 days           55%  |
 +--------------------------------------------+ | ████████░░░░░  as of Dec 16    |
 +- OpenCode -+ +- Codex ----+ +- Claude Code + +--------------------------------+
 | $9.10      | | $3.20 est. | | $1.90 est.   | +-- To do and done per day ------+
 | 2.1M new   | | 1.4M new   | | 0.6M new     | |  ▨█ ▨█ ▨█ ▨█ ▨█               |
 | 88M cached | | 60M cached | | 12M cached   | |  Inbox items: 4 today          |
 +------------+ +------------+ +--------------+ +--------------------------------+
 +- Agents and workers ----+ +- Repos this week -------+ +- Skills ---------------+
 | 1 Coordinator     1.2M  | | 1 shop      212 replies | | 1 brainstorming    14  |
 | 2 fix-login       0.8M  | | 2 docs       40 replies | | 2 code-review       9  |
 +-------------------------+ +-------------------------+ +------------------------+
```

The switch changes everything except the limits, which are "now", and the repos, which are always the last 7 days. With **Today** the bars
still show 7 days, with today solid and the others striped. Hovering a bar shows its day and each agent's amount.
A narrow window stacks the cards, and the page scrolls.

**Also elsewhere, as in the blueprint:** the Board's Agents card shows today's cost, and a worker's Kanban panel shows
the tokens and cost of its session. When it is not certain which session belongs to it, the panel says nothing.

## What the numbers mean

- **New tokens** are input that was not cached, input written to the cache, and output, thinking included. **Cached** is input read again from the
  cache. They are shown apart, because in real records 95 to 98 of 100 tokens are cached and much cheaper. Leaderboards sort by new tokens.
- **Cost.** OpenCode records its own, and that is used. Codex records none, and Claude Code only a total for a whole session, without days: theirs is worked out from a list of public API
  prices and marked **est.**, with a line saying that a subscription is billed differently. A total with an estimate in it is marked too.
- **No price, no guess.** A model that is not in the list counts its tokens, and the card says "no price for 1 model".
  OpenCode usage recorded as $0 is shown as "$0 recorded", because it may be free or simply unknown.
- **Limits** are what the agent itself last saved. Each has its age. After its reset time a bar is empty and says
  "reset since". An agent without a saved limit gets no bar.
- **Agents and workers.** One row for each session, with the tokens of its helpers. Sessions in the coordinator's folder are one row,
  "Coordinator". A worker that is running has its name from Herdr; others have the session's title or folder.
- **Repos** are ranked by the agents' replies in them. Worktrees and subfolders count for their repository.
- **Skills** count each time an agent loaded one, over all agents together, with the agents named.
- **To do** is a plan that reached the Inbox that day. **Done** is a started plan whose worker reported that it is finished. A worker says so
  itself, so it is a claim and not a check. Tasks typed straight into a terminal are not counted.
- **Inbox items** are cards, plus Slack and Jira items the first time they appear.
- Days begin at midnight on this computer.

Agents read: OpenCode, Codex and Claude Code. Others that are running, such as Antigravity, are listed as "no usage records".

## Where it comes from

A helper program reads the agents' own files and prints totals. It only reads them, never changes them.

| Agent | Tokens | Skills | Limit |
|---|---|---|---|
| Claude Code | its session files; its own total for a session was used only to check the counting | yes | the copy in its settings file, that field only |
| Codex | its session files | yes | in its session files |
| OpenCode | its database, opened read-only | yes | none found |

- It picks out times, models, token counts, folders, session titles and skill names. It passes over message text and never
  opens the tables or files with logins.
- Daily totals are kept in Herdr's own `data/modern-bento/usage`, so that history stays when an agent
  deletes old sessions. They hold folder paths and ids, no titles and no text. Uninstalling explains how to remove them.
- It remembers which sessions it has read, so that a refresh reads only those that changed.
- It runs when the page opens, every 5 minutes while the page or Board is visible, and on refresh. Two windows do not spoil each other's totals.
- A file it cannot understand is skipped and counted: "2 sessions could not be read". The last numbers stay, with their age.

**Prices** are a file in the mod with the date they were checked. An update of the mod updates them. The person can add or correct prices in
their own file, which wins. Nothing is fetched.

**Done** needs one new thing: a worker started from a plan is told to report with `report.sh done`. The script notes the day and the plan, once per plan.

## Checks first

| Question | If not |
|---|---|
| Do Claude Code, Codex and OpenCode record tokens here? | **Checked: yes.** 30 days were read in under a second. |
| Is each reply counted once? | **Checked:** Claude Code repeats lines (1542 lines, 526 replies), and one Codex file continues another. Both are handled and tested. |
| Are there public prices for the models used? | "No price" for those without. |
| Can a terminal be matched to its session? By agent, folder and start time. | Leave the cost out of the Kanban panel for that worker. |
| Are stripes possible in a chart? | Thin lines drawn inside the bar. |

## Done when

- Tests cover each agent's format, repeated lines, continued sessions, midnight, unknown models, broken files, a deleted session, a reset limit and
  a second window, with made-up records only.
- On the person's real records, read-only: the totals of a day equal a separate count made another way, for each agent.
- In a test window: no records at all, one agent, thirty days, a narrow window, long names.
- A refresh takes less than a second after the first, and typing in a terminal stays smooth during it.
- A search for conversation text and logins in the saved totals finds nothing. All earlier tests pass.

## Order

The reader and prices, the page with cost and limits, the leaderboards, tasks and Inbox, then Board and Kanban.

## My calls, to correct if wrong

The name Ringkasan, although the other pages have English names, because the blueprint uses it. The page opens on 7 days. Leaderboards show 5 rows and sort by new tokens,
not by all tokens. Repos are ranked by replies, not commits. All sessions count, also those outside Herdr. Dollars only.
