# Walls and Tails

Play online: https://walls-and-tails.j-zhivitsa.workers.dev/

> **Moved from GitHub Pages:** Saved games, settings, and the local Top 10
> leaderboard are stored per browser origin and do not transfer automatically
> from the former GitHub Pages URL.

Walls and Tails is a hand-drawn 6x6 torus strategy puzzle game for desktop and
mobile browsers. Every step grows a blocking countdown tail, outer edges wrap
around to the opposite side, and every captured target shifts the maze of red
walls.

<p align="center">
  <img
    src="packages/frontend/public/og-image.png"
    alt="Walls and Tails 6x6 torus strategy puzzle preview"
    width="760"
  />
</p>

## How to Play

### The Board

- **6x6 wrap-around grid:** Stepping past any outer border wraps to the opposite
  side of the board.
- **Red walls:** Walls block movement across their edge. A wall on an outer
  border is drawn on both opposite sides so blocked wraps stay visible from
  either edge.
- **Fair maze generation:** Every square touches at most 2 red walls, active
  walls cap at 30, and wall placement keeps the entire grid 2-connected so no
  single square splits open passages into isolated pockets.

### Countdown Trail

Each round begins with one active circle showing your starting step count
(starting at **3** in Round 1, with the opening target placed 2 to 3 steps
away). Each move onto an open square places a new active head numbered 1 lower
(`3 -> 2 -> 1 -> 0`). Every previous circle stays behind as a blocking tail for
the rest of the round.

### Capturing Targets

You can capture the green target only when your active head shows **2** or
**1**. Capturing clears your tail, updates the board's walls and next starting
count, awards points, and spawns a new target on another square.

The target's outer ring reflects whether it can be captured right now:

|                                                           Ring                                                            |  Active Head  | Meaning                                                                  |
| :-----------------------------------------------------------------------------------------------------------------------: | :-----------: | :----------------------------------------------------------------------- |
| <img src="e2e/__snapshots__/laptop/target-AddTailRemoveTwoWall.png" alt="Open target with solid green ring" width="40" /> |  `1` or `2`   | **Open:** Step onto the target to capture it and score.                  |
|      <img src="e2e/__snapshots__/laptop/target-locked.png" alt="Locked target with dashed green ring" width="40" />       | `3` or higher | **Locked:** Blocks movement until you count down to `2` or `1`.          |
|      <img src="e2e/__snapshots__/laptop/target-passive.png" alt="Passive target with muted sage ring" width="40" />       |      `0`      | **Reset phase:** Stepping through it resets the round without capturing. |

#### Target Pickups

|                                                              Icon                                                               | Effect                          | Red Walls | Next Starting Steps |
| :-----------------------------------------------------------------------------------------------------------------------------: | :------------------------------ | :-------: | :-----------------: |
|              <img src="e2e/__snapshots__/laptop/target-AddWall.png" alt="Add a red wall target icon" width="44" />              | **Add a red wall**              |   `+1`    |        Same         |
|           <img src="e2e/__snapshots__/laptop/target-RemoveWall.png" alt="Remove a red wall target icon" width="44" />           | **Remove a red wall**           |   `-1`    |        Same         |
| <img src="e2e/__snapshots__/laptop/target-AddTailRemoveTwoWall.png" alt="Longer tail, remove 2 walls target icon" width="44" /> | **Longer tail, remove 2 walls** |   `-2`    |        `+1`         |
|    <img src="e2e/__snapshots__/laptop/target-RemoveTailAddWall.png" alt="Shorter tail, add a wall target icon" width="44" />    | **Shorter tail, add a wall**    |   `+1`    |   `-1` (min `3`)    |

### 0-Step Reset

When your active head reaches **0**, your tail and the green target no longer
block movement (only red walls still block, and every square always keeps at
least 2 open sides). Moving from `0` clears your tail, spawns a new target, and
starts a fresh round with **+1** starting step (a longer tail next round) for
**0 points**, resetting your capture streak to `0`.

### Scoring

Each captured target awards up to **24 points**:

- **Depth-scaled base:** Starts at `+10` points and increases by `+1` every 5
  completed captures, capping at `+20` points from Capture 51 onward.
- **Capture streak:** Consecutive captures without a 0-step reset award `+1`
  (streaks 3–5) or `+2` (streaks 6+), displayed as an additive `+1`/`+2` badge
  in the HUD.
- **Fast bonus:** Capturing within a round's hidden step-scaled par window adds
  a flat `+2` **Fast** bonus. Opening the Main Menu, Settings, or Board Guide,
  switching tabs, or resuming via `Continue Game` skips only that single
  round's speed bonus without affecting your score or streak.

### Game Over

The game ends when your active head shows **1 or higher** and all four
orthogonal directions are blocked by red walls, your current tail, or a locked
target (`3+`).

## Controls

