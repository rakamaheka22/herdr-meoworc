<p align="center"><img src="docs/images/banner.png" alt="meoworc. All your coding agents in one calm window" width="800"></p>

<p align="center">
  A layout for the <a href="https://herdr.dev">Herdr</a> app for running many coding agents at once.<br>
  <a href="#preview">Preview</a> · <a href="#main-features">Features</a> · <a href="#prerequisites">Prerequisites</a> · <a href="#installation">Installation</a> · <a href="docs/guide.md">Guide</a> · <a href="#contributing">Contributing</a>
</p>

## Preview

**Board:** who works, who needs you, your sprint, your pull requests and the live terminal.

![The Board page](docs/images/board.png)

| Statistics | Inbox |
| --- | --- |
| ![The Statistics page](docs/images/statistics.png) | ![The Inbox page](docs/images/inbox.png) |
| **Tasks** | **Pull requests** |
| ![The Tasks page](docs/images/tasks.png) | ![The Pull requests page](docs/images/pull-requests.png) |

All names, tickets and numbers in these pictures are made up.

### Avatars

C.A.T, the coordinator, has its own avatar. Every worker gets one of the five others and keeps it; the small mark on it shows which program runs.

![The six avatars: C.A.T and five workers](docs/images/avatars.png)

## Main features

- **Sidebar:** every space, worker and helper agent with its status, task, time and progress, such as `3/7 · 43%`.
- **Board:** all agents with the most urgent first, your Jira tickets in the running sprint, your open pull requests, and the focused agent's terminal.
- **C.A.T, the coordinator:** give it a goal, get a plan, press Start. One worker opens for each project, with OpenCode, Claude Code, Codex, Antigravity or another agent that Herdr knows.
- **Inbox:** plans to start, questions to answer and finished work, together with new Jira tickets and Slack messages that wait for you.
- **Investigate:** one worker, RCA Agent, looks for the root cause of a ticket, thread or issue and reports as HTML or as a Confluence page.
- **Tasks:** all work under Queued, Working, Needs you and Done, with each worker's branch and last conversation.
- **Pull requests and Issues:** what waits for you on GitHub and in Jira, with descriptions and commits.
- **Statistics:** tokens and cost per agent and day, usage limits, and the most active repos and skills.
- **Browser preview:** a web page beside any page, such as the app a worker is building.

Nothing is posted to Jira, Slack or Confluence before you press the button for it. What the agents themselves may do follows your own settings for them; the [guide](docs/guide.md) says where a rule is only an instruction.

## Prerequisites

| Tool | Needed for |
| --- | --- |
| [Herdr](https://herdr.dev) desktop app, opened once | everything |
| `git` | cloning this repository, and the commits and branches of workers |
| [Claude Code](https://claude.com/claude-code), signed in | C.A.T |
| OpenCode, Codex or Antigravity | optional: workers that use them. OpenCode is the default for plans |
| [`gh`](https://cli.github.com), signed in with `gh auth login` | optional: Pull requests, and Issues from GitHub |
| `python3` | optional: Statistics, conversations, Jira and Slack |
| [`uv`](https://docs.astral.sh/uv/) and [`mcp-atlassian`](https://github.com/sooperset/mcp-atlassian) in your OpenCode settings | optional: Jira and Confluence |
| A Slack user token | optional: Slack |
| Chrome, Chromium, Brave or Edge | optional: the browser preview |
| An Obsidian vault, or any folder | C.A.T's notes and the Inbox |

Made and tested on macOS. It may work on Linux and Windows, but the layout does not draw window buttons there yet.

## Installation

```sh
git clone https://github.com/rakamaheka22/herdr-meoworc.git
cd herdr-meoworc
sh install.sh
herdr-app do layout.switch '{"name":"meoworc"}'
```

Then set up what you want to use:

1. **C.A.T:** open **Inbox** and choose your vault or a folder. One folder, `AI Harness`, is made in it.
2. **GitHub:** run `gh auth login`.
3. **Jira and Slack:** see [Jira and Slack](docs/guide.md#jira-and-slack) in the guide.

The installer copies one layout, one mod and a folder for the preview's pictures into `~/.config/herdr-app` (or `HERDR_APP_HOME`). Your other layouts, keys and settings are not touched.

**Go back** to another layout with the same command and `"main"`, or press `cmd-shift-l` (`ctrl-shift-l` on Linux and Windows). `ctrl-alt-shift-escape` always returns to Herdr's own layout.

**Update** with `git pull`, then `sh install.sh`. It replaces the installed copy. Close C.A.T's terminal and open it again, because it reads its rules when it starts.

**Coming from `modern-bento`,** the earlier name? Run `sh install.sh`, show the new layout with the command above, then run `sh install.sh` once more to remove the old one. Your settings, notes and statistics come along.

**Uninstall:** switch to another layout, then run `sh install.sh --uninstall`. Your notes stay.

## Guide

[docs/guide.md](docs/guide.md) explains each page, what is read and stored, and the limits. Changes are in the [changelog](CHANGELOG.md).

## Contributing

Bug reports and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) says how to run the tests, try a change and what never to put in the repository.

## Licence

[MIT](LICENSE). Two parts have their own:

- Plus Jakarta Sans: SIL Open Font License, in `mods/meoworc/fonts/OFL.txt`.
- The browser preview is adapted from [Over9k](https://github.com/herunan/herdr-over9k): MIT, in `mods/meoworc/LICENSE-over9k.txt`.
