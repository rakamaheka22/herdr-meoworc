# Modern Bento for Herdr

A layout for the [Herdr](https://herdr.dev) app for running many coding agents from
one window: workers in a dark sidebar, a Board of live cards, and a full-size terminal
for whichever one you open.

![Drawing of the Board](layouts/modern-bento.svg)

- **Sidebar:** every space, tab and helper agent, with its status, task, latest commit and the
  time since its status changed. There are no tabs along the top and
  no close buttons; right-click a worker for Rename, Close and the rest.
  Every worker has one of five avatars and keeps it; the small mark on it is its program. C.A.T has its own.
- **Board:** how many of all agents work now and a list of every worker (most urgent first), your Jira tickets in the running sprint, your open pull
  requests with their labels and whether they are approved, and the focused agent's live terminal. A wide window also shows activity through the day.
- **Statistics:** what the coding agents used and cost each day, how full their limits are, plans to do and done,
  what reached the Inbox, and the most active workers, repos and skills.
- **Inbox:** plans to start, questions to answer and finished work from C.A.T. Also Jira tickets that are
  new for you, Slack messages that wait for your answer, and drafts to send with one press.
- **Pull requests and Issues:** what waits for you on GitHub and in Jira, the most urgent first. A pull request shows its
  description and commits; **Review** opens its changed files on GitHub.
- **Tasks:** all work under Queued, Working, Needs you or Done. Choose a worker to see its repository, branch, session and
  last conversation, and to write to it or to C.A.T about it.
- **Preview:** the globe at the top right opens a web page beside any page, such as the app a worker builds. Type `3000` for `localhost:3000`, or choose
  a server that runs in a worker's folder. Click, scroll and type in it as in a browser.
- **Work:** the worker's terminal and splits, with Files and Changes beside them.

## Install

```sh
sh install.sh
herdr-app do layout.switch '{"name":"modern-bento"}'
```

This copies one layout, one mod and a folder for the preview's pictures into `~/.config/herdr-app` (or `HERDR_APP_HOME`). Your
other layouts, keys and settings are not touched. To go back, run the same command
with `"main"`, or press `cmd-shift-l` (`ctrl-shift-l` on Linux and Windows) for the next layout.
`ctrl-alt-shift-escape` always returns to Herdr's own layout.

Run `install.sh` again to update. It replaces the installed copy, so make changes here
rather than there. After an update, close the terminal of C.A.T and open it again: it reads its rules when it starts. To remove it, switch to another layout and run `sh install.sh --uninstall`.

## C.A.T

C.A.T, the coordinator, is a Claude Code session you give goals to. It writes a plan into the Inbox;
you press Start, and one worker opens for each project in the plan. Workers use OpenCode
unless you ask for another agent, such as Claude Code, Codex or Antigravity: any agent that Herdr knows and
that is installed works, and one plan can mix them. Workers report back to it, and it
puts what only you can decide into the Inbox. The coordinator itself needs
Claude Code, installed and signed in.

Open **Inbox** and choose your Obsidian vault, or any folder. This creates one folder in it, `AI Harness`:

| Path | Holds |
| --- | --- |
| `Inbox/` | open cards; answered ones move to `Inbox/Archive` and are never deleted |
| `Inbox/Summaries/` | summaries of tickets and threads you asked for |
| `Investigations/` | reports of RCA Agent |
| `Projects/` | how to run and test each project, and its pitfalls |
| `Decisions/` | what you decided, and why |
| `Daily/` | a summary of the day, when you ask to wrap up |
| `Preferences.md` | how you like to work; only you change it |

What to expect:

- **Only you start workers.** They open when you press Start on a plan, at most 6 at a time. Investigate is the one
  button that also approves its worker in advance.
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

In the Inbox, Pull requests and Issues you choose from a list and read on the right; in a narrow window they take turns. Texts are shown as
Markdown. HTML in them is turned into Markdown, and pictures become links, because loading one would tell its server that you looked. Only links to GitHub,
your Jira site and Slack can be pressed. Links are purple on light purple; their colour is the layout's `accent`.

- **Below an item** is what was said before: the Slack thread, the newest 20 Jira comments, or what that worker reported in the last 7 days. It
  loads when you open the item.
- **Summarize** asks C.A.T for a short summary of a ticket or thread with up to three decisions to press. It costs one request each time you
  press it, never by itself, and is kept in `Inbox/Summaries`. When the item changed since, it offers to do it again.
- **Investigate**, on a ticket, thread or issue, looks for the root cause. You choose where the result goes, an HTML report or a Confluence page. C.A.T
  finds the project's folder, and one worker named **RCA Agent** then starts there by itself. It gets fixed instructions from this app, not from the ticket:
  find the cause, back it with evidence, change nothing. Those are instructions and not a lock, as it runs with your agent's own permissions. If it cannot start,
  its plan stays in the Inbox with the reason. The result comes as a card with **Open report**. For Confluence the card also has **Create page**: nothing is
  published before you press it.
- What you write under a ticket or thread goes to C.A.T, not to Jira or Slack.

**Progress.** Workers opened from a plan are asked to say how many of their steps are done, and their row in the sidebar and their card in Tasks
show it, such as 3/7 · 43%. A task given to a sub-agent counts as a step. It is the worker's own count, not a measurement. Agents you open yourself show none, as they are not asked.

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

## Jira and Slack

Both are optional, and both use what you already have. They need `python3`. Herdr reads your settings each time and never changes
or copies them; the tokens are not printed, stored or put in a command line.

**Jira** uses the [`mcp-atlassian`](https://github.com/sooperset/mcp-atlassian) server from your OpenCode settings,
`~/.config/opencode/opencode.json`:

```json
{ "mcp": { "atlassian": { "type": "local", "command": ["uvx", "mcp-atlassian"],
  "environment": { "JIRA_URL": "https://your-site.atlassian.net", "JIRA_USERNAME": "you@example.com", "JIRA_API_TOKEN": "…" } } } }
```

Confluence pages are made with the same server and account. On Atlassian Cloud nothing more is needed; elsewhere add `CONFLUENCE_URL`,
`CONFLUENCE_USERNAME` and `CONFLUENCE_API_TOKEN` there.

**Slack** uses a folder `~/.config/slack-watch` with a user token in `.env` (`SLACK_USER_TOKEN=xoxp-…`) and a `config.json`:

```json
{ "user": { "id": "U0123ABCD" }, "channelSource": "config", "channels": [{ "id": "C0123ABCD", "name": "web" }],
  "watch": { "keywords": ["bug"], "mentionGroups": ["frontend"] },
  "routing": [{ "keywords": ["checkout"], "repo": "~/code/shop" }], "defaultRepo": "~/code/web",
  "persona": "~/notes/how-i-write.md", "delivery": { "onlyChannelId": "D0123ABCD" } }
```

Only `user` is required. The token needs `search:read` and the `history` and `read` permissions of the channels you want;
`usergroups:read` for groups, `users:read` for names, and `chat:write` to send. If this is a work Slack, check that its rules allow this.

- The lists load every 5 minutes. **Slack** holds messages of the last 7 days that mention you, until you write there, react, or press Done.
  **Watched** holds messages in your channels that match a keyword or group and had no reply for an hour. It is a simple word rule.
- Texts stay in memory. Herdr's `shared.json` gets ids, statuses and times only. When you press a button, that one ticket or thread
  is saved in Herdr's `data/modern-bento/picked` for the agents, and removed after 7 days. Plans and drafts in your vault may repeat parts of it.
- **Nothing is posted until you press Send**, and then only the text on the card, once. If the connection drops halfway, the card
  says that it is not certain. In Slack, only the channel in `onlyChannelId` can be sent to; for any other you copy the text.
- Agents are told not to post by themselves. **That is an instruction and not a lock:** a worker runs as you, may have Atlassian tools of its own, and
  could read the same settings.
- For a ticket, the coordinator finds the folder by the line `Jira: ABC` in the project's note. It asks you the first time.

## Tasks: the last conversation

The panel shows the newest 20 messages between you and a worker, newest first, without tool calls and thinking. They are read from what Claude Code, Codex and
OpenCode keep on this computer, for the open panel only, and are not saved or sent. The session is found by its folder and its
terminal's title. When that does not fit exactly one session, or for other agents and other machines, the panel says so and shows none.

A worker that waits for your permission is answered in its own terminal; you can still write to C.A.T about it.

## Preview

The page runs in a hidden Chrome, Chromium, Brave or Edge, which you need to have, and the panel shows pictures of it. So it is a moment behind, and
file pickers, downloads and the browser's own tools are missing: the arrow opens the page in your real browser.

- The hidden browser has a profile of its own in `data/modern-bento/browser`: it knows none of your logins, and keeps those you make in the preview.
  Uninstalling deletes it. It ends two minutes after you close the panel.
- It can be controlled from this computer only, on a random port, by programs that run as you.
- The address you typed is kept in Herdr's `shared.json`; pages you go to from there are not. The pictures are deleted when the browser ends.
- What a page wants to open in a new window opens in the panel. Its messages show above the page, and its questions are answered with no.

The preview is adapted from [Over9k](https://github.com/herunan/herdr-over9k) (MIT, see `mods/modern-bento/LICENSE-over9k.txt`).

## Statistics: tokens and cost

The numbers come from what OpenCode, Codex and Claude Code record on this computer. Nothing is fetched or sent.

- **New tokens** are input that was not cached, input written to the cache, and output with thinking. **Cached** is input
  read again from the cache, which costs much less.
- **est.** marks a cost worked out from public API prices. OpenCode records its own cost and that is used. If you pay by
  subscription, your bill is different. Some calls that Claude Code makes in the background are not in its records, so its
  number can be some percent low.
- **Prices** are in `mods/modern-bento/prices.json`, checked on 30 December 2026. A model without a price counts its tokens, and
  the page names it. To add or change prices, for a million tokens in dollars, write `~/.config/herdr-app/modern-bento-prices.json`:

  ```json
  { "some-model": { "input": 1, "cached": 0.1, "output": 4, "fast": 2 } }
  ```

  `fast` is how many times more a request costs in fast (priority) mode; without it such requests cost the same. `long` can hold the
  prices for long prompts, written like the outer ones. For a model that has a price already, what you leave out stays as it was.

- **Usage limits** are what Claude Code and Codex saved last, with the time. They can be older than what the agent shows itself.
- **To do and done** counts plans that reached the Inbox, and plans whose workers all reported that they are finished. Plans
  from before this version have no "done". Slack mentions count on the day they were written, Jira news on the day it was first seen.
- **A worker's own cost**, in the Tasks panel, shows only when its terminal's title matches exactly one session.
- Other agents, such as Antigravity, keep no records that can be read here. The page says so while one runs.
- Totals of the last 90 days are kept in `~/.config/herdr-app/data/modern-bento/usage`: session ids, folders, models, skill names, days and
  counts, never titles, messages or logins. You can delete that folder at any time, and uninstalling
  deletes it too. It is then counted again from what the agents still have, so sessions they deleted are lost from the numbers.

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

The designs are in `docs/superpowers/specs`.

## Licences

Plus Jakarta Sans is under the SIL Open Font License; see `mods/modern-bento/fonts/OFL.txt`.
