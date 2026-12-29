# Modern Bento for Herdr

A layout for the [Herdr](https://herdr.dev) app for running many coding agents from
one window: workers in a dark sidebar, a Board of live cards, and a full-size terminal
for whichever one you open.

![Drawing of the Board](layouts/modern-bento.svg)

- **Sidebar:** every space, tab and helper agent, with its status, task, latest commit and the
  time since its status changed. There are no tabs along the top and
  no close buttons; right-click a worker for Rename, Close and the rest.
- **Board:** agents by status, a list of every worker (most urgent first), how many are working, how many finished today, activity
  through the day, and the focused agent's live terminal.
- **Inbox:** plans to start, questions to answer and finished work, written by the coordinator.
- **Pull requests and Issues:** what waits for you on GitHub, the most urgent first, with a button that asks
  the coordinator for a review, a fix or the work itself.
- **Kanban:** all work under Queued, Working, Needs you or Done. Choose a worker to see its branch, changes and
  latest lines, and to write to it.
- **Work:** the worker's terminal and splits, with Files and Changes beside them.

## Install

```sh
sh install.sh
herdr-app do layout.switch '{"name":"modern-bento"}'
```

This copies one layout and one mod into `~/.config/herdr-app` (or `HERDR_APP_HOME`). Your
other layouts, keys and settings are not touched. To go back, run the same command
with `"main"`, or press `cmd-shift-l` (`ctrl-shift-l` on Linux and Windows) for the next layout.
`ctrl-alt-shift-escape` always returns to Herdr's own layout.

Run `install.sh` again to update. It replaces the installed copy, so make changes here
rather than there. To remove it, switch to another layout and run `sh install.sh --uninstall`.

## The coordinator

The coordinator is a Claude Code session you give goals to. It writes a plan into the Inbox;
you press Start, and one worker opens for each project in the plan. Workers use OpenCode
unless you ask for another agent, such as Claude Code, Codex or Antigravity: any agent that Herdr knows and
that is installed works, and one plan can mix them. Workers report back to it, and it
puts what only you can decide into the Inbox. The coordinator itself needs
Claude Code, installed and signed in.

Open **Inbox** and choose your Obsidian vault, or any folder. This creates one folder in it, `AI Harness`:

| Path | Holds |
| --- | --- |
| `Inbox/` | open cards; answered ones move to `Inbox/Archive` and are never deleted |
| `Projects/` | how to run and test each project, and its pitfalls |
| `Decisions/` | what you decided, and why |
| `Daily/` | a summary of the day, when you ask to wrap up |
| `Preferences.md` | how you like to work; only you change it |

What to expect:

- **Only you start workers.** Start is the only thing in the Inbox that opens them, at most 6 at a time.
  Every worker, and the coordinator itself, uses your plan or API credit.
- **You still approve things.** Claude Code asks you in the terminal before the coordinator reads a
  project or runs most commands, and the coordinator shows "Needs you" until you answer. The Inbox never answers
  those prompts for you. Workers follow your own settings for their agent.
- **Its limits are a guard rail, not a wall.** Commands that open, close or type into terminals are
  refused, and so are deleting or moving notes and edits to `Preferences.md`. The rules match how a command is written, so an unusual
  spelling may only be stopped by the permission prompt. Read what it asks before you allow it.
- **Messages are not lost.** Each is saved in `Inbox/Reports`, and the coordinator is told to look. If it is
  waiting for you, it is told again once it is free; if it is closed, the Inbox says that messages wait.
- Notes are plain Markdown in your vault. If the vault syncs somewhere, so do they. The coordinator is
  told never to write passwords or keys in them.

Uninstalling leaves the `AI Harness` folder as it is; Herdr's `shared.json` keeps its path.

## GitHub

The two GitHub pages need the [`gh`](https://cli.github.com) command, signed in with `gh auth login`.

- The pages only read. They load every 5 minutes, at most 50 entries per list, and say how old they are.
- Titles and texts stay in memory. They are not written to disk, and the coordinator gets only the repository,
  the number, the link and your own words, because anyone can write a title.
- A button asks the coordinator, which writes a plan. Nothing starts before you press Start.
- **Nothing should be posted, pushed or merged before you answer a card, but that is an instruction and not a lock.**
  Workers use your own access to GitHub. If you want a lock, protect your branches on GitHub.
- The coordinator finds a project's folder by the line `Repository: owner/name` in its note. It asks you the first time.
- Links in cards and issues are shown as addresses to copy.

## Good to know

- **Finished** and **Activity** count only while this layout is open, because Herdr keeps no
  history. They store daily totals for the last 14 days with activity, never names or terminal text. Uninstalling
  leaves those totals in Herdr's `shared.json`.
- The task is the terminal's title, which agents such as Claude Code keep up to date. The commit
  is the latest one in the agent's folder, whoever made it, read with `git log` every 15 seconds.
- An agent appears once its program reports a status. Until then it is listed as a plain terminal.
- On the Board the keyboard belongs to the terminal card. To open a plain shell from there,
  click it in the sidebar; choosing it with a key has no effect until you are on Work.
- Activity is hidden when the window is narrow, to leave room for the terminal.
- Made and tested on macOS. On Linux and Windows the layout does not draw window buttons yet.

## Develop

`node --test` runs the tests (Node 20 or later, no dependencies). `mods/modern-bento/model.js`
holds the logic; the other files draw. After installing, check the mod with
`herdr-app check ~/.config/herdr-app/mods/modern-bento`.

Next: Slack and Jira, then cost and statistics. The designs
are in `docs/superpowers/specs`.

## Licences

Plus Jakarta Sans is under the SIL Open Font License; see `mods/modern-bento/fonts/OFL.txt`.
