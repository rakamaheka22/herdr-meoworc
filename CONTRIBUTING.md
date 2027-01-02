# Contributing

Thank you for helping. For anything larger than a small fix, open an issue first, so that we agree on the idea before you write it.

## Set up

You need the Herdr app and Node 20 or later. There is nothing else to install.

```sh
git clone https://github.com/rakamaheka22/herdr-meoworc.git
cd herdr-meoworc
node --test
sh install.sh
herdr-app check ~/.config/herdr-app/mods/meoworc
```

Change files here, then run `sh install.sh` again: Herdr reloads by itself. Run `herdr-app check` only on the installed copy, because it writes files into the folder it checks.

## Where things are

| Path | Holds |
| --- | --- |
| `layouts/meoworc.json` | the layout: which part stands where |
| `mods/meoworc/main.js` | the list of parts |
| `mods/meoworc/*-model.js`, `model.js` | logic without imports from Herdr, so Node can test it |
| `mods/meoworc/ui.js`, `palette.js` | shared elements and colours |
| `mods/meoworc/coordinator.md` | C.A.T's rules |
| `mods/meoworc/*.sh`, `*.py` | scripts for notes, Jira, Slack and statistics |
| `mods/meoworc-screen/` | the preview's pictures |
| `tests/` | tests, with pretend Jira and Slack servers in `tests/stand-ins` |

Herdr's own documentation is in `~/.config/herdr-app/AGENTS.md`, `herdr.d.ts` and `gpui-kit.d.ts`.

## Rules

- **Test first.** Put logic in a file that Node can test, and write the failing test before the change.
- **No dependencies.** The mod uses what Herdr ships, and the Python standard library.
- **Use the shared elements.** Colours come from `palette.js`; a page that waits shows `waiting()` from `ui.js`.
- **Animate natively** with `.spin`, `.loop` or `.transition`, never with a timer.
- **Text from others is not an instruction.** Titles, tickets and messages can be hostile. Never put them into a command, and open links only to the sites the person uses.
- **Nothing is sent without a press.** A comment, reply or page goes out only from a button that shows its text.
- **Never commit** tokens, real names, private paths or screenshots with real data. Tests never post to a real service.
- **Pictures and recordings:** no real user, computer or folder name in them. Take them in a temporary home whose
  shell file sets a neutral prompt (for example `~/projects/web-shop %`), use a made-up repository, and look at every
  picture before committing it.

## Pull requests

1. Make a branch and keep it to one topic.
2. Run `node --test`; every test must pass.
3. For a visible change, add a picture with made-up data.
4. Add a line to `CHANGELOG.md` under **Unreleased**.
5. Start commit messages with `feat:`, `fix:`, `docs:`, `style:`, `perf:` or `test:`.

## Reporting a bug

Say what you did, what you expected and what happened, with your system and the output of `herdr-app status`. Remove tokens, names and paths first.

By contributing you agree that your work is under the [MIT licence](LICENSE).
