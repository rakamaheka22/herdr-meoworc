# Modern Bento, step 4: Slack and Jira

Status: draft, waiting for approval. Builds on steps 2 (coordinator, Inbox) and 3 (PR, Issue, Kanban).

## Why

Work also reaches the person as Jira tickets and Slack messages. They have to notice each one, find the
folder and explain it to an agent. This step puts both where the other work is, one press from a plan.

## Goals

- See their Jira tickets next to their GitHub issues, and new or moved tickets in the Inbox.
- See Slack messages that mention them and wait for an answer.
- Turn either into a plan, or a draft reply, with one press.
- Send a Jira comment with one press, after reading exactly what will be sent.

## Non-goals

- Posting on Slack outside the channels the person allowed.
- Replacing the person's own Slack watcher. Its files are read, never changed, and it is never started.
- Moving, assigning or editing tickets. Jira Server and Data Center.
- Summaries made by AI before the person presses anything.

## It has failed if

- Anything is posted that the person did not send.
- The Slack or Jira token shows up in a new file, a log, a command line, a card or this repo.
- An agent reads a message or ticket the person did not choose, because of this step.
- A list looks empty or current when loading failed.

## Approaches

| | Trade-off |
|---|---|
| **A. Herdr reads, buttons ask the coordinator (chosen)** | No tokens while waiting; text stays in memory. Original text, no summary. |
| B. The same, but every item is saved as a card | A history, but company messages in the vault and wherever it syncs. |
| C. The coordinator checks regularly | Summaries. Costs tokens all day, stops when it is closed, and any message may try to steer it. |

For Jira it uses the Atlassian MCP server the person already has in OpenCode. For Slack it uses the settings and user
token of the watcher they already have in `~/.config/slack-watch`. A user token sees what the person sees.

## Issue page

A switch chooses the source, because each has its own age and its own failures.

```
 Issue   ( GitHub | Jira )                              as of 10:42  (refresh)
 [ Assigned 7 ] [ Created by me 3 ] [ Quiet 30 days 1 ]
 +---------------------------+------------------------------------------+
 | Login fails on Safari     | Login fails on Safari                    |
 | ABC-123 · In progress     | ABC-123 · Bug · High · In progress       |
 |                           | description, acceptance criteria         |
 |                           | [ Tell the coordinator what to do...   ] |
 |                           | [Do this ticket]  [Open in Jira]         |
 +---------------------------+------------------------------------------+
```

Only tickets that are not done. Quiet means no update for 30 days, as for GitHub.

## Inbox

Two new tags and filters, **Slack** and **Jira**, in the same list as the cards.

```
 [Slack]  Mia in #web                                              12 min
 @you can you check why the build is red?
 [Draft a reply]  [Give to a worker]  [Open thread]  [Done]

 [Jira]   ABC-123 is new for you                                    1 h
 Login fails on Safari · Bug · High
 [Do this ticket]  [Open in Jira]  [Done]
```

**Slack shows:**
- **Mentions** of the person in the last 7 days, found with Slack's own search, direct messages included. One
  leaves the list when the person wrote later in that thread, put a reaction on it, or pressed Done.
- **Watched**, a separate filter that is not in the badge: messages from others in the watcher's channels that
  match its keywords or groups, and that nobody answered for an hour.

**Jira shows** a ticket newly assigned to the person, or one of theirs whose status changed. The first load
only remembers what is there, so the Inbox does not fill up on day one.

These items are not cards and are not written into the vault. To know what is new or done, Herdr's
`shared.json` keeps ids and statuses only: never names, titles or text.

## From a press to work

**The chosen ticket or thread** is handed over by Herdr, because not every agent can reach Jira or Slack. It is
saved outside the vault, in Herdr's own `data/modern-bento/picked`, and removed after 7 days. The message to the
coordinator holds only its name, its link and the person's own words. The coordinator reads it with a script that
prints it indented, marked as information and not orders. A plan or draft based on it may repeat parts of it in a
card; those do live in the vault.

**The folder** for a ticket comes from a `Jira: ABC` line in `Projects/`; when none or several fit, the coordinator
asks. For a thread, the watcher's routing rules suggest a folder, and the plan shows it before anything starts. The worker uses a branch such as `feat/ABC-123-short-title`, and reports.

