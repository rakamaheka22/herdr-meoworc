# Changelog

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- Appearance: a third part, **Worker photos** — the original ten and your own photos in one row that scrolls sideways (round, 48 px), each with a **Remove photo N** button that also works with Enter and Space (the last photo stays, with the reason), a round **+** that opens the file picker for several at once, and **Back to the original photos** (the ten of today). The row says the rule in one line — "JPG or PNG, square, 128 to 1024 px, at most 500 KB." — and that workers may get a different photo after a change. Each file is checked by its content, not its ending: JPG or PNG by its magic bytes, the size from its header, square, 128 to 1024 px, at most 500 KB; a picture turned by its EXIF orientation, a CMYK JPEG, an animated PNG and a cut or damaged file are refused with the file's name and the reason in plain words ("photo.png is 2048 x 2048 px; the most is 1024"), and the good files of the same choice are still taken; the same picture is kept once. At least one photo stays and at most 30. Your photos are copied to `<app home>/data/meoworc/avatars` as `meoworc-avatar-<hash>.jpg|png` with EXIF, GPS, text and other metadata removed (the ICC colour profile stays, so wide-gamut pictures keep their colours), so updates and moved files break nothing; removing a shipped photo only hides it (the shipped files are never deleted), and an own copy is deleted only after a successful Save and only when no longer used, never your own file. Nothing changes before Save; Cancel changes nothing and tidies copies made for the draft. Uninstalling removes the copies with the app's data folder (the shipped ten stay) and says so. With the original ten every worker keeps exactly its photo; with another list neighbours get different photos while there are enough, a worker keeps its photo while the list stays the same, and a photo whose file is missing shows the initials, never an empty circle. The sidebar, Board, top bar, worker panel and Tasks follow at once after Save, without a restart.

