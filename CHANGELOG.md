# Changelog

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- Windows (beta): the tests run on Windows in GitHub Actions, and the mod, its scripts and the installer work there with Git for Windows' Git Bash. Jira, Slack and the other Python helpers use Python 3 for Windows; the keys folder and the key files get rights for the person only with `icacls`, read back. The layout draws its own window buttons where the system draws none (Windows and Linux). The preview starts Chrome, Edge or Brave on Windows. The brief of a tab is a private file there, and the brief gives the Git Bash and PowerShell forms of each command.
- Own colours: a palette button beside the sun / moon opens the Colours dialog with Main (lime) and Second (lavender): six swatches each, a hex box, a live example with a button and a tag, Back to the original colours, Cancel and Save. Only `#RRGGBB` is taken and anything else, also in the stored value, falls back to the original; ink on them is chosen for at least 4.5:1, in light and dark. Tags keep their current colours when nothing is changed.
- Dark pages: a sun / moon button right of the Meoworc logo turns the pages dark (a layout option `dark_pages`, light first). Terminals, the sidebar and Herdr's own menus stay as they are. Only `layouts.meoworc.dark_pages` in `settings.json` is written, everything else in the file stays as written, and a file that is not JSON is never touched; an error shows one sentence.
- Sidebar footer card: **New worker** and **New space** stand side by side, equal width, both dark with the same plus icon; **Setup** is an icon button in the heading row beside Settings. The heading no longer runs under the icons, also with a long heading at 240 px.
- Worker faces show their photo again (worker-1..5.jpg, chosen from the worker's terminal address as in 1.1.0 and the same everywhere and after a restart). A drawn initial on a calm background stays under the photo and is seen only until it is drawn, or if it cannot be; C.A.T keeps its picture and the logo stays. Screen readers get the full name. The view redraws briefly when the pictures it shows change (at the start, a new worker, an unfolded space or an opened page) and then stops.
- Sidebar: each space folds shut with its `-` button or by pressing its heading and opens with `+`. A folded heading shows its worker count, a needs-you mark and a mark when one of its workers is open on Work; the folded state is kept across restarts by space id, and ids of spaces that are gone are cleaned. **New space** at the bottom of the sidebar picks a folder and starts a space there on this computer.
- When Jira is off, the Board shows a card in the sprint card's place with two tabs: what waits for you in the Inbox (the five newest items, newest first) and the pull requests that ask for your review (the first five), each with See more; a row opens the item on its own page. It shares the lists of the sidebar and the pages, and the sprint card comes back when Jira is on again.
- Setup: with No chosen for Jira or Slack, each step can open a new public issue on GitHub with what you use instead, the version of Meoworc and your system. Nothing is saved or sent until you submit it there.

### Fixed

- Dark pages and own colours: text stays readable (at least 4.5:1) and icons and chart marks at least 3:1 against what they sit on, also in their hover and dimmed states; resting disabled controls keep their 1.1.1 dimming. `tests/contrast-render.test.js` checks this on every page and card it draws: list rows, notices, problem banners, empty states, the worker panel's messages (your own on Main too), the Sprint card's status pills, the Statistics agent cards (their dots keep the chart's colours), the sidebar (chosen row, progress, needs dot, look error), the top bar, the pane header, the preview, Setup and the Colours dialog. Light pages with the original colours stay as in 1.1.1: the chart marks and the spinner keep their colours.
- Board: an install from 1.1.0 whose Jira was already off now shows the new Inbox and reviews card; both cards are placed once after the update (meoworc.board-cards). The shared lists no longer stay loading when the part that started a load closes, another part redraws within 2 s instead of 10 s, and a load that never answers is forgotten after a while. The Board card polls the notes folder only while it shows with Jira off, and a tab takes the keyboard on click.
- Setup: the feedback box counts 1000 characters (an emoji counts as one) and keeps one whole at the limit; Open on GitHub no longer stops on a stored half emoji, and with no window the note says unknown instead of macos.

### Changed

- On Windows, Herdr's WSL mode, network folders and Windows on ARM are refused with a sentence.

## [1.1.1] - 2027-01-02

### Fixed

- Setup: Jira and Slack can be set up again. A Test, No and Finish run one after another for each service, so a Test's private draft never gets in another's way.
- Setup: a draft is removed on No, on Cancel, when the dialog closes (Esc, clicking outside, quitting or reloading) and at the next start for leftovers older than five minutes; a saved key is never touched.
- Setup: closing and Cancel start the cleanup at once, Cancel closes the dialog right away, and a Test pressed while an older one is still ending waits its turn and shows Testing….
- Setup: while Finish runs, Remove, Replace, the No/Yes switch and Test rest (dimmed, with a tooltip why); while one service is tested, the other's Test is dimmed and says why when pressed. The saved-key step no longer fails while Finish runs.
- README: the installation starts with a prompt to paste into a coding agent.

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
