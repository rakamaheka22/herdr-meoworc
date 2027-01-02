# Guide

How each part of Meoworc works, what it reads, and what it never does. For the setup see the [README](../README.md).

## C.A.T

C.A.T, the coordinator, runs in the agent you choose in Setup: Claude Code by default, or another agent
that Herdr knows and that is installed. It writes a plan into the Inbox; you press Start, and one worker
opens for each project in the plan. Workers use OpenCode by default unless you ask for another agent, such
as Claude Code, Codex or Antigravity: any agent that Herdr knows and that is installed works, and one plan
can mix them. Workers report back to it, and it puts what only you can decide into the Inbox.

The setup opens by itself the first time, and again from the **Setup** icon button in the footer card of the sidebar. It asks where the notes
go: `~/Meoworc` unless you pick a vault or another folder. (Earlier versions used a vault and `AI Harness`;
a folder that is already set up is shown as the current one and is never moved or renamed.) The folder holds:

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
- **Its limits are a guard rail, not a wall, and only Claude Code enforces them.** Commands that open, close or
  type into terminals are refused, and so are deleting or moving notes, edits to `Preferences.md` and reading the
  key files in `~/.config/meoworc`. The rules match how a command is written, so an unusual spelling may only be
  stopped by the permission prompt. In another agent those rules are only instructions in its prompt, and it follows
  your own permission settings for it. Read what it asks before you allow it.
- **Messages are not lost.** Each is saved in `Inbox/Reports`, and the coordinator is told to look. If it is
  waiting for you, it is told again once it is free; if it is closed, the Inbox says that messages wait.
- Notes are plain Markdown in your vault. If the vault syncs somewhere, so do they. The coordinator is
  told never to write passwords or keys in them.

In the Inbox, Pull requests and Issues you choose from a list and read on the right; in a narrow window they take turns. Texts are shown as
Markdown. HTML in them is turned into Markdown, and pictures become links, because loading one would tell its server that you looked. Only links to GitHub,
your Jira site and Slack can be pressed. Links inside messages keep the colour they had in 1.2.0: the layout's
`accent` (purple) on the light purple highlight (`#ECE9FD`) in light and in dark pages alike (4.72:1; the accent
cannot change, so the highlight does not go dark with the pages either). An own **Links** colour does not reach
them; it colours links drawn as buttons and badges: link badges (on pull requests, tickets and details), Setup's
links and the example in the Appearance dialog.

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

Uninstalling leaves the notes folder as it is; Herdr's `shared.json` keeps its path. The saved Jira and Slack keys go
with the default `HERDR_APP_HOME`; with another one, the uninstaller says where they were left.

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

Both are optional and are switched on in Setup with No or Yes; each has a Test button. They need `python3`, and Jira
also needs `uvx` (`uv`).

**Where the keys are kept.** A key of its own is kept in `~/.config/meoworc` (`XDG_CONFIG_HOME` is respected):
`jira.json` holds `{ "url", "username", "token" }`, and `slack.json` is `slack-watch`'s config with `"token"` added.
The folder can be read only by you (0700) and so can the files (0600); on Windows they get rights for you only
(with SYSTEM and Administrators, as Windows expects) with `icacls`, and the rights are read back: when they cannot be
confirmed, the file is removed and its rights are said. **They are plain text**, like the other
settings on this computer: programs running as you can read them. A key is never put in a command line, printed in an
output, error or notice, or written to Herdr's `shared.json` or your notes. On Test or Finish, it is written to a draft
file beside the saved one; No, Cancel, closing the dialog, quitting or reloading removes it, and at the next start
leftover drafts older than five minutes are removed too (never a saved key).

**Existing settings still work.** Without a key of its own, Meoworc reads what you already have, as before, and never
changes or copies it. Setup shows such a source as "Connected through your OpenCode settings" or "Connected through
slack-watch"; **Use a key of its own instead** stops using it (for Slack, its channels, routing and the one channel
that may be sent to stay behind).

