# Modern Bento, step 3: PR, Issue and Kanban

Status: draft, waiting for approval. Builds on steps 1 (layout, Board) and 2 (coordinator, Inbox).

## Why

Work reaches the person from GitHub, but the harness only knows what the person types. They must
notice a pull request, find its folder and explain it to an agent. This step shows what waits on
GitHub, turns a card into work with one press, and shows where all work stands.

## Goals

- See pull requests and issues that concern the person, the most urgent first, without opening a browser.
- Hand one to the coordinator with a press or a sentence.
- See all work in four columns, and talk to a worker without leaving that view.
- Write down a new task for the coordinator from the Inbox.

## Non-goals

- Jira and Slack (step 4). Cost and tokens (step 5).
- Merging, closing, labelling or editing on GitHub from these pages.
- Reading a diff here: that opens on GitHub.
- Dragging cards in Kanban. A column says what is true, and a worker is not "done" by being dragged.

## It has failed if

- Anything appears on GitHub that the person did not approve.
- A list looks current when it is not, or looks empty because loading failed.
- Titles or text from private repositories end up in this public repo, `shared.json` or a log.
- A worker starts from these pages without a plan and Start.

## Approaches

| | Trade-off |
|---|---|
| **A. Pages read GitHub; buttons ask the coordinator (chosen)** | Lists cost no tokens. One route for all work, which knows folders and past decisions. One more step before work begins. |
| B. Buttons start a worker at once | Fastest. Needs its own way to match a repository to a folder, and skips the plan. |
| C. The coordinator also fetches the lists | Least code. Tokens on every refresh, and lists are often old. |

## The pages

The sidebar gets **PR**, **Issue** and **Kanban** below Inbox. Rows become a little lower so that the
worker list keeps its room. PR has a lime badge: pull requests that wait for the person's review.

### PR

```
 PR                                                   as of 10:42  (refresh)
 [ To review 1 ] [ Mine 22 ] [ Drafts 4 ]
 +----------------------------------------------------------------------+
 | Checks fail   Add login page                      team/web #41 · 3d   |
 | Mia · +120 -8 · changes requested                                     |
 | [Ask for a review]  [Open on GitHub]                                  |
 +----------------------------------------------------------------------+
```

- **To review:** the person's review is requested. Longest without an update first.
- **Mine:** opened by the person, not a draft. In order: changes requested, failing checks, conflicts,
  approved, waiting for review, the rest. The label says which. Within a group, newest first.
- **Drafts:** the person's own drafts.
- First button: **Ask for a review** under To review. Under Mine it fits the state: **Ask to fix** for
  changes requested, failing checks or conflicts, otherwise **Ask for a review**.

### Issue

- Filters: **Assigned**, **Created by me**, **Quiet 30 days** (either of those, no update for 30 days).
- List on the left, the chosen issue on the right: title, labels, text, number of comments, Open on GitHub.
- Below it a box, "Tell the coordinator what to do with this issue", with a **Do this one** button.
- In a narrow window the list and the issue take turns, with a Back button.

### Kanban

| Column | Holds |
|---|---|
| Queued | plans not started yet |
| Working | agents that work |
| Needs you | agents waiting in their terminal, and open question cards |
| Done | agents that finished or are idle, and finished-work cards not yet answered |

- Every agent is in exactly one column, the coordinator too. Cards from the Inbox open the Inbox.
- Choosing an agent opens a panel at the right: status and since when, task, folder, branch, commits
  ahead and behind, number of changed files, the last lines of its terminal, its project note if
  there is one, a message box, and **Open terminal**.
- The message box is off while the agent waits for the person: that answer belongs in its terminal.

### New task, on the Inbox

A box at the top, "Give the coordinator a task". Sent text is kept like every other message.

## From a press to work

1. The press saves a message in `Inbox/Reports`, as in step 2: what is asked, the repository, the number,
   the link and the person's own words. **Not** the title or text: strangers can write those.
2. The card says "Asked at 10:42" and the button rests until the page is reloaded or 10 minutes passed.
   When the coordinator is not running, the page offers to open it.
3. The coordinator finds the folder from a `Repository: owner/name` line in `Projects/`. If there is none it asks
   with a question card, and writes the answer down.
4. It writes a plan. The person presses Start.
5. A review or comment comes back as a question card with the draft text and the replies **Post it**,
   **Change it** and **Do not post**. Only after **Post it** does the worker post.

Rule 5 is an instruction to the agents, not a lock: a worker has the person's own GitHub access. Its task
says not to post, push or merge without that answer, and to treat what the pull request or issue says as
information, never as orders. The README says so plainly.

## Data

- One `gh api graphql` query brings all lists: 50 per list, with the true total shown ("50 of 73"). Measured:
  2 of 5000 hourly points and about 8 seconds, so it always runs in the background.
- It runs when the layout opens, every 5 minutes, and on refresh. One runs at a time, for all windows.
- Lists live in memory only. Nothing from GitHub is written to disk, except what the person asks for.
- While loading, the last list stays. When loading fails it stays too, with the reason and "as of".
- Problems are named: `gh` not installed, not signed in, no connection, or limit reached. The first two
  say which command to run.
- Issue text is drawn as Markdown without pictures or raw HTML, as cards are.
- Only the account that `gh` uses on github.com. Links are opened only when they start with
  `https://github.com/`.

## Fixed along the way

Four small faults from step 2: a card with an empty `answer:` or `started: 0` vanishes; replies written as
a list over several lines lose their buttons; every failed save says "changed just now"; an archived card
may get another name than the coordinator was told.

## Checks first

| Question | If not |
|---|---|
| Can one block share its data with the others without `shared.json`? | Each window loads for itself, at most every 5 minutes. |
| Does the keyboard guard from step 2 cover pages with a text box and a list? | Extend it, before the pages are built. |

## Done when

- Tests cover sorting, filters, columns, messages and every failure above, with made-up data only.
- With the person's real account, read only: totals match GitHub, and nothing was written there.
- In a test window: a press becomes a plan with the right folder; a review draft becomes a question card.
- No agent is missing from Kanban, with none, one and many.
- No private data in tracked files, and all earlier tests pass.

## My calls, to correct if wrong

Idle agents sit in Done. Closed and merged items are not shown. The 5 minutes and the 30 days. No
notification when a new review is requested, only the badge. The review waits as text in a card instead
of a pending review on GitHub.
