# Modern Bento, step 6: J.A.R.V.I.S, names and details

Status: waiting for approval, 2026-12-30. Builds on steps 1 to 5.

## Why

The Inbox shows every card in full, so it is slow to scan, yet it leaves out where an item came from and what was
said before. Pull requests show too little to decide on. The Kanban panel shows raw terminal lines instead of the conversation.

## Goals

- Names: Coordinator becomes J.A.R.V.I.S, Kanban becomes Tasks, Ringkasan becomes Overview, right below Board.
- Inbox, Pull requests, Issues and Tasks work the same way: a list of short cards on the left, the chosen one on the right.
- Texts in every detail are a Markdown preview.
- From a detail the person can answer, decide, or go to the source.

## Non-goals

- Writing on GitHub. Editing Markdown. Summaries nobody asked for.
- The whole history of a session: only its last messages.

## Names

- Menu order: J.A.R.V.I.S, Board, Overview, Inbox, Pull requests, Issues, Tasks.
- Buttons, notices, titles and the Overview's leaderboard say J.A.R.V.I.S too. A card "from: coordinator" is shown as from J.A.R.V.I.S.
- The files in the notes folder, page ids and the word "coordinator" in the agents' rules stay, so nothing that exists breaks.
- The Board's card Activity keeps its name.

## The list and the detail

One shared piece for all four pages. From 760 px wide they stand side by side; below that they take turns, with Back.
The first item is open at the start. The chosen item stays open when the list loads again. What was typed stays with its item.

## Inbox

A card in the list: kind, title, source, age. The filters stay. The detail, from top to bottom; a part without content is left out:

| Part | Slack | Jira | Card from J.A.R.V.I.S |
|---|---|---|---|
| Title | who and where | the ticket's title | the card's title |
| Source | Slack, channel | Jira, ticket id | Worker with its name and address, or J.A.R.V.I.S |
| Link | the thread | the ticket | the pull request or other link in the card |
| Summary | on request | on request | the card's own `summary` |
| Description | the message | the ticket's text | the card's text; for a plan also its workers |
| History | the thread's messages | the ticket's comments | the worker's reports |
| Decisions | with the summary | with the summary | the card's replies |
| Answer box | to J.A.R.V.I.S | to J.A.R.V.I.S | to J.A.R.V.I.S, as now |

All present buttons stay (Start, Do this ticket, Draft a reply, Send, Done and the others).

**Summary.** Slack and Jira items have a button "Summarize". It saves the item's text and history as a picked entry, as "Do this ticket" does
now, and asks J.A.R.V.I.S for a summary. J.A.R.V.I.S writes one file in `Inbox/Summaries/`: 2 to 5 sentences of context, with what the
notes know about it, and up to three decisions. The page shows it when the file arrives. It is kept, so it is paid for once; "Summarize again" shows when
the item changed since. Pressing a decision sends it to J.A.R.V.I.S as the person's words. When J.A.R.V.I.S is not running, the page says so and offers to open it.

**Cards.** New optional header lines: `summary` and `link`. Older cards work without them.

**History** loads when a detail opens, not before. It is kept in memory only.

## Pull requests

List: title, repository and number, badge, age. Detail: title, link, the badge as it is now, author, assignees, labels, branch, added and removed
lines, description as a preview, and the last 20 commits (short id, title, author, age). Buttons: **Review**, which opens the pull request's
"Files changed" on GitHub, and the present button that asks J.A.R.V.I.S. Descriptions and commits load when a detail opens, so the list stays quick.

## Issues

The text is a Markdown preview already, but the HTML that GitHub allows shows as raw tags. It is turned into Markdown first: line breaks, bold, lists,
links, headings, tables of text and `<details>`; comments in the source are left out; a picture becomes a link. Jira's own markup (`h2.`, `{code}`, `[text|url]`)
is turned into Markdown too, where it comes that way. The same cleaning is used in every detail.

## Tasks

Columns stay. A worker's panel has no terminal lines any more. It shows:

- Task, since, cost (as now), **repository, branch, worktree** (if it is one), changes, and the **session id** with a button that copies it.
- **Last conversation:** the newest 20 messages of the person and the agent, as Markdown. Tool calls and thinking are left out. It follows along while the panel is open.
- **An answer box** with a choice of who gets it: this worker, or J.A.R.V.I.S. The latter gets the worker's name and address with the words.
- **Open session**, which goes to the worker's terminal, and Notes as now.

A worker that waits at a permission prompt is still answered in its own terminal; writing to J.A.R.V.I.S works then too.

A card in Tasks (a plan or a question) opens the Inbox at that card.

**Where the conversation comes from.** Until now the mod counted tokens and never took message text. This reads the text of one session, for the
open panel only: the end of its file for Claude Code and Codex, its last rows for OpenCode. It is never saved, sent or logged.
The session is found by agent, folder and title, as in step 5. When that is not certain, or the agent is another one or on another machine, the
panel says so and shows no id or conversation, rather than somebody else's.

## Safety

- All of it is text by others: no raw HTML, no pictures loaded, links only to GitHub, the Jira site and Slack; other addresses can be read, not pressed.
- A summary request holds the entry's name and link, never its text. J.A.R.V.I.S treats the text as information, as its rules say.
- GitHub is only read. Jira and Slack are written to only by the present Send buttons.

## Approaches

1. **One shared list-and-detail piece (chosen).** Inbox, Pull requests and Issues use it, Tasks keeps its columns and shares the detail's parts. One look, one place for fixes.
2. Change each page by itself. Quicker to start, but four versions of the same thing.
3. A detail as a window over the page. Keeps the lists wide, but the person asked for it on the right, and it hides the list.

For summaries the person chose a button (C) over making them at first opening (A) or for every new item (B): it costs tokens only when asked.

## Order of work

Names; the shared piece with Markdown cleaning and Issues; Pull requests; Inbox with history; summaries; the Tasks panel; then one review.

## Chosen by the builder

The menu order above; 20 commits and 20 messages; up to three decisions; "Files changed" as the target of Review; page texts stay in English;
the summary is in the language of `Preferences.md`, as other notes are.