**Jira** uses the [`mcp-atlassian`](https://github.com/sooperset/mcp-atlassian) server through `uvx`, with your own key
file or the entry in `~/.config/opencode/opencode.json`:

```json
{ "mcp": { "atlassian": { "type": "local", "command": ["uvx", "mcp-atlassian"],
  "environment": { "JIRA_URL": "https://your-site.atlassian.net", "JIRA_USERNAME": "you@example.com", "JIRA_API_TOKEN": "…" } } } }
```

Confluence pages are made with the same account. On Atlassian Cloud nothing more is needed; elsewhere add
`CONFLUENCE_URL`, `CONFLUENCE_USERNAME` and `CONFLUENCE_API_TOKEN` there. Jira's Test asks the site who the key belongs
to, and starts no helper.

**Slack** uses a user token (`xoxp-…`). With a key of its own, `slack.json` holds the token and the same options as
`slack-watch`'s `config.json`; without one, Meoworc reads `~/.config/slack-watch` (`.env`'s `SLACK_USER_TOKEN` and
`config.json`) as before:

```json
{ "token": "xoxp-…", "user": { "id": "U0123ABCD" }, "channelSource": "config", "channels": [{ "id": "C0123ABCD", "name": "web" }],
  "watch": { "keywords": ["bug"], "mentionGroups": ["frontend"] },
  "routing": [{ "keywords": ["checkout"], "repo": "~/code/shop" }], "defaultRepo": "~/code/web",
  "persona": "~/notes/how-i-write.md", "delivery": { "onlyChannelId": "D0123ABCD" } }
```

Only the token is needed in `slack.json`; `user.id` may be missing, and then Slack's `auth.test` says whose key it is.
The optional parts are set in the file: `channelSource` (`"starred"` by default, or `"config"` with the channels list),
`watch.keywords` and `watch.mentionGroups` (the Watched filter needs one of them), `routing` and `defaultRepo`,
`persona`, and `delivery.onlyChannelId`, the one channel a reply may be sent to. Sending stays closed without it; for
any other channel the reply is copied. The token needs `search:read` and the `history` and `read` permissions of the
channels you want; `usergroups:read` for groups, `users:read` for names, and `chat:write` to send. If this is a work
Slack, check that its rules allow this.

- The lists load every 5 minutes. **Slack** holds messages of the last 7 days that mention you, until you write there, react, or press Done.
  **Watched** holds messages in your channels that match a keyword or group and had no reply for an hour. It is a simple word rule.
- Texts stay in memory. Herdr's `shared.json` gets ids, statuses and times only. When you press a button, that one ticket or thread
  is saved in Herdr's `data/meoworc/picked` for the agents, and removed after 7 days. Plans and drafts in your vault may repeat parts of it.
- **Nothing is posted until you press Send**, and then only the text on the card, once. If the connection drops halfway, the card
  says that it is not certain. In Slack, only the channel in `onlyChannelId` can be sent to; for any other you copy the text.
- Agents are told not to post by themselves. **That is an instruction and not a lock:** a worker runs as you, may have Atlassian tools of its own, and
  could read the same keys or settings.
- For a ticket, the coordinator finds the folder by the line `Jira: ABC` in the project's note. It asks you the first time.

**When one is off.** Jira off hides the Sprint card on the Board (the Inbox and reviews card takes its place) and the Jira filter in the Inbox, the Jira side of Issues
and the Confluence page under Investigate; Slack off hides the Slack and Watched filters in the Inbox. With both off,
To send hides too unless an unanswered comment or reply card is in the Inbox. Their loads stop, and a list loaded before does not count in
badges or notices. Cards already in the Inbox stay, say that the service is off, and cannot be sent. Turning one on
shows everything again without a restart. No keeps the saved key, so Yes works again later; **Remove** in Setup deletes
it. Uninstalling removes these files too with the default `HERDR_APP_HOME`, and says where they are otherwise.

With No chosen, each step can open a new public issue on GitHub with what you use instead, followed by the version
of Meoworc and your system; nothing is sent until you submit it there, and what you write is kept only in the dialog.

## Tasks: the last conversation

The panel shows the newest 20 messages between you and a worker, newest first, without tool calls and thinking. They are read from what Claude Code, Codex and
OpenCode keep on this computer, for the open panel only, and are not saved or sent. The session is found by its folder and its
terminal's title. When that does not fit exactly one session, or for other agents and other machines, the panel says so and shows none.

A worker that waits for your permission is answered in its own terminal; you can still write to C.A.T about it.

## Preview

The page runs in a hidden Chrome, Chromium, Brave or Edge, which you need to have, and the panel shows pictures of it. So it is a moment behind, and
file pickers, downloads and the browser's own tools are missing: the arrow opens the page in your real browser.

- The hidden browser has a profile of its own in `data/meoworc/browser`: it knows none of your logins, and keeps those you make in the preview.
  Uninstalling deletes it. It ends two minutes after you close the panel.
