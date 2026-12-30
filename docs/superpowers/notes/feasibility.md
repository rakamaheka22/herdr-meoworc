# Feasibility results

Checked in a separate Herdr window with its own core (`HERDR_APP_HOME`, `HC_SESSION`
and scratch `XDG_*` paths, `HC_TERMINAL_ID` unset). Keep the paths short: the core's
socket path is limited to 103 bytes on macOS.

| Question | Result |
|---|---|
| Terminal inside a 22px card | Yes. `radius` plus 14px `padding` on a same-coloured column. The 13px limit is only for `corners`. |
| Keyboard on the Board | Herdr focuses the visible agent block by itself, changing the shown tab to that agent's. |
| Resizing between pages | Clean at both sizes with a line-based program. |
| `run("layout.select")` from `render` | Works. |
| Sibling imports | Work. |

Consequences:

- Arriving on the Board can change the tab once, on its own. That change must not open Work.
- A plain shell picked while on the Board is replaced by the agent at once, so opening
  Work must also select that tab again.
- With no agents, nothing on the Board takes the keyboard, so the mod must, or typing
  reaches a hidden shell.
- `layout()` is null during `herdr-app check`.
- Fake agent for tests: print `ESC ] 7501 ; state=working:app=claude-code ESC \`.
