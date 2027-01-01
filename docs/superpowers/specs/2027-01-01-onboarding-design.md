# Meoworc: onboarding

Status: approved 2027-01-01. Items marked **(call)** were decided by the writer, not by the person.

## Why

Meoworc is for every Herdr user, but setting it up means editing OpenCode's settings and a `slack-watch` folder by
hand, and C.A.T only runs in Claude Code. A new user should be able to set up everything inside the app.

## Goals

- One setup, opened by itself the first time and again from a Setup button.
- Choose the agent for C.A.T, and the default agent for workers, from the agents Herdr knows.
- Connect Jira and Slack with a No/Yes switch and the keys they need.
- Jira and Slack leave no trace on screen when they are off.
- After the setup, the person knows what to do first with C.A.T, and can do it from there.
- People who already use Meoworc lose nothing.

## Non-goals

- Layouts for anything but Herdr. Jira Server and Data Center. OAuth. The system keychain.
- Installing agents, `uv` or `python3` for the person.

## It has failed if

- A token shows up in a command line, log, error, card, `shared.json`, the notes folder or the repository.
- An existing user's Jira, Slack, notes folder or C.A.T stops working after the update.
- A service that is off is still asked for data, or one that is on but failing is hidden instead of saying why.
- The setup suggests that C.A.T is equally guarded in every agent.

## Approaches

| | Trade-off |
|---|---|
| **Token in a private file (chosen by the person)** | Simple, the same on every OS. Plain text: programs running as the person can read it. |
| Token in the macOS keychain | Encrypted, but needs another way on Linux and Windows. |

| | Trade-off |
|---|---|
| **Folder filled in as `~/Meoworc` (chosen by the person)** | No question to answer, and the notes are easy to find. |
| No folder, no C.A.T | Only a monitor remains. |
| Folder inside Herdr's data | Hard to find, and could go with an uninstall. |

## The setup

Four steps in one dialog, with Back and Next. Nothing is changed before the last step's Finish, except by Test: it
puts the typed key in a private file of its own beside the saved one, as a key cannot be an argument. Finish makes that the saved
key; Cancel, and the next opening after a crash, delete it.

```
1 Folder    (•) ~/Meoworc   ( ) each Obsidian vault found   ( ) Choose another folder…
2 Agents    C.A.T [Claude Code v]     Workers [OpenCode v]
3 Jira      [ No | Yes ]   Site address, Email, API token          [Test]
4 Slack     [ No | Yes ]   User token, Words to watch for (optional) [Test]
```

- It opens by itself once, when there is no notes folder. Opening it by itself is remembered **(call)**: the choice
  `closed` is saved right then, so it never opens by itself again, but Setup in the sidebar or the Inbox still opens it.
- Opened again, it shows the current choices. A saved token is never shown, only "Saved", with Replace and Remove.
- Token fields use Herdr's masked input.
- A failed Test says why and does not block Finish **(call)**: the person may be offline.

### 1. Folder

- `~/Meoworc` is made directly. In a vault or another folder, a folder is made as today, and its name can be changed.
- A folder that is already set up is shown as the current one. It is never moved or renamed.

### 2. Agents

- Both lists come from `knownAgents()`, only those installed. None installed: say so, and let the person go on.
- First choice **(call)**: Claude Code for C.A.T and OpenCode for workers when installed, else the first in the list.
- Claude Code keeps today's arguments and deny rules.
- Any other agent starts with its `run` command from Herdr and a first message: read `coordinator.md`, follow it, then run
  `sh unread.sh`. Its deny rules cannot be passed on, so step 2 then says: "These limits are only instructions in <agent>.
  It follows your own permission settings for it."
- Continuing an earlier conversation stays for Claude Code only. Others start fresh and read the waiting messages.
- Changing C.A.T's agent takes effect the next time it opens. The saved "talked" state is cleared, so no conversation is
  continued that the new agent does not have. A running C.A.T is not closed.
- The worker default is used for plans that name no agent and is written into the folder's `.agents`. `coordinator.md`
  refers to that line instead of naming OpenCode, so RCA Agent follows it too.
- A default that is no longer installed: say so when a plan starts, never pick another silently.

### 3. Jira

