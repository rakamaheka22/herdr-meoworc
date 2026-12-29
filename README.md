# Modern Bento for Herdr

A layout for the [Herdr](https://herdr.dev) app for running many coding agents from
one window: workers in a dark sidebar, a Board of live cards, and a full-size terminal
for whichever one you open.

![Drawing of the Board](layouts/modern-bento.svg)

- **Sidebar:** every space, tab and helper agent, with its status, task, latest commit and the
  time since its status changed. There are no tabs along the top and
  no close buttons; right-click a worker for Rename, Close and the rest.
- **Board:** agents by status, a list of every worker (most urgent first), how many are working, how many finished today, activity
  through the day, and the focused agent's live terminal.
- **Work:** the worker's terminal and splits, with Files and Changes beside them.

## Install

```sh
sh install.sh
herdr-app do layout.switch '{"name":"modern-bento"}'
```

This copies one layout and one mod into `~/.config/herdr-app` (or `HERDR_APP_HOME`). Your
other layouts, keys and settings are not touched. To go back, run the same command
with `"main"`, or press `cmd-shift-l` (`ctrl-shift-l` on Linux and Windows) for the next layout.
`ctrl-alt-shift-escape` always returns to Herdr's own layout.

Run `install.sh` again to update. It replaces the installed copy, so make changes here
rather than there. To remove it, switch to another layout and run `sh install.sh --uninstall`.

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

Next: a coordinator with an Inbox, then pull requests, issues and a Kanban board. The design
is in `docs/superpowers/specs`.

## Licences

Plus Jakarta Sans is under the SIL Open Font License; see `mods/modern-bento/fonts/OFL.txt`.
