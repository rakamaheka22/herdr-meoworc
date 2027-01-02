# Changelog

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- Own colours: a palette button beside the sun / moon opens the Colours dialog with Main (lime) and Second (lavender): six swatches each, a hex box, a live example with a button and a tag, Back to the original colours, Cancel and Save. Only `#RRGGBB` is taken and anything else, also in the stored value, falls back to the original; ink on them is chosen for at least 4.5:1, in light and dark. Tags keep their current colours when nothing is changed.
- Dark pages: a sun / moon button right of the Meoworc logo turns the pages dark (a layout option `dark_pages`, light first). Terminals, the sidebar and Herdr's own menus stay as they are. Only `layouts.meoworc.dark_pages` in `settings.json` is written, everything else in the file stays as written, and a file that is not JSON is never touched; an error shows one sentence.
- Sidebar footer card: **New worker** and **New space** stand side by side, equal width, both dark with the same plus icon; **Setup** is an icon button in the heading row beside Settings. The heading no longer runs under the icons, also with a long heading at 240 px.
- Worker faces show their photo again (worker-1..5.jpg, chosen from the worker's terminal address as in 1.1.0 and the same everywhere and after a restart). A drawn initial on a calm background stays under the photo and is seen only until it is drawn, or if it cannot be; C.A.T keeps its picture and the logo stays. Screen readers get the full name. The view redraws briefly when the pictures it shows change (at the start, a new worker, an unfolded space or an opened page) and then stops.
- Sidebar: each space folds shut with its `-` button or by pressing its heading and opens with `+`. A folded heading shows its worker count, a needs-you mark and a mark when one of its workers is open on Work; the folded state is kept across restarts by space id, and ids of spaces that are gone are cleaned. **New space** at the bottom of the sidebar picks a folder and starts a space there on this computer.
- When Jira is off, the Board shows a card in the sprint card's place with two tabs: what waits for you in the Inbox (the five newest items, newest first) and the pull requests that ask for your review (the first five), each with See more; a row opens the item on its own page. It shares the lists of the sidebar and the pages, and the sprint card comes back when Jira is on again.
- Setup: with No chosen for Jira or Slack, each step can open a new public issue on GitHub with what you use instead, the version of Meoworc and your system. Nothing is saved or sent until you submit it there.

### Fixed

- Dark pages and own colours: every text stays readable (at least 4.5:1) and every icon and chart series at least 3:1 against what it sits on. This covers the Setup choice subtitles on Main, the Kanban column and its count badges, the terminal header's text and arrow, the Cost card's Claude Code series and solid-day label, the worker panel's message author line, the spinner, and the chart series and bars in Statistics and the Activity card.
- Board: an install from 1.1.0 whose Jira was already off now shows the new Inbox and reviews card; both cards are placed once after the update (meoworc.board-cards). The shared lists no longer stay loading when the part that started a load closes, another part redraws within 2 s instead of 10 s, and a load that never answers is forgotten after a while. The Board card polls the notes folder only while it shows with Jira off, and a tab takes the keyboard on click.
- Setup: the feedback box counts 1000 characters (an emoji counts as one) and keeps one whole at the limit; Open on GitHub no longer stops on a stored half emoji, and with no window the note says unknown instead of macos.
- Setup: a resting button no longer gets an `on_click` that is not a function (Herdr threw while drawing the saved-key step during a Finish); the Test button is locked while Finish runs, with a disabled look and a tooltip why. The drawing test's stand-in now refuses non-function handlers, bad children, colours and sizes as Herdr does.
- Setup: closing (Esc, a click outside, a mod reload, Herdr quitting) and Cancel start the drop of both drafts at once, synchronously and outside the queues, so the typed key's draft is gone within Herdr's 250 ms, also when a Test was running, waiting, or the dialog was already closed; the queues drop again after the cancelled Test. Cancel closes the dialog at once without waiting for the Test. At the start, leftover drafts older than five minutes are removed without opening Setup, silently; a young draft (a Setup open in another copy) and every saved key stay.
- Setup: while a Finish runs, Remove, Replace and the No/Yes switch do nothing and look disabled; while one service is tested, the other service's Test looks disabled with a tooltip why, and a press says so instead of being ignored.
- Setup: draft work runs in one queue per service on the Setup instance: a Test, No's drop and Finish's write/keep never interleave, an older cancelled Test removes only its own draft before the next queued step, a new Test waits its turn (its button shows Testing…), and the activity has an owner so No on one service never disturbs the other service's running Test. Closing cancels Tests and drops both drafts.
- Setup: a Test's private draft is removed on No through `keys.py` (only that service's draft, never a saved key), as a mod cannot write into `~/.config/meoworc` itself; when it cannot be removed the step says so in one sentence. No also lets a new Test start at once and a Test that ends after No leaves no draft. While the first lookup is still running the step says "Looking…".
- Setup: the Jira and Slack steps show their No / Yes switch again, in every state, so either service can be turned on or off there. The notes about `python3` and `uvx` no longer depend on a service being on or on a source being there, and a Test answer is cleared with the fields it was about.

### Changed

- The README's installation starts with a prompt to paste into a coding agent, with the commands by hand and notes for agents below it.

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