- It can be controlled from this computer only, on a random port, by programs that run as you.
- The address you typed is kept in Herdr's `shared.json`; pages you go to from there are not. The pictures are deleted when the browser ends.
- What a page wants to open in a new window opens in the panel. Its messages show above the page, and its questions are answered with no.

The preview is adapted from [Over9k](https://github.com/herunan/herdr-over9k) (MIT, see `mods/meoworc/LICENSE-over9k.txt`).

## Git panel

The round **Git** button beside Changes in the top bar of Work opens the third block of the side panel, 368 px wide
(the layout allows up to 900 px, and dragging its edge stays free). The button shows whenever a worker's terminal is
open on Work — C.A.T, any agent, or a plain shell. The panel shows the repository of **that** worker's folder: the
focused pane counts in a split, and the folder is Herdr's live cwd of the pane, so an agent that changes folder changes
the panel at once (when Herdr knows no folder, the panel says so). Its cards sit on the page canvas like the other
pages; the Files and Changes blocks keep their dark panel. Each worker keeps its own place while the app runs (the
tab, chosen commit, chosen file, how many diff lines are shown, and where each list is scrolled); two workers in the
same folder share one scan, not the place. A late answer for a worker you left is thrown away, so the old
repository's rows never appear under the new name. Herdr reports window sizes and mouse places with the zoom
included; the panel divides them by the zoom in one helper (the top bar, the Appearance dialog and the Git panel
share it), so 368 px means 368 px at any zoom.

What it shows:

- **Head card, two lines:** the repository's name (from the remote's address, else the folder) with the current
  branch as a badge beside it (or "Detached at" a short id); then, quieter, the worker's folder ("Checkout's folder")
  and its path, ahead/behind, and when the remote's branch last moved (from the reflog; "Not fetched yet" or "No
  remote" otherwise). Quiet chips say **Upstream gone**, **Worktree**, **Shallow clone**, **No commits yet**,
  **Bare**, or that a merge, rebase, cherry-pick or revert is under way; when there are any, they sit on a line of
  their own that wraps, so a long name never cuts them off at 368 px. When the space holds more than one repository
  or worktree, a chooser picks the one it reads; each choice shows the repository's name and its folder (or
  branch), so two worktrees of one repository can be told apart.
- **Top bar:** Git has the branch-graph icon (a line with two nodes and a side branch); Changes has a file with a
  plus and a minus.
- **Write buttons:** below the head's folder line sit **Fetch**, **Pull** (with the number behind when there is one)
  and **Push** (with the number ahead when there is one). They rest, saying so, while any git action runs.
- **Tabs with counts:** Graph, Branches and Stashes are all live; the counts are the commits shown, the local and
  remote branches, and the stashes.
- **Graph:** commits newest first, 40 at a time with **Show more commits**. Rows are compact and equal in height: at
  368 px one line holds the lanes, the label badges and the title, with the author's initials (their name in the
  tooltip) and the age at the right; a wide panel adds a quiet second line with the author and age. Labels stand
  beside the title, never above it; long titles truncate, and lanes are capped at five so titles keep their room (the
  tooltip says when more lanes exist). Lanes are drawn with straight lines and merge curves that run unbroken from
  row to row; HEAD has a ring, and a dashed line starts at the uncommitted ring and runs to HEAD. The chosen row has a
  different wash and edge from the row under the mouse. At 368 px and a 1024 px tall window at zoom 1 at least
  nine commits show with the detail card open.
- **Detail card:** under the graph, its top edge drags to change its height. It shows the commit's full message;
  short id with a copy icon, author and age on one line; e-mail, full date and parents in a quieter line below
  (their tooltip has the full parent ids), so the files stand higher. For the uncommitted row it shows the Staged
  and Not staged counts with a button to the Changes panel. Below, the changed files: letter (with the word as
  tooltip and for screen readers), name, folder quieter, added and removed lines and their totals, and
  renamed-from for a rename. Staged and Not staged are grouped. The first 200 files are listed; untracked files
  past the 40 listed are counted in words ("2 more untracked files are not listed."). The numbers agree everywhere:
  a new untracked folder counts its files (not the folder as one), the row's "Uncommitted changes · N" and its
  label, the detail's "Not staged: N files" and "Not staged · N" all come from the same count; a folder with very
  many untracked files is counted up to 1,000 and says "1,000+" rather than waiting. A file row is marked only
  after you choose one or move in the list with the keyboard, not before.