| Action                 | Keyboard             | Touch / Mouse                                                     |
| :--------------------- | :------------------- | :---------------------------------------------------------------- |
| Move one square        | Arrow keys or `WASD` | Swipe (touch, pen, or mouse drag) or tap/click an adjacent square |
| Go back / close dialog | `Escape`             | Tap **Back** / **Close**                                          |
| Toggle sound effects   | `M`                  | Open **Settings** (gear button)                                   |

## Screenshots

### Desktop

<table>
  <tr>
    <td align="center">
      <img
        src="e2e/__snapshots__/laptop/game-hud.png"
        alt="Active gameplay on desktop with HUD, mirrored wrap walls, countdown trail, and green target"
        width="400"
      />
      <br />
      <sub>Active gameplay with mirrored wrap walls and HUD</sub>
    </td>
    <td align="center">
      <img
        src="e2e/__snapshots__/laptop/board-guide.png"
        alt="Contextual Board Guide modal explaining the current step, active target, wrap edges, and target glyphs"
        width="400"
      />
      <br />
      <sub>Contextual <code>?</code> Board Guide tailored to the live board</sub>
    </td>
  </tr>
  <tr>
    <td align="center">
      <img
        src="e2e/__snapshots__/laptop/tutorial-board-1.png"
        alt="Interactive tutorial board demonstrating edge wrapping and countdown capture"
        width="400"
      />
      <br />
      <sub>Built-in 3-board interactive tutorial</sub>
    </td>
    <td align="center">
      <img
        src="e2e/__snapshots__/laptop/main-menu.png"
        alt="Hand-drawn Main Menu screen with New Game, Continue Game, Leaderboard, How to Play, and Settings"
        width="400"
      />
      <br />
      <sub>Main Menu in hand-drawn notebook style</sub>
    </td>
  </tr>
</table>

### Mobile

<table>
  <tr>
    <td align="center">
      <img
        src="e2e/__snapshots__/mobile-portrait/main-menu.png"
        alt="Mobile portrait Main Menu screen"
        width="220"
      />
      <br />
      <sub>Main Menu</sub>
    </td>
    <td align="center">
      <img
        src="e2e/__snapshots__/mobile-portrait/game-hud.png"
        alt="Mobile portrait gameplay screen with HUD and 6x6 board"
        width="220"
      />
      <br />
      <sub>Gameplay</sub>
    </td>
    <td align="center">
      <img
        src="e2e/__snapshots__/mobile-portrait/tutorial-board-1.png"
        alt="Mobile portrait interactive tutorial screen"
        width="220"
      />
      <br />
      <sub>Interactive Tutorial</sub>
    </td>
  </tr>
</table>

## Features

- **Guided onboarding:** Built-in 3-board interactive tutorial (_How to Play_)
  and an in-game `?` Board Guide synced to your current step and active target.
- **Offline-first PWA:** Installs on desktop and mobile, runs completely
  offline, auto-saves your active run, and tracks a local Top 10 leaderboard.
- **Procedural stationery audio:** Zero-asset Web Audio sound effects (pen taps,
  wall scratches, eraser swishes) with global `M` mute and
  `prefers-reduced-motion` support.
- **6 languages with instant switching:** English, Русский, Español, Português,
  Deutsch, and Français, applied immediately without reloading or interrupting
  an active run.
- **Accessible by design:** Keyboard navigation, forced-colors styling, WCAG
  contrast tokens, and screen-reader status announcements.

## Technical Documentation

Architecture details, game-engine invariants, persistence design, localization
guides, PWA/SEO verification, and developer commands live in the
[project Wiki](https://github.com/ezhivitsa/walls-and-tails-web/wiki):

- [Architecture & Codebase Map](https://github.com/ezhivitsa/walls-and-tails-web/wiki/Architecture)
- [Game Mechanics & Invariants](https://github.com/ezhivitsa/walls-and-tails-web/wiki/Game-Mechanics)
- [Rendering, Animations & Audio](https://github.com/ezhivitsa/walls-and-tails-web/wiki/Rendering-Animations-and-Audio)
- [Storage & State Management](https://github.com/ezhivitsa/walls-and-tails-web/wiki/Storage-and-State)
- [Localization (i18n)](https://github.com/ezhivitsa/walls-and-tails-web/wiki/Localization)
- [PWA, Boot Loader & SEO](https://github.com/ezhivitsa/walls-and-tails-web/wiki/PWA-Boot-Loader-and-SEO)
- [Development, Testing & Deployment](https://github.com/ezhivitsa/walls-and-tails-web/wiki/Development-and-Testing)

### Quick Start

```bash
bun install          # Install workspace dependencies
bun run dev          # Start local frontend Vite dev server
bun run dev:backend  # Start local Cloudflare Worker dev server
bun run test         # Run unit tests across shared, backend, frontend, and scripts
bun run build        # Typecheck all packages and build production bundle
```

## License

Licensed under the [GNU General Public License v3.0](LICENSE).
