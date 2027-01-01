# Changelog

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- Windows (beta): the tests run on Windows in GitHub Actions, and the mod, its scripts and the installer work there with Git for Windows' Git Bash. Jira, Slack and the other Python helpers use Python 3 for Windows; the keys folder and the key files get rights for the person only with `icacls`, read back. The layout draws its own window buttons where the system draws none (Windows and Linux). The preview starts Chrome, Edge or Brave on Windows. The brief of a tab is a private file there, and the brief gives the Git Bash and PowerShell forms of each command.

### Fixed

- Setup: draft work runs in one queue per service on the Setup instance: a Test, No's drop and Finish's write/keep never interleave, an older cancelled Test removes only its own draft before the next queued step, a new Test waits its turn (its button shows Testing…), and the activity has an owner so No on one service never disturbs the other service's running Test. Closing cancels Tests and drops both drafts.
- Setup: a Test's private draft is removed on No through `keys.py` (only that service's draft, never a saved key), as a mod cannot write into `~/.config/meoworc` itself; when it cannot be removed the step says so in one sentence. No also lets a new Test start at once and a Test that ends after No leaves no draft. While the first lookup is still running the step says "Looking…".
- Setup: the Jira and Slack steps show their No / Yes switch again, in every state, so either service can be turned on or off there. The notes about `python3` and `uvx` no longer depend on a service being on or on a source being there, and a Test answer is cleared with the fields it was about.
- Setup: when Meoworc could not look for a Jira or Slack connection, neither No nor Yes is chosen and one sentence asks to choose; Finish still works and saves nothing for it. Pressing No while a Test runs drops its late answer and its draft file, and a saved key is never touched.

### Changed

- The README's installation starts with a prompt to paste into a coding agent, with the commands by hand and notes for agents below it.
- On Windows, Herdr's WSL mode, network folders and Windows on ARM are refused with a sentence.

## [1.1.0] - 2027-01-01

### Added

- A setup in the app, opened by itself the first time and again from the Setup button: the notes folder (`~/Meoworc` by default), C.A.T's agent and the workers' agent, and Jira and Slack with No or Yes and a Test button.
- C.A.T and workers can use any agent that Herdr knows. Without Claude Code, C.A.T's limits are only instructions, and it follows your own permission settings.
- Jira and Slack keys of their own, kept in private files in `~/.config/meoworc`, instead of OpenCode's entry or `slack-watch`.
- After the first setup, the first steps with C.A.T: in the dialog, and in the empty Inbox until you have talked to C.A.T once.

### Changed

- Jira and Slack that are off hide their parts on every page and are not asked for data. Turning one on shows everything again without a restart.
- Uninstalling removes the saved Jira and Slack keys when Meoworc is at the default place, and says where they are when `HERDR_APP_HOME` is elsewhere.
- The README and the guide describe the setup, the plain-text key files and what a service that is off hides.

## [1.0.0] - 2026-12-30

The first release under the name Meoworc.

### Added

- Board, Statistics, Inbox, Pull requests, Issues, Tasks and Work pages, with a sidebar of every worker.
- C.A.T, a coordinator that turns goals into plans; workers start when you press Start.
- Jira tickets, Slack messages and drafts in the Inbox, and summaries on request.
- Investigate: RCA Agent looks for a root cause and reports as HTML or as a Confluence page.
- Tokens and cost per agent, with leaderboards for repos and skills.
- A browser preview beside any page.
- Six avatars, and progress such as `3/7 · 43%` in the sidebar and in Tasks.
- A loading spinner on every page while its content is on its way.
- README with previews, a guide, CONTRIBUTING, a changelog and the MIT licence.

### Changed

- The layout and mod are called `meoworc` instead of `modern-bento`. The installer takes settings, statistics and own prices along,
  and removes the old copy once its layout is no longer showing.