- **A file's changes:** the head card shrinks to one line (repository · branch) and the code takes the room. Back,
  previous and next with chevrons and "1 / 3" between them, the file's name and totals, its kind in words (Added,
  Modified, Deleted, Renamed, binary, empty, mode-only, submodule), hunk headers and old and new line numbers. Added
  lines have a green ground and a `+`, removed lines a red ground and a `−`, context stays plain: never colour alone.
  Inside changed line pairs the changed words have a stronger ground and weight. Long lines wrap; a wrap-text icon
  button with a visible on state switches to one line per row with sideways scrolling; the widen icon button makes
  the panel about 760 px and back to 368. Both show their words on hover and for screen readers, in one line with
  the file's kind and counts. Large diffs show
  the first 300 rows with **Show more lines**, in a virtual list that only lays out the rows on screen; a diff over
  Herdr's 8 MB output limit (or cut short) says it is too large instead of showing a cut piece, and shows no partial
  + and − totals. Each hunk header has its own id. A file with a filter attribute (such
  as Git LFS) says so in words: the panel shows the pointer text git stores and does not run the filter. Keyboard:
  arrows move or step files, Enter opens, Escape goes back.
- **Empty, odd and broken cases:** a worker's folder that is no repository gets one friendly sentence and no error; an
  unknown folder is said plainly. Empty repositories, detached HEAD, no remote, upstream gone, bare repositories,
  worktrees (shallow state read from the common git folder), shallow clones, merge or rebase under way, submodules,
  and names with spaces, quotes, non-Latin letters or line breaks all read and say what they are. Git not installed,
  a missing folder, an unreachable space machine, an old git and a folder git does not trust ("dubious ownership")
  each give one sentence and, under **Details**, git's own words with any sign-in in an address removed (userinfo up
  to the last `@` before the query, the whole query and fragment dropped). Meoworc never adds a safe-folder
  exception. Git in another language: exit code 129 still says git is too old, and anything else gives the general
  sentence with git's own localised words under Details.
- **Fetch, Pull and Push:** Fetch reads the chosen remote and refreshes the counts. Pull runs `pull --ff-only` on the
  current branch only (never a merge commit and never a rebase, whatever `pull.rebase` or `pull.ff` say), and says
  plainly when there is no upstream or it is gone, a detached HEAD, a merge, rebase, cherry-pick, revert, bisect or
  git am under way (with conflicted files counted), when the branch and its upstream have diverged (both sides have
  new commits; merge or rebase in the terminal or let the worker do it), or when the branch or HEAD changed since
  you looked. A bare repository hides Fetch, Pull and Push (it has no working tree). Push asks first in a card naming the remote, both branches and the number of commits, and
  whether it will create the upstream or recreate a gone remote branch; Cancel does nothing. After you press Push
  it reads HEAD, the branch and the recorded remote target again; if any changed, nothing is pushed and it says so.
  It pushes only the branch shown, with the full refspec `refs/heads/a:refs/heads/b`: never force, never tags,
  never a mirror, `remote.*.push` or `push.default`, and a remote moved meanwhile is git's own non-fast-forward
  refusal. A missing sign-in fails at once with a sentence, never a prompt.
- **Branches:** local branches (the current one first, then newest commit first, each with its last commit, age and
  ahead/behind) and remote branches, with a search box. **Switch** switches to a local branch, or to a remote
  branch as a new local tracking branch after a question saying so; never to a commit or a detached HEAD. A branch
  open in another worktree says which folder and cannot be switched to from here. With uncommitted changes git
  decides: its refusal comes back in plain words with a **Stash changes** button that opens the Stashes tab. Every
  question and every result names the repository and its folder; a question belongs to one repository and branch
  and is cleared when the repository, worker, branch or tab changes, with its identity compared again when you
  press yes.
- **Stashes:** each stash with its message, branch, age and file count, a **Stash changes** form (optional message;
  **Include untracked files**, a visible checkbox, on at first — ignored files are never taken) and **Pop** per
  stash. Choosing a stash shows its files as for a commit (tracked changes and untracked files), and a file's
  changes with the same view. Pop applies the stash by its commit id (`git stash apply <id>`), checks the fresh
  number once more directly before the drop, and reads the id of what git dropped by its form (one full 40 or 64
  hex id) in any language. Equal to the chosen stash, it is done; another entry dropped by a race is put back at
  once with `git stash store` and its message, and the panel says so. Without an id in the output it compares the
  lists before and after; if the chosen stash is still listed it says another stash may have been dropped (for
  example one pushed just before the drop) and how to find it (`git fsck --unreachable --no-reflogs`, then
  `git stash store <id>`), instead of claiming nothing happened. On a conflict or a doubt the stash is kept, the
  files in conflict are named, and an untracked file that would be overwritten is git's refusal in plain words with
  the stash kept. Only conflicted files with no stash to make is refused as "resolve the conflicts first", never
  "nothing to stash".
