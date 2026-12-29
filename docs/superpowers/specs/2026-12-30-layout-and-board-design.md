# Modern Bento for Herdr: layout and Board (step 1)

Status: waiting for approval.

## Why

One place to run many coding agents. The person talks to a coordinator, workers
run one per repo, and what needs a decision is visible at a glance. This step
builds the window that holds it, in the look of the Flux dashboard and the
"Modern Bento Grid" blueprint. It must be useful before any later step exists.

## Goals

- A new Herdr layout, `modern-bento`, beside the person's current one.
- All switching between workers happens in the sidebar: no tab bar, no `x`.
- A Board that shows live agent state in bento cards, with a live terminal card.
- A clicked worker gets a nearly full-size terminal.

## Non-goals (later steps, in order)

2. Coordinator prompt, Obsidian memory, Inbox (worker questions first)
3. PR, Issue and Kanban
4. Slack and Jira, which are not connected on this machine yet
5. Ringkasan, and token cost anywhere in the UI

## It has failed if

- Any number on screen is made up, or a menu item leads nowhere.
- A running terminal becomes unreachable because it has no sidebar row.
- The person's current layout, keys or settings change.
- Private names, paths or terminal contents end up in this public repo.

## Approaches

| Approach | Trade-off |
|---|---|
| **A. Herdr layout made of separate blocks (chosen)** | Native terminals and splits; pages can be added. More parts. |
| B. One mod that draws everything | Closest to Flux, but terminal switching and splits must be rebuilt. |
| C. Recolour the current layout | Quickest, but keeps the tabs and looks least like Flux. |

The person chose A.

## The window

```
┌──────────┬───────────────────────────────────────────────┐
│ ● ● ●    │  Board                     ( Search ⇧⌘P ) (2) │  top bar
│ ✚ bento  │ ┌───────────────┐ ┌──────────┐ ┌────────────┐ │
│          │ │ Agents        │ │ Active   │ │ Activity   │ │
│ (Board 2)│ │ 6 agents      │ │ 3  of 6  │ │  ·  ●      │ │
│          │ │   ◯◯          │ ├──────────┤ │  ● ●●  ●   │ │
│ WORKERS  │ │    ◯          │ │ Finished │ │ ●●●●● ●●   │ │
│ web      │ │ Working ▬▬▬── │ │ 4  today │ └────────────┘ │
│  ▸ login │ │ Needs you ▬── │ └──────────┘                │
│  ▸ shell │ │ Idle  ▬▬───── │ ┌─────────────────────────┐ │
│ api    1 │ │               │ │ Claude Code · web       │ │
│┌─ lime ─┐│ │               │ │ > live terminal         │ │
││ 2 need ││ │               │ │                         │ │
││(+ New )││ └───────────────┘ └─────────────────────────┘ │
│└────────┘│                                               │
└──────────┴───────────────────────────────────────────────┘
```

### Shell

- Charcoal frame and a 240px sidebar around a rounded light-grey canvas.
- No system title bar. The macOS window buttons sit above the logo; the space
  kept for them goes away in full screen. The logo row and top bar drag the window.

### Sidebar, top to bottom

1. **Logo:** a small original mark and "bento". Not the Flux logo.
2. **Menu:** only pages that work, so just Board. The active page is a white pill.
   Its lime badge counts agents that need the person, and is hidden at zero.
3. **Workers:** every space, with every one of its tabs under it, including plain
   shells. A row shows the program icon, name and status. Clicking opens it on
   the Work page. Right-clicking opens Herdr's own menu, which is where Close is.
   The order shown is also the order used by the next/previous agent keys.
   The list scrolls. Machine names show only when there is more than one machine.
4. **Lime card:** how many agents need the person, or "All clear", with a dark
   **New worker** pill that opens Herdr's own new-tab menu. A small gear opens
   Settings.

### Top bar

- **Left:** page title: "Board", or the worker's name and git branch.
- **Right:** a white search pill that opens the command palette, and a bell with a
  count. The bell goes to the agent that has waited longest.
- **On Work only:** Files and Changes pills, opening Herdr's panels beside the terminal.

### Board cards

| Card | Shows | Source |
|---|---|---|
| Agents (tall, left) | Total; overlapping bubbles for working (lavender), idle (charcoal), needs you (lime); a pill bar for each | live |
| Active | Agents working now, out of all agents | live |
| Finished today | Times an agent went from working to done or idle since midnight | recorded |
| Activity | Dot matrix: 12 two-hour columns for today, dots for status changes | recorded |
| Terminal (dark, bottom) | The focused agent, or the first one | live |

