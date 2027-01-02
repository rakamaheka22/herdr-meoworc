<p align="center"><img src="docs/images/banner.png" alt="meoworc. All your coding agents in one calm window" width="800"></p>

<p align="center">
  A layout for the <a href="https://herdr.dev">Herdr</a> app for running many coding agents at once.<br>
  <a href="#preview">Preview</a> · <a href="#main-features">Features</a> · <a href="#prerequisites">Prerequisites</a> · <a href="#installation">Installation</a> · <a href="docs/guide.md">Guide</a> · <a href="#contributing">Contributing</a>
</p>

## Preview

**Board:** who works, who needs you, what waits in your Inbox, your pull requests and the live terminal.

![The Board page](docs/images/board.png)

| Statistics | Inbox |
| --- | --- |
| ![The Statistics page](docs/images/statistics.png) | ![The Inbox page](docs/images/inbox.png) |
| **Tasks** | **Pull requests** |
| ![The Tasks page](docs/images/tasks.png) | ![The Pull requests page](docs/images/pull-requests.png) |

**The sidebar:** every worker with its status, task, time, progress and the new tokens it used; spaces fold; New worker and New space at the bottom.

<p align="center"><img src="docs/images/sidebar.png" alt="The sidebar: C.A.T and three workers, each with its photo, status, task, progress and tokens" width="300"></p>