- **Before switch, pull, stash and pop:** if a worker (C.A.T or an agent) is working in this repository or any of
  its worktrees, the question names them and asks first; a worker whose folder is not known yet is named as such,
  and one on another machine is not taken for one here.
- **Calm:** nothing is read while the panel is hidden, the window is inactive, or during `herdr-app check`. The shown
  folder is followed with `watchFolder` and a slow poll (8 seconds; 30 seconds after a failure), one scan at a time.
  The home folder and another machine's folder are not watched here; they poll.

What reading does, and never does: every git call goes through `exec` with an argument list, on the space's own
machine, with `--no-optional-locks`, `core.fsmonitor=false`, `core.quotePath=false`, `--no-pager`,
`log.showSignature=false` and, for diffs, `--no-ext-diff` and `--no-textconv`; every filter driver configured in the
repository, your global config or the system config has its clean, smudge and process commands cleared (and
`required=false`), so reading runs no clean or smudge filter — Git LFS's included — and no other script of the
repository (fsmonitor, external diff, textconv, attribute diff command, gpg, hooks or pager; the test proves each
stays unrun and the index untouched). Paths always come after `--` as literal pathspecs, so a name is never read as
an option, and records are NUL-separated. Ref labels come from `for-each-ref` with the exact names, so a comma in a
branch or tag and a local branch named `origin/x` stay right. Reading never changes the repository and asks for no
sign-in.

What writing does, and never does: one write runs at a time (the buttons rest while it runs), after the state is
read again right before; a branch, HEAD, target branch, stash or recorded remote target that changed meanwhile
means nothing runs and one sentence says so. Only these commands: **fetch**, **pull --ff-only**, **push** (with the
full refspec of the branch shown), **switch** (a local branch, or a remote branch as a new local tracking branch)
and **stash push** / **stash pop** (apply by commit id, then the number is checked once more right before the
drop; the dropped entry's full id is read by its form from git's output in any language, and a different entry
dropped by a race is put back at once with its message; without an id the lists before and after are compared —
when the chosen stash is still listed Meoworc says another stash may have gone and how to find it with
`git fsck --unreachable --no-reflogs` and put it back with `git stash store <id>`; store is used only for that). Nothing else: no `--force`, `--force-with-lease`, clear, reset, clean,
checkout of paths, merge, rebase, amend, delete, tags or mirror (a mirror remote is turned off for that push), and
drop and store are built in that one place only. Names from git are checked and never read as options; every call
goes through `exec` with an argument list.
For writes **your own configuration counts**: your git hooks run as in the terminal (pre-push, post-checkout,
post-merge and so on), your filters run (Git LFS works), and your signing settings apply — unlike reading, which
runs none of them. Your own credential helpers (macOS keychain, `gh`, Git Credential Manager) are kept and only
asking is forbidden: `credential.interactive=false`, an empty `core.askPass` and no terminal prompt. For SSH your
own `core.sshCommand` / `GIT_SSH_COMMAND` stays; `BatchMode=yes` is only appended when your command is `ssh` itself
and does not already set it (an environment command still wins), or used for the default ssh when you set none —
a wrapper or other program is left exactly as it is. A made-up helper that signs in succeeds and its secret is
never read, shown or logged; a helper that hangs ends at the time limit; no helper fails at once.