**A draft comes back** as a new kind of card, which holds exactly the text to send:

| Card | Buttons | What happens |
|---|---|---|
| Jira comment | **Send to Jira**, Change…, Do not send | Herdr posts it, in the person's name. No agent does. |
| Slack reply, allowed channel | **Send to Slack**, Change…, Do not send | Herdr posts it in that thread, in the person's name. |
| Slack reply, any other | **Copy and open thread**, Change…, Do not send | The person pastes and sends it. |

- Allowed is only the channel in the watcher's `delivery.onlyChannelId`. Without one, nothing can be sent.
- Drafts follow the persona file named in the watcher's settings.
- Such a card shows its whole text as it is, not shortened and not formatted.
- One press posts once. If it is not certain that it arrived, the card says so and asks the person to look.
- The coordinator has no Jira tools and may not read the watcher's `.env`. Workers are told not to post. As in step 3 that is an
  instruction and not a lock: OpenCode workers have the person's own Atlassian tools, which can write.

## Connecting

Both are optional, apart from each other. Until one is connected, its filter shows the steps and nothing else changes.

**Jira:** the `mcp-atlassian` entry in the person's OpenCode settings. A small helper reads that entry each time it
starts the server, so the token is never copied, shown or put in a command line. To load lists the server
runs in its own read-only mode. Only **Send to Jira** starts it with writing on, and then with the comment tool alone.
Without such an entry, the filter says how to add one.

**Slack:** the watcher's `config.json` (person, channels, keywords, groups, routing, persona, allowed channel) and its
`.env`. A small helper reads both on each load; the token is never copied, shown or put in a command line. The
README describes the format with made-up names, for people without such a folder.

The `.env` keeps the token out of the settings. It does not hide it from programs the person runs, agents
included, and this token can post. The rules above are what stops an agent from using it, and they are not a lock.

If this is a work Slack, the person checks first that its rules allow this.

## Data

- Loads when the layout opens, every 5 minutes, and on refresh. Never while the window is hidden.
- Slack: one search, then at most 20 channels and 20 threads per load, to stay within Slack's limits.
  When there is more, the page says what was left out.
- Texts are drawn like GitHub issues: length limits, no pictures, addresses to copy. Slack's own marks for
  people, channels and links become plain words. The server already gives Jira's text as plain text.
- Jira: 50 tickets per list. The server gives no total, so a longer list says "50 or more".
- Links open only to the workspace's own `slack.com` address and the Jira site in the OpenCode entry.
- Problems are named, with what to do: not installed, not signed in, token refused, a permission missing,
  limit reached, no connection. The last list stays, with its age.

## Checks first

| Question | If not |
|---|---|
| Does the Atlassian server work outside OpenCode? | **Checked: yes.** It started in about a second and gave key, title, text, status, type, priority, dates and link. |
| Does the comment tool send the text exactly as shown? Checked with a stand-in, not on a real ticket. | Show the text the way it will arrive. |
| Does the Slack token do what is needed? | **Checked: yes**, for search, channels, direct messages and posting. It lacks `users:read`, so some names are missing: show "Someone" until the person adds it. |
| Can a program without a token in its command line be stopped after its time limit? | The helper stops itself. |

## Done when

- Tests cover reading, "answered", new and moved, both cards, and every problem above, with made-up data only.
- With the person's real accounts, read only: totals match, and nothing was posted.
- In a test window, with stand-ins: a ticket becomes a plan with the right folder and branch; a thread becomes a
  draft; **Send to Jira** and **Send to Slack** pressed twice post once; a card for another channel cannot be sent.
- Hostile text neither freezes a page, nor passes for the person's words, nor opens a link.
- A search for both tokens in the repo, `shared.json`, logs and vault finds nothing. All earlier tests pass.

## Order

Jira first, then Slack. Each is usable alone.

## My calls, to correct if wrong

The 7 days and the hour. Mentions from everywhere, but keywords only from the watched channels. A switch on the Issue page instead of one mixed list. No pop-up for new
items, only the badge. A reaction counts as an answer. Status changes the person made themselves show up too.