**Dark pages** (the moon button) and **Appearance** (three own colours, Herdr's attention sounds and the worker photos):

| Dark pages | Appearance |
| --- | --- |
| ![The Board in light pages, then dark pages, Statistics in dark pages, and back to light](docs/images/dark-mode.gif) | ![The Appearance dialog: a Main swatch chosen and the example following, the Sounds files, the Worker photos row, and the page in the new colours](docs/images/appearance.gif) |

**Git panel** (the round Git button beside Changes on Work): the repository's graph and a commit's changed files, and one file's changes with its hunks and word marks, wider at the press of a button.

| Git panel | A file's changes, wider |
| --- | --- |
| ![The Git panel: head card with the branch, tabs, graph with lanes and labels, and a commit's detail and changed files](docs/images/git-panel.png) | ![A file's changes in the wide panel: removed and added lines with signs, green and red grounds, and changed words marked stronger](docs/images/git-panel-diff.png) |

All names, tickets and numbers in these pictures and recordings are made up.

### Avatars

C.A.T, the coordinator, has its own avatar. Every worker gets one of the ten others and keeps it; the small mark on it shows which program runs.

![The eleven avatars: C.A.T and ten workers](docs/images/avatars.png)

## Main features

- **Sidebar:** every space, worker and helper agent with its photo, status, task, time and progress, such as `3/7 · 43%`. Each worker's row shows the new tokens of the whole session in that terminal as a small number, such as `820`, `12K` or `3.4M`; hover it, or let your screen reader read it, for the words with the cached tokens. Spaces fold shut with `-` or by pressing their heading and open with `+`; **New worker** and **New space** sit at the bottom.
- **Board:** all agents with the most urgent first, your Jira sprint or, with Jira off, what waits in the Inbox and the pull requests that ask for your review, your own open pull requests, and the focused agent's terminal.
- **C.A.T, the coordinator:** give it a goal, get a plan, press Start. One worker opens for each project, with OpenCode, Claude Code, Codex, Antigravity or another agent that Herdr knows.
- **Inbox:** plans to start, questions to answer and finished work, together with new Jira tickets and Slack messages that wait for you.
- **Investigate:** one worker, RCA Agent, looks for the root cause of a ticket, thread or issue and reports as HTML or as a Confluence page.
- **Tasks:** all work under Queued, Working, Needs you and Done, with each worker's branch, progress and last conversation.
- **Pull requests and Issues:** what waits for you on GitHub and in Jira, with descriptions and commits.
- **Statistics:** tokens and cost per agent and day, usage limits, and the most active repos and skills. Its numbers count what was used in the chosen time (Today, 7 days or 30 days), and C.A.T's row there is all its sessions together; a sidebar row shows the whole session in that terminal, while the records loaded reach back 31 days.
- **Dark pages:** the moon button beside the logo turns the pages dark; press it again for light. The sidebar, terminals and Herdr's own menus keep their colours.
- **Appearance** (the palette button beside the moon): own **Main** and **Second** colours for the pages and a **Links** colour for link buttons and badges, shown live in a small example; Herdr's own attention sounds (**Needs you**, **Done**) chosen from your MP3 files with Play, Choose file… and Original; and **Worker photos**: the ten of today or your own JPG or PNG files (square, 128 to 1024 px, at most 500 KB), removed with a click or the keyboard and restored with Back to the original photos. Sounds are a setting of all of Herdr; the chosen files are copied into the app's folder, so your own file may move or go.
- **Git panel** (the round Git button beside Changes, on Work, whenever a worker's terminal is open — C.A.T, an agent or a plain shell): the repository and branch of that worker's folder (the focused pane in a split; Herdr's live folder of the pane), named in its head ("web-shop · main", "Checkout's folder"). Each worker keeps its own place (tab, chosen commit, file, scroll) while the app runs; two workers in one folder share the scan, not the place. A two-line head card, tabs with counts for Graph, Branches and Stashes (the Branches and Stashes views come in the next step), and a compact graph with lanes, branch and tag labels, a ring at HEAD and a dashed line from the uncommitted ring. A commit's draggable detail card (or the uncommitted changes) shows the message, short id with a copy icon, author and age, with e-mail, full date and parents in a quiet line below, and the changed files; the uncommitted count matches the files listed everywhere (a new folder counts its files; very many say "1,000+") and two worktrees of one repository are told apart by folder or branch in the chooser. Choosing a file shrinks the head to one line (repository · branch) and shows its changes with hunks, old and new line numbers, + and − signs beside green and red grounds, changed words marked stronger, wrapping (a wrap-text button with its on state) or sideways scrolling, chevrons with "1 / 3" for previous and next file, and a wide view (the panel to 760 px and back). Reading runs none of the repository's scripts: filter drivers (Git LFS included) are cleared, a filtered file is explained in words, and a diff over Herdr's 8 MB limit says so instead of showing a cut piece. Writing does the everyday git steps in the panel: **Fetch**, **Pull** (`--ff-only`, with its count) and **Push** (asks first, naming the remote, both branches and the commits; only the branch shown, full refspec, never force, tags or mirror); **Branches** with search, last commit, ahead/behind and **Switch** (a local branch or a remote one as a new tracking branch after saying so; a branch open elsewhere says where; with uncommitted changes git's refusal offers **Stash changes**); **Stashes** with message, branch, age and files, **Stash changes** (message under a visible "Include untracked files" checkbox, ignored files never taken), each stash's files and changes, and **Pop** (by commit id, number looked up again first; conflicts keep the stash and name the files). Writes run one at a time after reading the state again; your own hooks, filters and signing count; your credential helpers are kept and only asking is forbidden; a worker at work in the repo or any of its worktrees is named and asked before switch, pull, stash and pop; after about 10 s a running write says "Still running: …" with the time and the panel stays readable; a time limit is a generous last resort (about 5 min for fetch/push, 10 min for folder changes) and, when reached, Meoworc says honestly that it stopped waiting and that git or its children may still be finishing, reads what is left (lock files named through `git rev-parse --git-path` for known names and every ref, with their paths, the same way here and on another machine; changed files; the stash; the remote after a push) and keeps writes in that repository locked until Check again finds them readable and no lock left and the repository readable — after a timed-out push until the remote has the branch (Check again reads it each time) or Unlock anyway is pressed after reading that it is not known yet; a path that cannot be read is "could not be checked", stays locked with Check again and Unlock anyway and never says "No lock file is left"; unlocking says a hook, filter or SSH may still be running. Stash pop checks the number again right before the drop, reads the dropped id by its form in git's output in any language (restoring a different one at once with its message), and without an id compares the lists, saying another stash may have been dropped and how to find it when the chosen one is still listed. The lock and questions use the repository root git resolves (symlink, subfolder and case spellings are the same repository). Questions and results name the repository and folder; a question clears when the repository, worker, branch or tab changes. Commits stay in the Changes panel.
- **Browser preview:** a web page beside any page, such as the app a worker is building.

Nothing is posted to Jira, Slack or Confluence before you press the button for it. What the agents themselves may do follows your own settings for them; the [guide](docs/guide.md) says where a rule is only an instruction, and how the numbers and settings work.

## Prerequisites

| Tool | Needed for |
| --- | --- |
| [Herdr](https://herdr.dev) desktop app, opened once | everything |
| `git` | cloning this repository, the Git panel, and the commits and branches of workers |
| [Claude Code](https://claude.com/claude-code), signed in | optional: C.A.T's default agent |
| OpenCode, Codex, Antigravity or another agent Herdr knows | optional: C.A.T and workers; choose them in Setup. Only Claude Code enforces C.A.T's limits: in another agent they are only instructions, and it follows your own permission settings |
| [`gh`](https://cli.github.com), signed in with `gh auth login` | optional: Pull requests, and Issues from GitHub |
| `python3` | optional: Statistics, the tokens in the sidebar, conversations, Jira, Slack and your own Appearance sounds (on Windows, Python 3 from [python.org](https://www.python.org/downloads/windows/) or `winget install Python.Python.3`) |
| [`uv`](https://docs.astral.sh/uv/) (`uvx`) and [`mcp-atlassian`](https://github.com/sooperset/mcp-atlassian) | optional: Jira and Confluence (chosen in Setup) |
| A Slack user token | optional: Slack (chosen in Setup) |
| Chrome, Chromium, Brave or Edge | optional: the browser preview |
| An Obsidian vault, or any folder | optional: C.A.T's notes and the Inbox; the default is `~/Meoworc` |

Made and tested on macOS. It may work on Linux, and the layout draws its own window buttons there now.

**Windows (beta)** needs [Git for Windows](https://git-scm.com/download/win), and Python 3 for Statistics, conversations, Jira and Slack. Run the commands below in Git Bash. The automatic tests run on GitHub's Windows runner (Windows Server), not on a Windows 10 or 11 desktop: the mod, its scripts, the installer and the rights of the key files. It has not been tried in a real Herdr window on Windows 10 or 11 yet. Herdr's WSL mode, network folders (`\\server\...`) and Windows on ARM are not supported yet.

## Installation

**The easy way (macOS):** copy this prompt into your coding agent, such as Claude Code, Codex or OpenCode. Herdr must have been opened once first.

```text
Read ~/.config/herdr-app/AGENTS.md, then add this layout: https://github.com/rakamaheka22/herdr-meoworc
```

**Or by hand** (on Windows, in Git Bash):

```sh
git clone https://github.com/rakamaheka22/herdr-meoworc.git
cd herdr-meoworc
sh install.sh
herdr-app do layout.switch '{"name":"meoworc"}'
```

**For agents:** clone the repository into a folder that stays, and install with `sh install.sh` instead of copying the files, because updating and uninstalling only work for a copy that the script made. On Windows, run it in Git for Windows' Git Bash, after installing Git for Windows and, where needed, Python 3. Then run:

```sh
herdr-app check ~/.config/herdr-app/mods/meoworc
herdr-app do layout.switch '{"name":"meoworc"}'
```

Before installing, tell the person what the mod does: it runs programs, reads the records of coding agents, and reaches GitHub, Jira and Slack when they are set up. Never ask for or type tokens: the person enters those in Setup.

**Set up** happens in the app. The setup opens by itself the first time, and again from the **Setup** icon button in the sidebar's footer card:

1. **Folder:** `~/Meoworc` by default, or a new folder in one of your Obsidian vaults or another folder you choose.
2. **Agents:** C.A.T and the workers use any agent that Herdr knows and that is installed. Claude Code keeps today's limits for C.A.T; in another agent those limits are only instructions, and it follows your own permission settings for it.
3. **Jira and Slack:** each No or Yes, with a Test button. With Yes they use OpenCode's Jira entry or `slack-watch` if you already have one, or a key of their own, kept in `~/.config/meoworc` ([Jira and Slack](docs/guide.md#jira-and-slack)).

After the first setup the dialog shows the first steps with C.A.T, and you can send C.A.T your first goal from there.

**GitHub** pages need `gh auth login`, once.

The installer copies one layout, one mod and a folder for the preview's pictures into `~/.config/herdr-app` (or `HERDR_APP_HOME`). Your other layouts, keys and settings are not touched.

**Go back** to another layout with the same command and `"main"`, or press `cmd-shift-l` (`ctrl-shift-l` on Linux and Windows). `ctrl-alt-shift-escape` always returns to Herdr's own layout.

**Update** with `git pull`, then `sh install.sh`. It replaces the installed copy. Close C.A.T's terminal and open it again, because it reads its rules when it starts.

**Coming from `modern-bento`,** the earlier name? Run `sh install.sh`, show the new layout with the command above, then run `sh install.sh` once more to remove the old one. Your settings, notes and statistics come along.

**Uninstall:** switch to another layout, then run `sh install.sh --uninstall`. Your notes stay. The saved Jira and Slack keys in `~/.config/meoworc` go too, unless `HERDR_APP_HOME` is another folder than the default; then it says where they were left.

## Guide

[docs/guide.md](docs/guide.md) explains each page, what is read and stored, and the limits. Changes are in the [changelog](CHANGELOG.md).

## Contributing

Bug reports and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) says how to run the tests, try a change and what never to put in the repository.

## Licence

[MIT](LICENSE). Two parts have their own:

- Plus Jakarta Sans: SIL Open Font License, in `mods/meoworc/fonts/OFL.txt`.
- The browser preview is adapted from [Over9k](https://github.com/herunan/herdr-over9k): MIT, in `mods/meoworc/LICENSE-over9k.txt`.