Time limits are a last resort, not the normal answer to slowness: about 5 minutes for fetch and push, and 10
minutes (Herdr's maximum) for the commands that change the folder (pull, switch, stash push and pop), because
Herdr ends git hard and a limit hit during a folder change can leave a half-changed folder and a lock. After about
10 s the panel says **Still running: …** with the time and stays readable; there is no Stop button for the
commands that change the folder. A hook that leaves a program running in the background keeps the action waiting
until the limit (if git finished and that program still holds its output, Meoworc stops waiting about 10 s after
the limit with the same honest card and lock). When the limit is reached Meoworc only knows it stopped waiting:
Herdr kills git itself, not its children, so a hook, filter, helper, ssh or signer may still be finishing. The panel then reads
the state and says what it finds — lock files named through git (`rev-parse --git-path` for the known lock names,
the current branch and upstream, and every ref with its log), each read through Herdr the same way on this
machine (inside or outside home) and on another machine; the changed files now; whether the stash is still
listed; and after a timed-out push, what the remote has (read with `ls-remote` under the same settings that never
ask) — and what to do. A lock left behind is named and never removed by Meoworc. Anything that cannot be read or
listed is **could not be checked**: the repository stays locked, the card offers **Check again** and **Unlock
anyway**, and Meoworc never says "No lock file is left." Writes stay locked until **Check again** finds the lock
files readable and none left and the repository readable; after a timed-out push they stay locked until the remote
has the branch (each **Check again** reads the remote again) or the person presses **Unlock anyway** after reading
what is not yet known. Unlocking is worded honestly: a hook, filter or SSH of the timed-out command may still be
running. The lock, the timeout entry and questions are keyed by the repository root git resolves (a symlink, a
subfolder or another case of the path is the same repository); a timed-out repository that disappears is forgotten
on the next check. Other failures give one plain sentence — lock file (found by git, with its path), merge/rebase/cherry-pick/revert/bisect/git am under way with conflicted files counted, uncommitted changes
or an untracked file that would be overwritten, a diverged pull, a stash pop conflict with the conflicted files
named and the stash kept, a missing stash or branch, no upstream or a gone one, a rejected non-fast-forward push,
a branch open in another worktree, a hook that stopped it, a signing failure, no sign-in or a refused one, an
unreachable remote, old git, not a repository, dubious ownership, a missing folder, an unreachable machine — with
git's own words under **Details**, sign-ins in addresses removed. Only a missing program says **Git is not
installed**; any other refusal to start says **Git could not finish** with the host's words under Details.

Sizes, measured on a made-up repository with 20,001 commits and 201 branches and a 20,000-line diff: a whole panel
scan (probe, first page of 40 commits, commit count, branch and stash counts, lanes) takes about 0.15–0.2 seconds; a
page of 40 commits about 0.08 seconds; reading the 20,000-line diff through git and parsing it about 0.03 seconds, and
the 20,001 diff rows about 0.3 ms.

## Statistics: tokens and cost

The numbers come from what OpenCode, Codex and Claude Code record on this computer. Nothing is fetched or sent.

- **New tokens** are input that was not cached, input written to the cache, and output with thinking. **Cached** is input
  read again from the cache, which costs much less.
- **est.** marks a cost worked out from public API prices. OpenCode records its own cost and that is used. If you pay by
  subscription, your bill is different. Some calls that Claude Code makes in the background are not in its records, so its
  number can be some percent low.
- **Prices** are in `mods/meoworc/prices.json`, checked on 30 December 2026. A model without a price counts its tokens, and
  the page names it. To add or change prices, for a million tokens in dollars, write `~/.config/herdr-app/meoworc-prices.json`:

  ```json
  { "some-model": { "input": 1, "cached": 0.1, "output": 4, "fast": 2 } }
  ```

  `fast` is how many times more a request costs in fast (priority) mode; without it such requests cost the same. `long` can hold the
  prices for long prompts, written like the outer ones. For a model that has a price already, what you leave out stays as it was.

- **Usage limits** are what Claude Code and Codex saved last, with the time. They can be older than what the agent shows itself.
- **To do and done** counts plans that reached the Inbox, and plans whose workers all reported that they are finished. Plans
  from before this version have no "done". Slack mentions count on the day they were written, Jira news on the day it was first seen.
- **A worker's own cost**, in the Tasks panel, shows only when its terminal's title matches exactly one session.
- **The number in the sidebar.** Every worker's row and C.A.T's row show the **new** tokens of the whole session
  in that terminal (helpers included) as a small bare figure at the right of the row, such as `820`, `12K` or
  `3.4M`: every day that session has in the records loaded here, which reach back 31 days (a session older than
  that shows nothing). The tooltip and screen readers give the words with the cached tokens, such as "1.2M new
  tokens, 30M cached in this session". Nothing is shown when it is not certain which session the terminal is,
  when only cached tokens were used, on another machine or during `herdr-app check`. Statistics is a different
  number: it counts what was used in the chosen time (Today, 7 days or 30 days), and C.A.T's row there is all
  its sessions together. The usage is counted once for the whole layout (sidebar, Board, Statistics and Tasks
  share it) and at most every five minutes; the sidebar asks for it only while an agent runs on this computer,
  while the Board's Agents card and Statistics ask whenever they show.
- Other agents, such as Antigravity, keep no records that can be read here. The page says so while one runs.
- Totals of the last 90 days are kept in `~/.config/herdr-app/data/meoworc/usage`: session ids, folders, models, skill names, days and
  counts, never titles, messages or logins. You can delete that folder at any time, and uninstalling
  deletes it too. It is then counted again from what the agents still have, so sessions they deleted are lost from the numbers.

## Good to know

- **Activity** counts only while this layout is open, because Herdr keeps no history. It stores daily totals for the last
  14 days with activity, never names or terminal text. Uninstalling leaves those totals in Herdr's `shared.json`.
- The task is the terminal's title, which agents such as Claude Code keep up to date. The commit
  is the latest one in the agent's folder, whoever made it, read with `git log` every 15 seconds.
- A terminal shows as plain until its program reports a status. Every terminal has an avatar: C.A.T has its own
  picture and every worker gets one of the worker photos — the original ten, or the ones you chose in Appearance —
  chosen from its terminal address, so a worker keeps the same photo while the list stays the same and neighbours
  get different ones while there are enough. With the original ten every worker keeps exactly its previous photo.
- On the Board the keyboard belongs to the terminal card. To open a plain shell from there,
  click it in the sidebar; choosing it with a key has no effect until you are on Work.
- **Dark pages** turns the pages dark with the sun / moon button right of the logo; the sidebar, terminals and Herdr's own
  menus keep their colours. The choice is kept in `settings.json` (`layouts.meoworc.dark_pages`); light is the default.
- **Appearance** opens the Appearance dialog (palette button beside the sun / moon, which stays the palette icon). It
  has three parts, **Colours**, **Sounds** and **Worker photos**; Cancel and Save stay below them. The dialog takes
  the size its rows need, follows the window and the zoom (never wider than the window less a margin), and its body
  scrolls when the window is small.
  - **Colours:** Main replaces lime, Second replaces lavender and Links sets link buttons and badges (link badges,
    Setup's links and the dialog's example), with six swatches, a hex box and a live example (a button, a tag and a
    link) beside them; Back to the original colours, Cancel and Save. Links inside messages keep the original colour.
    The badge background is derived from the link colour; where that colour would read under 4.5:1 it is drawn
    lighter or darker keeping its hue, and what you typed is saved. Old saved colours without a link keep the
    original (`#6B4FD8` light, `#C9C4FF` dark).
  - **Sounds:** two rows, **Needs you** and **Done**, set Herdr's own attention sounds in `settings.json`
    (`sounds.blocked` and `sounds.done`); Herdr plays them itself, for the whole app and not only this layout. Each
    row shows the file's name or **Original**, with **Play**, **Choose file…** and **Original** (when an own file is
    set). Choose file… takes one MP3 from this computer: an MP3, checked from its start and the frames that follow
    (ID3v1/APEv2 tags and zero padding at the end are fine), at most 5 MB, and nothing leaves the computer. Play
    plays the file chosen but not yet saved, else the one in use. Nothing changes before Save: Save copies the file
    into `<app home>/sounds/` as `meoworc-needs-you-<hash>.mp3` or `meoworc-done-<hash>.mp3` (so moving or deleting
    your own file breaks nothing) and writes the path relative to the app's folder; Copy first, setting second, so a
    failed Save leaves the old sound working and deletes only the copies it made in that Save. **Original** removes
    only that key on Save; `sounds.enabled` and unknown keys are never changed, and when sounds are off a line
    points to Herdr's Settings > Alerts. An old copy of ours that settings no longer names is swept only after a
    successful write, from the settings just written; a path you wrote by hand is kept and its file is never
    deleted. A file that is missing is said so in its row and Original is offered. Cancel and a second Save wait
    while a Save is under way. Uninstalling leaves the sounds in `<app home>/sounds/` and says where, since
    settings.json still names them.
    Choosing and copying sounds or worker photos uses `python3`, which Jira and Slack also need (Meoworc says so
    on Setup when it is missing).
  - **Worker photos:** the original ten and your own, in one row that scrolls sideways (`48` px round pictures), each
    with **Remove photo N** (by click, or Tab and Enter or Space); the last photo stays and says why. The round **+**
    opens the file picker for any number at once; **Back to the original photos** gives the ten of today. A photo
    must be a JPG or PNG (by its content, not its ending), square, 128 to 1024 px, at most 500 KB; the size comes
    from its header. A file that breaks the rule is refused with its name and the reason ("photo.png is 2048 x 2048
    px; the most is 1024"), and the good files of the same choice are still taken; the same picture chosen twice is
    one. A picture turned by its EXIF orientation, a CMYK JPEG, an animated PNG and a cut or damaged file are
    refused, each with its reason. Your photos are copied to `<app home>/data/meoworc/avatars` as
    `meoworc-avatar-<hash>.jpg|png` with EXIF, GPS, text and other metadata removed (the ICC colour profile stays, so colours do not
    shift), so updates and moved files break nothing; the shipped photos are never deleted and removing one only hides it. An own copy is deleted only
    after a successful Save and only when the list no longer uses it; your own file is never touched. Nothing
    changes before Save and Cancel changes nothing (copies chosen for the draft go). At least one photo stays and
    at most 30. The dialog says workers may get another photo after a change; a worker keeps its photo while the
    list stays the same, and a photo whose file is missing shows the worker's initials, never an empty circle. The
    sidebar, Board, top bar, worker panel and Tasks follow at once after Save, without a restart. Uninstalling
    removes the copies with the app's data folder (the shipped ten stay) and says so.
- **Spaces** in the sidebar fold shut with their `-` button or by pressing their heading, and open again with `+`. A
  folded heading shows how many workers are in it, whether one needs you and whether one of them is open on Work. The
  folded state is kept across restarts. **New space** (beside **New worker**) starts a space the way Herdr's own New
  space and `cmd-n` do.
- Activity is hidden when the window is narrow, to leave room for the terminal.
- Made and tested on macOS. On Linux and Windows the top bar draws the window's minimize, maximize and close buttons.

## On Windows (beta)

Meoworc is meant for Windows 10 and 11 with [Git for Windows](https://git-scm.com/download/win): its `sh.exe` runs the
scripts, and Claude Code's Bash tool runs in Git Bash when Git for Windows is installed (without it, Claude Code uses
its PowerShell tool). Python 3 from python.org or `winget install Python.Python.3` is needed for Statistics,
conversations, Jira and Slack. The automatic tests run on GitHub's Windows runner (Windows Server), not on a Windows
10 or 11 desktop; it has not been tried in a real Herdr window on Windows 10 or 11 yet.

- **Keys:** `~/.config/meoworc` and the files in it get rights for you only, with SYSTEM and Administrators, as
  Windows expects, with `icacls`. The rights are read back; a file whose rights cannot be confirmed is removed, and
  Setup asks for the key again. The folder hands its rights down, so a draft that Herdr replaces stays private.
  Numbers in `data/meoworc/usage` and the picked folder get the same folder rights.
- **Briefs:** an agent's first message is the last word of its command, and on Windows that goes through PowerShell,
  and through `cmd.exe` for an agent installed by npm. So the brief is saved in a private file under
  `data/meoworc/picked` (removed after 7 days as picked entries are), and the agent gets one plain line that tells it
  to read the file. An agent may ask you before it reads a file outside its project.
- **Git Bash or PowerShell:** the brief gives both forms of each command. In PowerShell free text goes through a file
  (`report.sh --file <path>`, `tell.sh <terminal> --file <path>`), and the scripts are run through Git for Windows'
  `sh.exe` by its full path. `coordinator.md` says the same for C.A.T.
- **Preview:** Chrome, Edge or Brave is looked for in its usual folder, and only the process whose command line holds
  the preview's own profile is ended. The list of running dev servers stays empty (it needs `lsof`): type the address.
  If the browser cannot be started, the panel says `The preview does not work on Windows yet.`
- **Statistics and conversations:** they read what the agents wrote, at the places their makers document for
  Windows: Claude Code in `%USERPROFILE%\.claude` (or `CLAUDE_CONFIG_DIR`), Codex in `%USERPROFILE%\.codex` (or
  `CODEX_HOME`), and OpenCode's `opencode.db` in `%USERPROFILE%\.local\share\opencode` (or `XDG_DATA_HOME`;
  `OPENCODE_DB` for the file itself).
- **Not supported yet:** Herdr's WSL mode (Setup says so once), network folders such as `\\server\share`, and
  Windows on ARM. A plan's network folder and a network vault are refused with a sentence.