- Yes needs the site address, email and API token, with a link to where Atlassian makes one.
- It still runs `mcp-atlassian` through `uvx`. When `uvx` or `python3` is missing, the step says which and links to it.
- Confluence uses the same account, as today.

### 4. Slack

- Yes needs a user token (`xoxp-`). The step lists the permissions it needs, and says to check the workplace's rules.
- The user id comes from Slack's `auth.test`.
- Words to watch for are matched in starred channels. Without words, Watched is hidden.
- Sending stays closed: replies are copied. The one channel that may be sent to, and the other options of `slack-watch`,
  are set in the file **(call)**.

### After Finish: start with C.A.T

The dialog does not just close. It shows what happens next, and the first step can be done right there:

```
You are set up. Meet C.A.T, your coordinator.

1  Tell C.A.T a goal      in your own words, and which project folder it is about
2  Press Start            C.A.T puts a plan in your Inbox; no worker opens before you press it
3  Answer in the Inbox    questions and finished work come there

What should C.A.T do first?
[ Get to know my project in ~/code/shop: how to run and test it ]
  (Get to know a project)  (Fix a bug)  (Build something)

                              [Later]  [Send and open C.A.T]
```

- The three examples only fill the box; the person completes the folder and sends it. An empty box opens C.A.T without a message.
- It is sent as a message from the Inbox's box is today: saved first, so C.A.T reads it when it starts.
- One line prepares for the first start: the agent may ask in its terminal whether to trust the folder, or to sign in. Answer there.
- With Claude Code not chosen, the limits note of step 2 is not repeated here.
- Later closes it. Until C.A.T was talked to once, the empty Inbox shows the same three steps with Open C.A.T **(call)**.
- It shows after the first setup only. Changing settings later just saves and closes **(call)**.
- When no agent is installed, it says to install one first, and offers no button that cannot work.

## Where things are kept

- Choices (agents, Jira on/off, Slack on/off, setup closed) in Herdr's `shared.json`.
- Keys in `~/.config/meoworc/jira.json` and `slack.json` (`XDG_CONFIG_HOME` is respected). The folder has mode 0700, the files 0600.
- `exec` has no stdin, and a token must not be an argument. So a script makes the folder and an empty file with these modes, then
  `writeTextFile` fills it. The mode is checked afterwards, because that call may replace the file; if it is wrong it is
  corrected, and if that fails the file is removed and the person told.
- C.A.T's deny rules in Claude Code also cover this folder.
- Switching to No keeps the key, so that Yes works again. Remove deletes it **(call)**.
- `install.sh --uninstall` deletes this folder and says so **(call)**.

## People who already use it

- Own file first, else the OpenCode entry or `slack-watch`, read as today and never changed or copied.
- Without a saved choice, a service is on when one of these sources exists. A new user therefore starts with both off.
- The step says where a connection comes from, such as "Connected through your OpenCode settings".

## What goes away when a service is off

| Off | Hidden |
|---|---|
| Jira | Sprint card on the Board, Jira filter in the Inbox, the GitHub/Jira switch in Issues, Confluence page under Investigate |
| Slack | Slack and Watched filters in the Inbox |
| Both | To send filter, unless such a card is open |

- Their loads, badges, notices and counts stop too. Texts that name both services name only what is on.
- The sprint card uses `layout.hide` and `layout.show`, run only when the choice changes, so a person's own hiding stays.
  The agents card takes the free height.
- Issues falls back to GitHub when Jira was shown last.
- Cards already in the Inbox stay. A Jira or Slack card then says that the service is off, and cannot be sent.
- Turning a service on shows everything again without a restart.

## Checks

- Tests for: choosing the source, defaults for new and existing users, arguments per agent, changed C.A.T agent, default
  worker, the closing screen (first setup, later change, no agent, empty box), what is hidden for all four on/off combinations, file modes, and no token in arguments, output or `shared.json`.
- All current tests pass, and `herdr-app check` too.
- By hand in a separate `HERDR_APP_HOME` and home folder, never the person's own: a new user, and an existing one.
  Only made-up tokens and the stand-in servers are used.
- README, guide and changelog are updated. The guide no longer says that tokens are never stored.

## Left to the builder

File and function names, the look of the dialog within the existing style, and the exact words, in simple English like the rest.