- A finished agent the person has not looked at counts as idle in the bubbles, and
  its sidebar row has a lime dot.
- Zero-count bubbles are not drawn. With no agents, the card says so and offers New worker.
- With no agent, the terminal card says "No agent running" and offers New worker.
- The card is titled with that agent's real name. It is not called Coordinator
  until step 2 creates one.
- Below about 1000px of canvas width, Activity is hidden so the terminal stays usable.

### Recorded numbers

Herdr reports the present, not the past. The sidebar therefore records status
changes while this layout is open. **Both recorded cards start empty, and miss
whatever happens while another layout is showing.** Records hold only a time and
the kind of change, never names or terminal text. They stay in Herdr's local
storage for 14 days.

### Work page

The shown tab with its normal splits, on a charcoal surface. A slim pane header
shows program, folder, branch and status. No close button.

### Switching pages

- Clicking a worker selects its tab, then shows Work. Clicking Board shows Board.
- If the shown tab changes another way (keys, palette, a notification), the
  sidebar notices and shows Work.
- Changing page moves the keyboard to the terminal that is visible there. Typing must
  never reach a hidden terminal.

## Look

| Role | Colour |
|---|---|
| Frame, sidebar, terminals, dark card | `#1E1E1E` |
| Canvas | `#E8E9EB` |
| Cards, active menu item, search | `#FFFFFF` |
| Lime accent, with charcoal text on it | `#D4EE5B` |
| Lavender | `#B9B3F8` |
| Muted text | `#8A8D93` |

- Muted grey is weak on white, so small labels on white use a darker grey, `#63666B`.
- Terminals stay charcoal. Herdr applies one theme per layout, so the theme is dark
  and the light cards bring their own colours. Herdr's menus and dialogs are dark too.
- UI font: Plus Jakarta Sans, shipped with its licence. The terminal font is unchanged.
- KPI numbers are large and tight, with small muted units.
- Cards have a 22px radius and 12px gaps; controls are full pills. Terminal corners
  may be limited to 13px (see the checks below).
- Icons are thin outlines in a light-grey circle.

## Structure

```
layouts/modern-bento.json      window tree and theme
layouts/modern-bento.svg       drawn preview, not a screenshot
mods/modern-bento/
  mod.json                     "place": "none"
  main.js                      picks the part from props: sidebar, topbar, card, pane header
  sidebar.js topbar.js cards.js pane.js
  charts.js                    bubbles, pill bars, dot matrix
  model.js                     counts and recorded history, no drawing
  palette.js                   colours and sizes
  icons/ fonts/                fonts include the licence
install.sh
README.md
```

- One mod folder with parts, as Herdr's own sidebar does, so the parts can share code.
  Each card is still its own block in the layout.
- Board and Work are two children of a `stack`. Later pages are added there.

### Install script

- Copies the mod, then the layout, into `~/.config/herdr-app`, or `HERDR_APP_HOME` if set.
- Refuses to overwrite a layout or mod folder of the same name that it did not install.
- Does not touch other layouts, `keys.json` or `settings.json`, and does not switch layouts.
- `install.sh --uninstall` removes only what it installed.

## Check first, before building on it

| Question | If not |
|---|---|
| Can a terminal sit inside a card with a 22px radius? | Use 13px corners on terminals. |
| Can the keyboard be moved to the Board's terminal card? | Clicking the card opens Work instead. |
| Does a terminal redraw cleanly when its size changes between pages? | Same: the card opens Work on click. |
| Can a second Herdr with its own home be used for development? | Ask before switching the live window. |

A second Herdr may share the same running terminals, so testing never closes,
renames or types into the person's existing ones.

## Done when

- `herdr-app check` passes and `herdr-app status` shows no errors.
- Screenshots of Board and Work match this design at full size and at 1200px wide.
- Every tab is reachable from the sidebar, and next/previous agent follows its order.
- States checked: no agents, one, many, one needing the person, full screen.
- `model.js` has tests for counts, midnight rollover and the 14-day limit.
- Switching back to the old layout shows it unchanged, and uninstall leaves nothing behind.

## Left to the builder

Exact spacing, icon drawings, bubble placement, motion (subtle, native only) and wording.
