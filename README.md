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
| ![The Board in light pages, then dark pages, Statistics in dark pages, and back to light](docs/images/dark-mode.gif) | ![The Board, then Appearance opened over it: Main, Second and Links chosen in turn with the example following, the Sounds chime.mp3 and bell.mp3, a worker photo removed and a new one added at the end of the row, Save, and the Board in the new colours and photos](docs/images/appearance.gif) |

**Git panel** (the round Git button beside Changes on Work, one repository per worker): the graph, a commit's files, a file's + and − changes, Branches, Stashes and Push with a question; and a recording of them below.

![The Git panel recording: graph and a commit's files, receipt and styles changes with next and wide, another worker's repository, Branches, Stash changes and Pop](docs/images/git-panel.gif)

| Git panel | A file's changes, wider |
| --- | --- |
| ![The Git panel: head card with the branch, tabs, graph with lanes and labels, and a commit's detail and changed files](docs/images/git-panel.png) | ![A file's changes in the wide panel: removed and added lines with signs, green and red grounds, and changed words marked stronger](docs/images/git-panel-diff.png) |

All names, tickets and numbers in these pictures and recordings are made up.

### Avatars

C.A.T, the coordinator, has its own avatar. Every worker gets one of the ten others and keeps it; the small mark on it shows which program runs. In Appearance you can use your own worker photos instead; they are copied into the app's folder and shown in the sidebar and on the Board.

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
- **Appearance** (the palette button beside the moon): three parts. **Colours** sets the pages' Main, Second and Links colours with a live example; **Sounds** chooses Herdr's Needs you and Done sounds from your MP3 files (Play, Choose file…, Original; a setting for all of Herdr); **Worker photos** keeps the ten originals or your own square JPG or PNG pictures, up to 30, with **+** to add, **Remove photo N** (click or keyboard) and Back to the original photos. **Save** applies colours, sounds and photos at once; Cancel changes nothing. Your chosen files are copied into the app's folder, so your own file may move or go. The [guide](docs/guide.md) has the details and limits.
- **Git panel** (the round Git button beside Changes, on Work — one repository per worker; C.A.T, an agent or a plain shell): it follows the focused worker's folder and each worker keeps its own place. **Graph** with lanes, branch and tag labels and the uncommitted row; **detail** of a commit or the uncommitted changes with its files; **a file's changes** with old and new line numbers, + and − lines on green and red grounds, stronger marks on changed words, wrapping or sideways scrolling, previous/next and a wider panel. **Branches** with search, last commit, ahead/behind and Switch; **Stashes** with each stash's files and changes, Stash changes (untracked optional) and Pop; **Fetch** and **Pull**; **Push** with a question first, naming the remote, both branches and the commits (Pull — like Switch, Stash changes and Pop — asks first only when a worker is working in that repository). Reading runs none of the repository's scripts. Writing runs your own hooks, filters and signing, never asks for a sign-in, reads the state again before each action, asks first when a worker is working in that repository, and stops at a generous time limit with an honest report of what is left. **What it does not do:** commits are made in Changes; there is no discard, delete, force, merge or rebase in the panel — use the terminal or ask a worker. The [guide](docs/guide.md) has the details.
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
