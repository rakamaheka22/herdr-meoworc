# Modern Bento for Herdr: coordinator, Inbox and memory (step 2)

Status: approved. Builds on `2026-12-30-layout-and-board-design.md`.

## Why

The person wants to give one agent a goal and be asked only for decisions, instead of
visiting every terminal. What was decided and learned must outlive each session.

## Goals

- A coordinator the person talks to like any agent. It turns a goal into a plan of workers.
- An Inbox page with everything that waits for the person, answerable in one click.
- Notes in the person's Obsidian vault that the coordinator and workers read and write.

## Non-goals

- PR, Issue, Kanban (step 3), Slack and Jira (step 4), token cost and statistics (step 5).
- Working while Herdr is closed.
- Coordinating workers on other machines.
- Agents other than Claude Code as coordinator. Workers may be any agent Herdr can start.
  They use OpenCode unless the plan names another (added on request during the build).

## It has failed if

- A worker starts, or a plan changes, without the person choosing it.
- A click in the Inbox answers a different question than the one shown.
- A note the person wrote is changed or removed.
- The vault's location, notes or any card end up in this public repo.

## Approaches

| Approach | Trade-off |
|---|---|
| **A. The coordinator is a normal agent session; cards are Markdown files (chosen)** | Can be talked to and read. Uses tokens while it works. |
| B. The layout starts workers and collects questions, with no agent | Cheap and predictable, but cannot split a goal or summarise. |
| C. A separate background program | Works with Herdr closed. Most work, one more thing to maintain. |

The person chose A. That it asks before starting workers was proposed, and not objected to.

## How it works

```
 person ── talks to ──▶ Coordinator ── writes cards ──▶ Inbox folder in the vault
    ▲                       ▲                                  │
    │                       └────── the answer ◀── Inbox page ◀┘
    │                                                  │ Start
    └── opens when needed ── Workers ◀─────────────────┘
                                └── report to the coordinator (`hc send`)
```

1. The person types a goal to the coordinator.
2. It reads the project's notes and writes a **plan card**: each worker's name, folder and task.
3. **Start** makes the Inbox page open those workers, one tab each. The page does this, not the
   coordinator, so nothing starts without the click.
4. Workers report to the coordinator when they finish or need a decision. It writes a
   **question** or **done** card.
5. An answer is saved in the card and sent to the coordinator, which passes it on.

## The Inbox page

A menu item under Board, with a lime badge for the number of open cards.

```
Inbox   3 open                                   ( All | Plans | Questions | Done )
┌───────────────────────────────────────────────────────────────────────────┐
│ PLAN      Add Google login                                             5m │
│           web · build the button and callback     api · verify the token  │
│           ( Start 2 workers )  ( Change… )  ( Dismiss )                   │
├───────────────────────────────────────────────────────────────────────────┤
│ QUESTION  checkout · Run the database migration?                       2m │
│           ( Yes, run it )  ( Show me first )  ( No )   ( Reply… )         │
├───────────────────────────────────────────────────────────────────────────┤
│ WAITING   api · Codex is waiting in its terminal                       1m │
│           ( Open )                                                        │
└───────────────────────────────────────────────────────────────────────────┘
```

- **Waiting** cards come from live agent status, without the coordinator and at no cost. They only
  offer Open: an agent's own permission prompt is never answered from here, because the page
  cannot be sure what is on that screen.
- **Change…** and **Reply…** open a text box; the text goes to the coordinator.
- An answered card leaves the list. Its file moves to `Archive`, and is never deleted.
- If the coordinator is not running, answers are kept in the card and it reads them on its next start.
- A card that cannot be read is listed as such with Open file. It never hides the others.
- Empty: "Nothing needs you", with a button to talk to the coordinator.

## The coordinator

- A pinned row at the top of the sidebar. Clicking it opens its terminal, or starts it.
- Claude Code in the harness folder, with an instruction file from this repo. It continues its last
  conversation when restarted.
- It may read projects, read and message workers, and write in the harness folder. Its instructions
  forbid starting workers and editing project code, and the commands that start terminals are
  denied to it. That stops mistakes; it is not a security boundary against a hostile agent.
- It asks for nothing on a timer. It acts when the person, a worker or an answer addresses it.
- At most 6 workers from plans run at once; Start says so when a plan would exceed that.

## Memory

One folder, `AI Harness`, inside the vault the person chooses during setup:

```
AI Harness/
├── Inbox/           open cards, and Archive/
├── Projects/        one note per repo: how to run it, conventions, pitfalls
├── Decisions/       YYYY-MM-DD-title.md: what was decided, why, link
├── Daily/           YYYY-MM-DD.md, written when the person asks to wrap up
└── Preferences.md   how the person likes to work; written by the person
```

- Workers read their project note and `Preferences.md` before starting; the first message tells them.
- Only the coordinator writes notes, so two agents never edit one file. It may write anywhere in the
  folder except `Preferences.md`, for which it suggests changes in a card.
- Nothing outside `AI Harness` is written. Reading the rest of the vault needs the person's request.
- Passwords, tokens and keys are never written to notes.

## Setup

`install.sh` stays as it is. The first click on Coordinator asks for the vault, suggesting the ones
Obsidian knows, and creates the folder. If `AI Harness` already exists and is not ours, it asks for
another name. The choice is kept in Herdr's folder on this computer, outside the repo. Uninstall
forgets the choice and leaves the notes.

## Cards

Markdown with a short header, so Obsidian shows them too: `kind`, `title`, `from`, `created`,
`replies`, and for plans `workers` (name, folder, agent, task). Start checks that each folder exists
before opening any tab. Clicking twice starts workers once.

## Done when

- With fake agents: plan, Start, question, answer and done each work, by click and by test.
- With real Claude Code: one goal in a scratch repo goes from plan to a finished worker.
- Closing Herdr with open cards and reopening it loses none.
- Nothing starts on Dismiss, on a double click, or when a folder is missing.
- No private data in tracked files; step 1's tests still pass.

## My calls, to correct if wrong

One folder in the existing vault instead of a new vault. The limit of 6. A daily log on request
rather than on a timer. The English name "Coordinator".