- Git panel (reading part): a round **Git** button beside Changes on Work and a third block in the panel's stack (`part: "git"`), added by the normal update. The **head card** shows the repository's name (from the remote's address, else the folder), its folder small, the branch as a badge or "Detached at" a short id, ahead/behind, the last fetch from the reflog ("Not fetched yet" or "No remote" otherwise), and chips for upstream gone, worktree, shallow clone, no commits yet, bare, or a merge, rebase, cherry-pick or revert under way; when the space holds several repositories or worktrees, a chooser picks the one it reads, else it follows the focused pane. **Tabs with counts** for Graph, Branches and Stashes (Graph is on; the Branches and Stashes views come in the next step). **Graph**: 40 commits a page with **Show more commits**, lanes painted with straight lines and merge curves, a ring at HEAD, a dashed line to the first row **Uncommitted changes · N** with a button to the Changes panel, branch/remote/tag labels, title, author initials with the name in the tooltip, and age; titles truncate and lanes are capped at five so titles keep their room. **Detail card** under the graph, its top edge draggable: full message, short id with **Copy**, author, date, parents, or Staged and Not staged counts for the uncommitted row, then the changed files (letter with its word as tooltip and for screen readers, name, folder quieter, + and − counts and totals, renamed-from; Staged and Not staged grouped; first 200 files). **A file's changes**: Back, previous and next file, name and totals, kind in words (Added, Modified, Deleted, Renamed, binary, empty, mode-only, submodule), hunks with old and new line numbers, added lines on a green ground with `+`, removed on a red ground with `−`, context plain, changed words marked stronger (a stronger ground and weight) inside changed pairs, wrapping by default with a switch to scroll lines sideways, **Widen** to 760 px and back, the first 300 rows with **Show more lines** in a virtual list, monospace in the person's code font; arrows, Enter and Escape, and screen-reader labels on rows and buttons. Reading only: every git call goes through `exec` with an argument list on the space's machine, `--no-optional-locks`, `core.fsmonitor=false`, `--no-ext-diff`, `--no-textconv`, literal pathspecs after `--` and NUL-separated records; nothing is read while the panel is hidden, the window inactive or during `herdr-app check`; `watchFolder` and a slow poll follow the shown folder, one scan at a time, never the home folder or another machine. No repository, empty, detached, bare, shallow, worktree, submodule, merge/rebase under way, upstream gone and odd file names read and say what they are; missing or old git, a missing folder, an unreachable machine and "dubious ownership" give a sentence and git's words under Details with sign-ins removed, and no safe-folder exception is added. On a made-up repository with 20,001 commits, 201 branches and a 20,000-line diff: a whole scan about 0.15 s, the 20,000-line diff read and parsed about 0.03 s. Fetch, Pull, Push, Switch, Stash changes and Pop, and the Branches and Stashes views, come in the next steps; when writes arrive they will run your own git hooks as in the terminal.
- README and guide: a Git panel section with two pictures (the panel and a file's changes widened), the new Appearance recording with the Worker photos part, and the measured sizes.

- Git panel review round: the **Git** button shows whenever a worker's terminal is open on Work (C.A.T, any agent, a plain shell). The panel belongs to the focused worker and its Herdr live folder (the focused pane in a split), and its head names the worker ("web-shop · main", quieter "Checkout's folder"); each worker keeps its own place while the app runs (tab, chosen commit, file, lines shown, scrolled lists) while two workers in one folder share the scan, and a late answer for a worker left is thrown away. The head card is two lines; graph rows are compact and equal height (one line at 368 px with lanes, labels inline beside the title, initials and age at the right; wide panels add a quiet author and age line), lanes run unbroken, the dashed line starts at the uncommitted ring, and the chosen row differs clearly from the hover row; nine commits fit at 1024 px with the detail card open. In a file's changes the head shrinks to one line (repository · branch), previous and next are chevrons with "1 / 3", and widening and wrapping are icon buttons with tooltips beside the file's kind and counts. The Git top-bar icon is its own commit graph with three dots. The panel draws its cards on the page canvas without the dark frame (Files and Changes keep their dark panel). Reading now clears every configured filter driver (clean, smudge, process, required) in addition to `--no-ext-diff`, `--no-textconv`, `--no-pager` and `log.showSignature=false`, so no repository script runs (fsmonitor, external diff, textconv, attribute diff command, filters, hooks, pager, gpg all proven with marker scripts; index untouched), and a filtered file such as Git LFS is explained in words while showing the stored pointer text; SHA-256 repositories read the same. Ref labels come from `for-each-ref` with exact names (commas, local `origin/x`, annotated tags). Diff details strip credentials up to the last `@` before the query and drop the whole query and fragment. An over-8 MB or cut diff says it is too large; shallow is read from a worktree's common git folder; untracked files past 40 are counted in words; no-repository is one friendly sentence; other languages get the general sentence with Details and exit code 129 still means old git. CONTRIBUTING asks for no real user, computer or folder name in pictures (neutral prompt in a temporary home).
- Git panel small review round: Git now has the branch-graph icon (a line with two nodes and a side branch) and Changes a file with a plus and a minus; the wrap/scroll control uses a wrap-text icon with a visible on state while wrapping (no second arrows icon beside Widen); the commit detail puts id, copy icon, author and age on one line and e-mail, full date and parents in a quieter line below so files stand higher; a file row is marked only after a choice or a keyboard move, not before. The write-phase sign-in plan keeps the person's own credential helpers (only `credential.interactive=false`, an empty `core.askPass`, no terminal prompt, a time limit ending git and its children; SSH keeps its own command and adds `BatchMode=yes` where possible), with tests for a helper that signs in, one that hangs and none; helper output is never read, shown or logged.
- README and guide: a Git panel section with two pictures (the panel and a file's changes widened), the new Appearance recording with the Worker photos part, and the measured sizes.

- Git panel re-review: one source for the uncommitted counts — `probe` lists untracked files the same way the changed-files view does (`ls-files --others`, counted up to 1,000 with a short limit; `status` lists no untracked paths of its own), so a new folder counts its files and the row ("Uncommitted changes · N"), its screen-reader label ("N files"), the detail's "Staged: X files · Not staged: Y files" and the "Not staged · N" heading agree; past 40 listed untracked files the note counts the rest in words, past 1,000 the count is "1,000+" and if listing takes too long the detail says so. Window px (Herdr's `on_size_change` sizes and mouse `position`) are divided by `settings().zoom` in one helper (`windowPx` in model.js, `scriptPx` in ui.js) used by the top bar, the Appearance dialog and the Git panel, so wide rows, dragging the detail card and the detail cap are in script px at zoom 0.8, 1, 1.25 and 1.5; the guide says "at zoom 1" for the 1024-px figure. Nits: a late detail answer rests only in a matching place, redraws never run after the panel closes, the "+N" after two labels counts all labels, head-card states and flags wrap on a line of their own (never cut off at 368 px), chooser pills name the folder or branch so two worktrees differ, a cut diff shows no partial totals, hunk-header ids are unique, and `safeDetail` keeps the sentence punctuation after a dropped query or fragment.

- Git panel writes, in four steps: (1) one write runner — a module lock (one write at a time; the buttons rest while it runs), the state read again right before with an `expect` refusal when it changed, the person's own credential helpers kept and only asking forbidden (`credential.interactive=false`, empty `core.askPass`, no terminal prompt), SSH keeping their own `core.sshCommand`/`GIT_SSH_COMMAND` with `BatchMode=yes` only appended where it can be without replacing it, time limits per command with sentences saying what `.git/index.lock` and the working tree may look like, plain failure sentences with git's words under Details through `safeDetail`; the exact argument-list allow-list (fetch, pull --ff-only, push with `--no-follow-tags`/`--porcelain` and a full refspec plus `-c remote.<name>.mirror=false`, switch local or `--track -c` remote, stash push with `--include-untracked`/`--message=`, stash pop) proven by a test that fails on force, force-with-lease, drop, clear, reset, clean, checkout, merge, rebase, amend, delete, tags or mirror; a made-up helper that signs in succeeds and its secret never appears, one that hangs ends at the limit with its child ended, none fails at once. (2) **Fetch**, **Pull --ff-only** and **Push** with its question: push names the remote, both branches and the commit count (and a new upstream or gone remote branch), pushes only the branch shown and re-reads HEAD, the branch and the recorded remote target after the question; a moved remote is git's non-fast-forward refusal, never force; a plan refuses behind/up-to-date/detached; fetch and push have no index/harm on a stop, pull's sentence says what a local fast-forward stop may leave. (3) **Branches**: search, local branches current first with last commit, age, ahead/behind and gone mark, remote branches, worktree note (where) with Switch disabled, "Local branch exists" mark, **Switch** to a local branch or a remote one as a new local tracking branch after saying so, never a commit or detached HEAD, refusals for a changed state, merge/rebase under way, missing target, and git's dirty/untracked refusal in plain words with **Stash changes**. (4) **Stashes**: list with message, branch, age and file count, a **Stash changes** form (message, visible **Include untracked files** checkbox on at first, ignored never taken), a stash's files as for a commit (tracked changes plus the untracked third parent) and their changes in the same diff view, **Pop** by commit id with the reflog number looked up again right before, conflicts keeping the stash and naming the files, an untracked overwrite refusal keeping the stash. Before switch, pull, stash and pop a worker in the repository or any of its worktrees (path or common git folder) is named and asked. Writes run the person's own hooks, filters (LFS works) and signing; reading still runs none. Tests with real git in temporary repositories and local bare remotes cover all of it, including push with `remote.origin.mirror`, `remote.origin.push`, `push.followTags` and `push.default` proving only the branch shown is pushed, a pre-push hook running and declining, and the runner's helper/limit/Details cases.

## [1.4.0] - 2027-01-02

### Added

- Sidebar: each worker's row and C.A.T's row show the new tokens of the whole session in that terminal as a small bare number (`820`, `12K`, `3.4M`) at the right of the row's second line, with the words (new and cached tokens) in the tooltip and the screen reader's label. Nothing is shown for an uncertain session, cached-only tokens, another machine or during `herdr-app check`. `tokens()` now writes a thousand billion as `T`.
- Ten worker photos: `worker-6.jpg` to `worker-10.jpg` (192×192 JPEG, 20 KB or less, no metadata). `faceOf` picks from ten in the one place the count lives; a worker keeps its photo and ten terminals opened together get ten different ones. `docs/images/avatars.png` shows all eleven. C.A.T's `cat.jpg` and `worker-1.jpg` to `worker-5.jpg` had their EXIF and Photoshop (8BIM) segments removed without touching the picture (the JPEG scan data is byte for byte the same).
- README and guide: new pictures of the Board (with the Inbox and pull requests card), Statistics, Inbox, Tasks, Pull requests and the sidebar with tokens and the new photos; two recordings (dark pages, Appearance); and the guide's account of dark pages, Appearance, the ten worker photos, the tokens in the sidebar and folding spaces.

### Changed

- Usage is one shared feed for the sidebar, Board, Statistics and the worker panel: counted at most once every five minutes and never during `herdr-app check`; the sidebar asks only while an agent runs on this computer, while the Board's Agents card and Statistics ask whenever they show. One session sum feeds the sidebar number and the worker panel's line. Statistics keeps counting what was used in the chosen time (Today, 7 days or 30 days), and C.A.T's row there is all its sessions together. Load again while a load is already running starts no second load and does not move the five-minute wait.

### Fixed

- Appearance: in a narrow dialog the example moves under the colour rows instead of being squeezed against them; the dialog compares its measured width divided by the zoom, stays stacked until a width is known, and redraws only when the layout crosses the limit.
- Sidebar: an odd terminal address such as `t-1` gets one of the ten photos instead of `worker-undefined`.

## [1.3.0] - 2027-01-02

### Added

- Appearance: the Colours dialog becomes **Appearance**, with Colours (Main, Second and a third own colour **Links** for link buttons and badges: link badges, Setup's links and the example in the dialog) and **Sounds**. Links has six swatches, a hex box, a link in the example and Back to the original (`#6B4FD8` light, `#C9C4FF` dark); its badge background is derived from it, and where it would read under 4.5:1 it is drawn lighter or darker keeping its hue, saving what was typed. Links inside messages keep the original colour; old saved colours without a link stay valid. The dialog takes the size its rows need, shrinks to fit a smaller window and the zoom (never wider than the window less a margin) and scrolls its body with the buttons below.
- Sounds: Herdr's own attention sounds for **Needs you** and **Done** (`sounds.blocked` and `sounds.done` in settings.json; a setting of all of Herdr), set from Appearance. Choose file… takes one MP3 (checked from its start and the frames that follow: ID3v1/APEv2 tags and zero padding at the end are fine; at most 5 MB; nothing leaves the computer); Play plays the chosen file before it is saved, else the one in use. On Save the file is copied to `<app home>/sounds/` as `meoworc-needs-you-<hash>.mp3` / `meoworc-done-<hash>.mp3` and its relative path written with the same careful settings.json edit as dark pages (copy first, setting second, CRLF and BOM kept, never on a file that is not JSON). A failed Save deletes only the copies it made and leaves the old sound working, and sweeps nothing; old `meoworc-…` copies no longer named are swept only after a successful write, from the settings just written, while a hand-written file is never deleted. Original removes only that key; `sounds.enabled` and unknown keys stay; a missing file is said so and Original offered; sounds off points to Herdr's Settings > Alerts; Cancel and a second Save wait while saving; uninstall leaves the sounds and says where.

### Changed

- Board: with Jira off, the Inbox and Pull requests card draws its items as the pages' list rows (kind or status badge and age, title, then source or repo #number · author), each a card with a line against the card behind it and a visible hover; still the five newest, in a list that scrolls inside the card with See more below.
- Sidebar: a space heading shows its name at the left, lined up with the workers' photos below, and the `-` / `+` button last at the right edge of every heading; a folded space's count and marks stand between them, and a long name truncates instead of pushing the button out.

### Fixed

- Links in messages on dark pages: the layout accent (#6B4FD8) sat on 1.2.0's dark highlight (#2E2B45) at 2.41:1; the highlight behind links in prose is the light #ECE9FD in dark pages too (4.72:1, as in light). Only the prose highlight changes; link badges keep their dark wash.
- Appearance: the example no longer cut at the normal window size; it stands beside the colours, the dialog takes the height it needs, and its body shows a scrollbar when the window is too small.
- Sidebar: **New space** starts a space at once as Herdr's own New space and `cmd-n` do, with no folder picker of its own.

## [1.2.0] - 2027-01-02

### Added

- Dark pages and own colours: a sun / moon button turns the pages dark, and a palette button opens Main and Second colours to choose; ink on them stays readable in light and dark, and light pages with the original colours look as in 1.1.1.
- Sidebar: each worker shows a drawn initial until its photo is drawn (its photo is chosen from the worker's terminal address, as before); C.A.T keeps its picture and the logo stays; screen readers get the worker's name and C.A.T. Spaces fold with `-` and open with `+` (kept across restarts), showing their worker count, a needs-you mark and a mark when one of their workers is open on Work. New worker and New space share the footer card beside a Setup icon, and the heading no longer runs under the icons.
- Board: with Jira off, the sprint card gives way to a card with what waits in the Inbox and the pull requests that ask for your review; a row opens the item.
- Windows (beta): the top bar draws its own window buttons where the system draws none (Windows and Linux); Git for Windows' Git Bash and Python 3 are found, key files get rights for you only with `icacls`, the preview starts Chrome, Edge or Brave, and a tab's brief gives the Git Bash and PowerShell forms of the commands.
- Setup: with No chosen for Jira or Slack, each step can open a new public issue on GitHub with what you use instead, the version of Meoworc and your system (it counts 1000 characters and keeps an emoji whole).

### Fixed

- Board: an install from 1.1.0 whose Jira was already off shows the new Inbox and reviews card after the update.
- Setup: the No / Yes group is only as wide as its two choices.

### Changed

- On Windows, Herdr's WSL mode (Setup says so once), network folders such as `\\server\share`, and Windows on ARM are not supported yet; a plan's network folder and a network vault are refused with a sentence.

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
