# Walls and Tails

Play online: https://walls-and-tails.j-zhivitsa.workers.dev/

Hand-drawn 6x6 torus puzzle game in TypeScript, Vite, Bun, HTML5 Canvas, React,
and Redux Toolkit (for non-game UI screens).

## Game Rules

- **6x6 torus board:** Stepping past any outer edge wraps around to the opposite
  side of the grid (36 cells, 72 undirected edges).
- **Countdown trail:** Each round starts with a single active head numbered
  `startSteps` (initially `3`, with the opening target placed 2–3 steps away so
  Round 1 is always directly capturable). Every move onto an open cell appends a
  new head numbered `head.number - 1`; previous circles remain as blocking tail
  cells for the rest of the round.
- **Target capture & scoring:** You can capture the green target only when the
  active head shows `1` or `2` (a `0` head can still step through it to reset
  without capturing). Capturing clears the trail, increments `captures` and
  `round`, applies the target's wall/`startSteps` mutation, spawns a new target
  on one of the 35 non-head cells, and awards up to `15` points from a `+10`
  base plus two bounded bonus layers:
  - **Base capture:** `+10` points.
  - **Capture streak (`captureStreak`):** Consecutive captures without a
    `0`-step reset award `+0` (`×1`), `+1` (`×2`), `+2` (`×3`), or `+3`
    (`×4+`), shown as a compact `×N` badge in the HUD starting at `×2`.
  - **Hidden step-scaled time bonus:** Capturing within the round's hidden
    affine par window (`1800 + 450 * startSteps` ms for desktop/keyboard, mouse
    drags, or unknown/omitted pointer types; `2200 + 600 * startSteps` ms for
    pure touch or pen swipe rounds, latching to desktop par if any
    non-touch/pen move occurs during that round) awards a flat `+2` `Fast`
    bonus. Opening Main Menu, `?` Board Guide, hiding the tab, or resuming via
    `Continue Game` forfeits only that single in-progress round's time bonus
    without affecting `score`, `captures`, `captureStreak`, or `bestStreak`.
- **Turn-driven feedback & summary:** Each capture displays an out-of-flow
  `ScoreNotice` breakdown pill (`+12 · Fast`, `+15 · ×4 · Fast`) that stays
  visible until the next non-capture move or screen/modal change; `Game Over`
  summarizes `Final score`, `Targets`, and `Best streak`.
- **0-step reset:** Moving from a `0` head is never blocked by your tail or the
  target (only by walls). It clears the trail, resets `captureStreak` to `0`,
  increments `round` and `startSteps` by `1` without scoring, and re-rolls the
  target.
- **Wall invariants & target economy:** Every cell touches at most 2 walls (so
  step `0` always has at least 2 open sides), new wall additions cap at 30
  unique active walls, and all 36 cells stay biconnected (2-vertex-connected) so
  blocking any single cell never splits open passages into disconnected islands.
  Target spawns follow a `[2, 18, 24, 30]` probability curve: fewer than 2 walls
  forces `AddWall`, `30` or more walls or topological saturation forces
  `RemoveWall` (`-1` wall) so subsequent pickups visibly update the board, and
  `startSteps <= 3` shifts `RemoveTailAddWall` weight onto `AddWall` on weighted
  rolls. Resumed legacy saves remain loadable (a queued wall-adding target on a
  restored saturated or cut-vertex board still no-ops its wall add before the
  next spawn forces `RemoveWall`).
- **Game Over:** Occurs when `head.number >= 1` and all 4 orthogonal directions
  are blocked by walls, your current tail, or an unseizable target (`>= 3`).

### Target Pickups

| Target (`TargetType`)  | Visual Glyph        | Wall Change | `startSteps` Change                 |
| ---------------------- | ------------------- | ----------- | ----------------------------------- |
| `AddWall`              | Red `+`             | `+1`        | `0`                                 |
| `RemoveWall`           | Red `-`             | `-1`        | `0`                                 |
| `AddTailRemoveTwoWall` | Black `+`, Red `--` | `-2`        | `+1`                                |
| `RemoveTailAddWall`    | Black `-`, Red `+`  | `+1`        | `-1` (min `3`; legacy `1`/`2` kept) |

### Canonical Wall Edges

Every edge between two adjacent cells is stored once as either `TOP` or `RIGHT`
to prevent duplicate or asymmetric wall state:

```text
           TOP of (r, c)
       +-------------------+
       |                   |
RIGHT  |                   |  RIGHT of (r, c)
of     |      (r, c)       |
(r,c-1)|                   |
       +-------------------+
          TOP of (r+1, c)
```

The 12 outer wrap edges (`row === 0` with `TOP`, `col === 5` with `RIGHT`) are
drawn on both opposite borders of the canvas so wrap-around barriers stay
visible from either side.

## Domain Glossary

| Term           | Meaning                                                             |
| -------------- | ------------------------------------------------------------------- |
| `startSteps`   | Round starting countdown budget (legacy enum names call this Tail). |
| `steps` / head | Ordered circles placed in the current round; last entry is head.    |
| `WallEdge`     | Canonical undirected wall `{ row, col, side }` (`TOP` or `RIGHT`).  |
| 0-step reset   | Moving from head `0` to clear the trail, add `+1` step, no score.   |

## Codebase Map

| Path                                  | Responsibility                                                          |
| ------------------------------------- | ----------------------------------------------------------------------- |
| `src/game/index.ts`                   | Public API for renderer, input, storage, tutorial, UI, app, and E2E.    |
| `src/game/types.ts`                   | Core domain types, enums, and `FIELD_ROWS` / `FIELD_COLS` (`6`).        |
| `src/game/grid/`                      | 6x6 torus coordinates, stepping, and Manhattan distance.                |
| `src/game/walls/`                     | 72-edge wall graph, degree-2 & 30-wall caps, Tarjan 2VC, add/remove.    |
| `src/game/targets/`                   | Target effects, `[2, 18, 24, 30]` curve, pressure valve, and spawning.  |
| `src/game/scoring/`                   | Pure `+10` base, streak (`+0..+3`), and affine step-scaled par scoring. |
| `src/game/engine/`                    | Pure move primitives, `canContinueSavedGame`, `resolveMove`, & `move`.  |
| `src/tutorial/`                       | 3 curated V4-legal tutorial boards, step machine, & static annotations. |
| `src/i18n/index.ts`                   | Public barrel for typed 6-locale catalogs, plurals, & locale matching.  |
| `src/i18n/locales/`                   | Static typed `en`, `ru`, `es`, `pt`, `de`, and `fr` message catalogs.   |
| `src/renderer/index.ts`               | Public `createBoardCanvas(canvas, stage)` facade, animations, & layout. |
| `src/renderer/animation/`             | Keyed animation timeline, generic track pools, and easing curves.       |
| `src/renderer/animationDriver.ts`     | On-demand `rAF`, `prefers-reduced-motion`, and visibility clock driver. |
| `src/renderer/theme.ts`               | Hand-drawn color palette (`BOARD_THEME`) and `SEED_NAMESPACE`.          |
| `src/renderer/viewport.ts`            | Responsive square 6x6 layout math, offscreen surface, & ResizeObserver. |
| `src/renderer/backdropCache.ts`       | Static physical-pixel offscreen bitmap cache for paper grain & grid.    |
| `src/renderer/wallGeometry.ts`        | Shared canonical and mirrored torus wrap wall segment geometry.         |
| `src/renderer/boardRenderer.ts`       | Z-order orchestrator (grid, walls, target, tail, tracks, & overlays).   |
| `src/renderer/entities/grid/`         | Paper grain backdrop and 5+5 blue interior lines of the 6x6 grid.       |
| `src/renderer/entities/wall/`         | Red walls, deduplication, clip draw-in, fade-out, & stroke seeds.       |
| `src/renderer/entities/target/`       | Green target ring, 4 glyphs, capture pop, spawn sweep, and seeds.       |
| `src/renderer/entities/tail/`         | Numbered tail circles, gliding/recoil head, fading trail, and seeds.    |
| `src/renderer/entities/overlay/`      | Static wall spotlights, interior/wrap path arrows, & cell focus rings.  |
| `src/renderer/sketch/noise/`          | Mulberry32 PRNG, smooth cosine noise, taper, and ink profile.           |
| `src/renderer/sketch/line/`           | Multi-pass crooked line stroke generator.                               |
| `src/renderer/sketch/circle/`         | Multi-pass wobbly solid and dashed circle stroke generators.            |
| `src/renderer/sketch/pen/`            | Canvas2D ink ribbons, alpha/clip scopes, bitmap blit, tint, & text.     |
| `src/input/index.ts`                  | Public `createInputController` facade and capability-gated contracts.   |
| `src/input/types.ts`                  | Input event enum and narrow pointer, keyboard, and capability types.    |
| `src/input/inputController.ts`        | DOM listener lifecycle (`attach`/`detach`) and capability gating.       |
| `src/input/swipe/`                    | CSS-pixel swipe classification, edge guard, and single-pointer tracker. |
| `src/input/keyboard/`                 | Arrow/WASD movement, `Escape`, `KeyM` sound toggle, & modifier filters. |
| `src/storage/index.ts`                | Public CQRS `createGameStorage`, databases, repositories, and types.    |
| `src/storage/types.ts`                | Shared persistence types, enums, and `LeaderboardEntry`.                |
| `src/storage/guards.ts`               | Shared safe-integer, plain-object, and ISO-8601 UTC timestamp guards.   |
| `src/storage/gameStorage.ts`          | Composition root wiring `Database`, repositories, and CQRS buses.       |
| `src/storage/commands/`               | CQRS write side: `CommandType`, `CommandBus`, and `handlers/` files.    |
| `src/storage/queries/`                | CQRS read side: `QueryType`, `QueryBus`, and read-only `handlers/`.     |
| `src/storage/db/`                     | Unified `Database` interface and transparent `FallbackDatabase`.        |
| `src/storage/db/indexedDb/`           | IndexedDB engine (v1 stores, `by_score` index, atomic transactions).    |
| `src/storage/db/localStorage/`        | `localStorage` engine (versioned JSON envelopes, staged rollback).      |
| `src/storage/db/memory/`              | In-memory last-resort database engine (Map-backed, staged rollback).    |
| `src/storage/gameState/`              | `GameStateRepository`, tutorial dismissal flag, & wall-graph validator. |
| `src/storage/leaderboard/`            | `LeaderboardRepository` and Top-10 stable ranking rules.                |
| `src/storage/preferences/`            | `PreferencesRepository` for persisted `locale` and `sound` settings.    |
| `src/ui/index.ts`                     | Public React UI host (`mountReactGameUi`), view contracts, and DTOs.    |
| `src/ui/types.ts`                     | `BaseScreen`, `ActiveModal`, `GameUi`, `LeaderboardEntryDto`, & views.  |
| `src/ui/context/`                     | React `UiCallbacksProvider`, `useUiCallbacks`, and callback bridge.     |
| `src/ui/components/`                  | React UI components with colocated typed `*.module.css` modules.        |
| `src/ui/components/boardGuide/`       | Contextual Board Guide modal `<dialog>` (`?`) and scoped CSS Module.    |
| `src/ui/components/button/`           | Shared hand-drawn `SketchButton` component and scoped CSS Module.       |
| `src/ui/components/dialog/`           | Shared hand-drawn `SketchDialog` modal `<dialog>` wrapper + CSS Module. |
| `src/ui/components/hud/`              | React Game HUD (`Score`, `×N` streak, Settings, `?`, Menu, & Reload).   |
| `src/ui/components/menu/`             | React Main Menu (game, `Leaderboard`, `How to Play`, & Settings).       |
| `src/ui/components/menuEmblem/`       | Hand-drawn 2x2 SVG emblem rendered inside Main Menu + CSS Module.       |
| `src/ui/components/gameOver/`         | React modal `<dialog>` Game Over overlay (`Targets` & `Best streak`).   |
| `src/ui/components/leaderboard/`      | React Top-10 Leaderboard (10 rows + Back) and colocated CSS Module.     |
| `src/ui/components/scoreNotice/`      | Out-of-flow turn-driven capture breakdown pill & polite live region.    |
| `src/ui/components/settings/`         | Full-screen `SettingsScreen` & modal `SettingsDialog` shells.           |
| `src/ui/components/settingsControls/` | Pure leaf instant-apply Sound switch & Language `<select>` controls.    |
| `src/ui/components/tutorial/`         | Slot-substituted `TutorialChrome` banner/sidebar and scoped CSS Module. |
| `src/ui/components/shell/`            | Root `GameUiShell`, polite status region, & CSS Module around canvas.   |
| `src/ui/components/icons/`            | Hand-drawn SVGs (Back, Hint, Menu, Reload, Settings, & Sound icons).    |
| `src/ui/components/targetGlyphIcon/`  | Hand-drawn SVG target glyph badges (`+`, `-`, `-+`, `+ / --`).          |
| `src/ui/hooks/`                       | Shared React UI hooks (`useScreenFocus` one-shot screen focus).         |
| `src/ui/state/`                       | Redux Toolkit UI slice, derived selectors, and `GameUi` dispatch API.   |
| `src/ui/utils/`                       | Pure date, leaderboard, score, sound, tutorial, & Board Guide helpers.  |
| `src/app/index.ts`                    | Public `createGameApp` router, `GameClock`, & `AppLifecycle` types.     |
| `src/app/preferenceWriteQueue.ts`     | Generic coalescing async write queue shared by `sound` & `locale` sync. |
| `src/app/screenHandlers.ts`           | Exhaustive per-`BaseScreen` scene handlers (capabilities, exit, moves). |
| `src/app/moveSound.ts`                | Shared storage-blind mapping from `MoveOutcome` to `SoundPlayer` SFX.   |
| `src/app/playSession.ts`              | Live run controller, round par timer, CAS writes, & lifecycle hooks.    |
| `src/app/playSessionListeners.ts`     | Synchronous move-SFX and HUD score/notice listeners for play sessions.  |
| `src/app/tutorialController.ts`       | Storage-blind 3-board tutorial controller, animations, SFX, & overlays. |
| `src/pwa/index.ts`                    | Public barrel for SW registration and `sw.js` source generation.        |
| `src/pwa/registerServiceWorker.ts`    | Pure, DOM-free Service Worker registration helper (`updateViaCache`).   |
| `src/pwa/serviceWorkerSource.ts`      | Deterministic precaching `sw.js` generator with repo-scoped caches.     |
| `src/audio/index.ts`                  | Narrow public barrel for browser SFX, gesture unlock, and audio API.    |
| `src/audio/types.ts`                  | `SoundPlayer`, `SoundEvent` union, `SoundEventType` enum, and ports.    |
| `src/audio/soundRecipes.ts`           | Pure stationery SFX recipes, cooldowns, & pink/brown noise synthesis.   |
| `src/audio/webAudioSoundPlayer.ts`    | Zero-asset Web Audio player with iOS unlock, limiter, & voice cap.      |
| `src/audio/gestureUnlock.ts`          | Pure capture-phase `pointerdown`/`keydown`/`click` unlock decorator.    |
| `src/audio/browserAudioAdapter.ts`    | Narrow browser adapter for `AudioContext`, `audioSession`, & document.  |
| `src/styles/main.css`                 | Global palette tokens, viewport resets, and no-JS fallback styles.      |
| `src/dev/index.ts`                    | Public barrel for quarantined E2E bridges (tree-shaken in prod).        |
| `src/dev/boardTestHook.ts`            | Quarantined E2E `board:render` bridge (tree-shaken in prod).            |
| `src/dev/appTestHook.ts`              | Quarantined E2E `app:test` bridge (tree-shaken in prod).                |
| `src/domIds.ts`                       | Shared DOM element IDs and `data-testid` constants across UI and E2E.   |
| `src/main.ts`                         | Browser bootstrap mounting `createGameApp` (or bare board E2E mode).    |
| `tests/`                              | Bun test preloads registering Happy DOM and Testing Library cleanup.    |
| `public/`                             | Static PWA manifest, SVG favicon, PWA icons, and 1200x630 OG card.      |
| `scripts/generateOgImage.sh`          | Offline generator for the 1200x630 PNG24 card at `public/og-image.png`. |
| `scripts/generatePwaIcons.sh`         | Offline generator for `public/icons/*.png` from `public/favicon.svg`.   |
| `scripts/inlineCssPlugin.ts`          | Vite build-time plugin inlining emitted CSS into `dist/index.html`.     |
| `scripts/perfBenchmark.ts`            | Opt-in real wall-clock Chromium Canvas2D & persistence benchmark CLI.   |
| `scripts/perfBenchmarkHelpers.ts`     | Pure 30-wall/16-tail fixtures, CDP trace parser, stats, & MD formatter. |
| `scripts/pwaPrecachePlugin.ts`        | Vite build-time plugin hashing assets & emitting versioned `sw.js`.     |
| `scripts/seoConfig.ts`                | Shared SEO constants, `VITE_SITE_URL` normalizer, & sitemap/robots.     |
| `scripts/seoPlugin.ts`                | Build-only Vite plugin rewriting SEO URLs & emitting sitemap/robots.    |
| `scripts/svgRasterizer.sh`            | Shared SVG rasterizer & PNG24 helper sourced by icon/OG generators.     |
| `scripts/verifyProdBundle.mjs`        | Verifies `dist/sw.js`, E2E markers, boot loader, CSS, PWA, & SEO.       |
| `e2e/`                                | Playwright visual, UI, boot-loader, animation, PWA, & SEO E2E tests.    |

## Localization (`src/i18n/`)

Walls and Tails supports **zero-reload, on-the-fly locale switching** across all
screens without unmounting Canvas2D or losing an active run:

- **Typed catalogs & locale resolution (`src/i18n/`):** Compile-time-verified
  `MessageCatalog` modules (`src/i18n/locales/en.ts`, `ru.ts`, `es.ts`,
  `pt.ts`, `de.ts`, `fr.ts`) use native `Intl.PluralRules` and
  `Intl.DateTimeFormat` for grammar-accurate pluralization and dates. At
  startup, `src/main.ts` reads `savedLocale`
  alongside `soundEnabled` and `savedGame` in one `QueryType.GET_STARTUP_STATE`
  transaction, resolves `initialLocale` via `resolveInitialLocale` (explicit
  saved preference > browser `navigator.languages` > `Locale.EN`), syncs
  `document.documentElement.lang` and `document.title`, and preloads Redux
  (`mountReactGameUi(..., { initialLocale })`) to prevent frame-1 English flash.
- **Live switching & persistence:** Both the Main Menu Settings screen
  (`BaseScreen.SETTINGS`, opened via `#menu-settings`) and the in-game Settings
  modal dialog (`ActiveModal.SETTINGS`, opened via `#hud-settings`) share one
  instant-apply Settings view (Sound toggle + Language `<select>` dropdown
  populated from `SUPPORTED_LOCALES` / `LOCALE_AUTONYMS`) with no Save button.
  `GameApp` updates Redux (`ui.setLocale`) and `document` metadata
  optimistically without triggering `busy`, resetting input, or tearing down
  `#game-canvas`, and persists `CommandType.SET_LOCALE` asynchronously through
  the shared `PreferenceWriteQueue` (`IndexedDB -> localStorage -> Memory`,
  isolated under `walls_and_tails:locale`).

### Adding a New LTR Language

1. Add a new canonical enum member to `Locale` in `src/i18n/types.ts` and
   register its display order, autonym, and BCP-47 date tag in
   `src/i18n/localeMetadata.ts`.
2. Create `src/i18n/locales/<code>.ts` exporting a `MessageCatalog` object
   (TypeScript enforces exhaustive coverage of every key and formatter) and
   register it in `src/i18n/catalog.ts`.
3. Add catalog, pluralization, date, and resolution assertions in
   `src/i18n/catalog.test.ts`, `src/i18n/plural.test.ts`,
   `src/i18n/localeResolution.test.ts`, and `src/ui/utils/formatDate.test.ts`,
   and verify text-expansion layout safety across `mobile-portrait`,
   `mobile-landscape`, and `laptop` in `e2e/i18n.spec.ts` (scoping any
   language-specific CSS overrides to `:lang(<code>)` so English golden
   snapshots stay unchanged).

## Animations & Synthesized SFX

Live gameplay and interactive tutorial moves fan pure engine `MoveOutcome`
transitions (`src/game/engine/`) to both the Canvas2D animation engine and the
zero-asset Web Audio synthesizer (while off-path and already-complete tutorial
inputs stay silent and non-animated), keeping non-move transitions (`New Game`,
`Continue Game`, `Reload`, `Main Menu`, and tutorial board loads/advances) on
synchronous resting `board.render(state)`:

- **Keyed Canvas2D animation engine (`src/renderer/animation/` &
  `src/renderer/animationDriver.ts`):** `BoardCanvas.animateMove(outcome)`
  drives non-blocking parallel tracks on demand via `requestAnimationFrame`
  (zero idle rAF loop) using logical 6x6 board coordinates so mid-animation
  resizes re-project accurately. Tracks cover orthogonal and clipped dual-ghost
  torus-wrap head glides (~110 ms), blocked-move recoil and non-color-only
  blocker highlights (wall, tail, or locked-target cue with zero storage
  writes), last-write-wins keyed wall clip-wipe draw-ins and ink fade-outs,
  captured target pops, target spawn sweeps, and cleared-tail ghost fades.
  Rapid consecutive moves replace the head track immediately while letting
  parallel wall/target/tail tracks finish cleanly, and lethal moves open
  `GameOverDialog` immediately while the final step settles behind the
  translucent paper veil.
- **`prefers-reduced-motion: reduce`:** Observed dynamically via
  `matchMedia('(prefers-reduced-motion: reduce)')` (plus `visibilitychange`
  snapping on background tabs). Under reduced motion, all spatial glides,
  recoils, pops, sweeps, and fades snap immediately to their resting state,
  leaving only a gentle non-color-only blocker highlight on rejected moves.
- **Zero-asset Web Audio stationery SFX (`src/audio/`):** Procedural Web Audio
  synthesis renders pen-nib taps (with subtle pitch lift on torus wraps), low
  muted blocked thuds, target capture chimes with staggered red-pen wall
  scratches or rubber-eraser swishes driven by actual wall deltas, neutral
  0-step page-clear brushes, a resolving Game Over cadence trailing ~80 ms
  after the lethal step, and a soft confirmation tick on `OFF -> ON` toggles
  (silence on `ON -> OFF`). All voices share a pre-synthesized deterministic
  pink/brown noise buffer, master limiter, 8-voice cap, per-category cooldowns,
  and `onended` node cleanup.
- **iOS unlock & `GameStorage` mute persistence:** `src/main.ts` preloads
  `QueryType.GET_STARTUP_STATE` once from `GameStorage`
  (`IndexedDB -> localStorage -> Memory`, isolated under
  `walls_and_tails:sound`) in a single bounded read transaction (guarded by
  `IndexedDbDatabase` open/snapshot timeouts with stall suppression and a
  preload fallback timeout) before
  mounting React and attaching gesture-unlock listeners, then registers the
  Service Worker once wiring succeeds. Passing preloaded `initialSoundEnabled`
  into `mountReactGameUi`, `createBrowserSoundPlayer`, and `createGameApp`
  (and `initialCanContinue` into `createGameApp`) prevents frame-1 `ON -> OFF`
  flicker and avoids a second startup snapshot; moving sound persistence from
  the legacy `walls_and_tails:sound_enabled` key is an intentional one-time
  reset for previously muted sessions. Toggles persist asynchronously through
  `CommandType.SET_SOUND_ENABLED` (so a toggle made immediately before closing
  or reloading the tab may not persist before unload), while
  `bindSoundGestureUnlock` (passive capture-phase `pointerdown`, `keydown`, and
  `click` listeners) unlocks/resumes `AudioContext` before async transitions.
  The Web Audio player (`WebAudioSoundPlayer`) sets
  `navigator.audioSession.type = 'ambient'` where supported, recovers iOS
  `'interrupted'`/`'suspended'` states, and suspends audio when hidden
  (resuming opportunistically when returning to foreground).
- **Settings controls, `KeyM`, & accessible feedback:** A single hand-drawn
  gear icon (`SettingsIcon`) sits in the Main Menu utility row (`#menu-settings`,
  opening the full-viewport `SettingsScreen`) and the Game HUD (`#hud-settings`,
  opening the top-layer `SettingsDialog` modal while forfeiting only that
  round's hidden speed bonus). Inside Settings, the `SoundIcon` switch
  (`role="switch"`, distinguishing ON waves vs. OFF bold slash by geometry plus
  `On`/`Off` text) and Language dropdown apply immediately without a Save button.
  Pressing the physical `M` key (`event.code === 'KeyM'`, layout-independent and
  ignored in editable fields such as `<select>` or with `Ctrl`, `Meta`, or
  `Alt`) still toggles sound optimistically across every screen and modal
  without locking transitions or interrupting swipes, updating a visually-hidden
  polite `role="status"` live region in `GameUiShell` or inside the open
  top-layer `<dialog>` (deferred until `busy` clears during async transitions,
  and suppressed on initial mount).
- **Deterministic Playwright E2E (`e2e/`):** Static visual and offline specs
  (`e2e/uiScreens.spec.ts`, `e2e/boardEntities.spec.ts`,
  `e2e/pwaOffline.spec.ts`) run with `test.use({ reducedMotion: 'reduce' })`
  for deterministic screenshots and continuous reduced-motion coverage, while
  `e2e/animations.spec.ts` runs with
  `test.use({ reducedMotion: 'no-preference' })` and Playwright's built-in
  `page.clock` (`install()`, `pauseAt()`, `runFor()`) with zero custom
  production animation hooks to verify mid-flight frames, byte-for-byte resting
  convergence, rapid swipes, Game Over settling, `KeyM` announcements, and
  reload persistence across `mobile-portrait`, `mobile-landscape`, and `laptop`.

## Offline & PWA Support

Walls and Tails ships as a standalone, offline-first Progressive Web App hosted
at the root origin on Cloudflare Workers Static Assets (and still compatible
with subpath deployments via `base: './'` and `VITE_SITE_URL`):

- **Installability & icons:** `public/manifest.webmanifest`,
  `public/favicon.svg`, and PNG icons (rounded RGBA `any`, plus opaque `#faf9f5`
  maskable and Apple touch) under `public/icons/` (regenerated deterministically
  via `./scripts/generatePwaIcons.sh`) pair with `viewport-fit=cover` and iOS
  standalone meta tags in `index.html`.
- **Inline SVG boot loader & build-time CSS inlining (`index.html`,
  `scripts/inlineCssPlugin.ts`):** `index.html` paints `#faf9f5` immediately and
  renders a standalone hand-drawn 2x2 notebook `<svg>` inside `#app-loader`
  (nested in `#app-root`) after a `200 ms` anti-flash delay
  (`visibility: hidden` + `opacity: 0`)—animating inner vector strokes/ring via
  non-opacity properties (`stroke-dashoffset` / `transform`), snapping
  statically under `prefers-reduced-motion: reduce`, hiding via `<head><noscript><style>` when JS
  is disabled, and clearing automatically when React 19 `createRoot` or
  `mountBoardOnlyStage` mounts. In `vite.config.ts`, build-only
  `inlineCssPlugin()` runs immediately before `pwaPrecachePlugin()` to inline
  emitted `.css` bundles directly into `dist/index.html` (failing fast on
  missing/leftover/duplicate CSS, non-`.css` targets, unsupported
  `media`/`disabled`/`title`/`alternate`/`preload as="style"` links, `</style`,
  `url(`, `@import`, or `image-set(`) so cold boots paint the loader without an
  external stylesheet round-trip and `dist/sw.js` hashes the final HTML with
  zero stray `.css` assets.
- **Build-time precaching (`scripts/pwaPrecachePlugin.ts` + `src/pwa/`):**
  Wired into `vite.config.ts`, `pwaPrecachePlugin()` runs during `vite build` to
  collect emitted bundle entries and copied `public/` files (excluding `sw.js`,
  `og-image.png`, `sitemap.xml`, `robots.txt`, Cloudflare Pages control files
  `_headers`/`_redirects`/`_routes.json`/`_worker.js`, `.map` sourcemaps,
  dotfiles, and `Thumbs.db`, while failing fast on symlinks), enforces the
  single-bundle invariant (rejecting dynamic entry chunks and missing
  `index.html`), hashes all precached asset bytes and the generated SW template
  into a scoped `walls-and-tails-cache-<hash>` cache name, and emits
  `dist/sw.js`.
- **Update & scope safety:** `src/main.ts` registers `./sw.js` with
  `updateViaCache: 'none'` after page `load` inside full app sessions only
  (skipped in `vite dev` and, in test-hook builds only, `?e2e=board`, and
  tolerant of blocked `navigator.serviceWorker` getters in sandboxed frames).
  Updates precache atomically—fetching `index.html` through the scope root
  (`./`) and sanitizing any redirected `Response` so Cloudflare's
  `/index.html` → `/` clean-URL `307`/`308` redirect never poisons cached
  navigation responses—evict only older `walls-and-tails-cache-*` caches, and
  serve offline reloads for both `/` and `/?source=pwa` while
  IndexedDB/`localStorage` keep game saves intact.
- **Verification:** `bun run verify:prod-bundle` requires `dist/sw.js` alongside
  an application JS bundle, verifies `dist/sw.js` `PRECACHE_PATHS` (including
  `index.html`, zero `.css`/SEO/Cloudflare-control entries, and existing files
  inside `dist/`), checks manifest/icon/HTML invariants, validates
  `dist/_headers` via `verifyCloudflareHeaders`, validates the standalone
  `#app-loader` `<svg>`, `<head><noscript><style>` rule/order, inlined app CSS
  (`>= 2` `<style>` blocks including `.app-noscript` scroll styles, zero
  `<link rel="stylesheet">` or `preload as="style"`, zero stray `.css` files),
  validates SEO metadata via `verifySeoAssets` (`<head>` `<title>`, canonical,
  Open Graph, and Twitter tags, strict `VideoGame` + `Offer` JSON-LD, exact 6
  `VITE_SITE_URL` occurrences rewritten by `seoPlugin()` with zero residual
  default URL, direct-child `<noscript class="app-noscript">` fallback, 1200x630
  `<= 200 KiB` opaque PNG24 `dist/og-image.png`, exact `dist/sitemap.xml`, and
  origin-root-only `dist/robots.txt`), and ensures zero leaked E2E markers
  across `dist/` (including `dist/sw.js`); `scripts/hostingConfig.test.ts`,
  `scripts/htmlTokens.test.ts`, `scripts/inlineCssPlugin.test.ts`,
  `scripts/pwaPrecachePlugin.test.ts`, `scripts/seoConfig.test.ts`,
  `scripts/seoPlugin.test.ts`, and `scripts/verifyProdBundle.test.mjs` unit-test
  hosting constants, HTML tokenization, CSS inlining, SW build guards, SEO
  config/URL validation, Vite SEO rewriting and asset emission, Cloudflare
  Pages `_headers` rules, and bundle verification; `e2e/bootLoader.spec.ts`
  verifies held-JS normal and reduced-motion boot loader reveal (`200 ms`
  anti-flash delay, visibility, animation names/stroke reset), zero stylesheet
  requests, no-JS loader hiding and scrollable `.app-noscript` fallback (note:
  test `.app-noscript` manually against `bun run build && bun run preview`,
  where `inlineCssPlugin` inlines `src/styles/main.css`, rather than
  `vite dev`), and `?e2e=board` teardown; `e2e/pwaOffline.spec.ts` verifies
  manifest/icon HTTP 200, SW activation and `CacheStorage` (including SEO and
  Cloudflare control-file exclusions), inlined CSS offline reloads, offline
  gameplay persistence, and `?e2e=board` isolation across all three Playwright
  viewports; and `e2e/seo.spec.ts` verifies rendered SEO/JSON-LD metadata,
  served `og-image.png`, `sitemap.xml`, and root-only `robots.txt` assets,
  `<noscript>` teardown on mount, and no-JS scrolling at `844×390`.

## Development Commands

```bash
bun install                    # Install dependencies
bun run dev                    # Start local Vite dev server
bun run test                   # Run unit tests (bun test src scripts)
bun run css:types              # Generate TypeScript declarations for CSS Modules
bun run typecheck              # Generate CSS Module types + TypeScript check
bun run lint                   # Run ESLint
bun run lint:fix               # Run ESLint with auto-fix (incl. import sorting)
bun run lint:css               # Run Stylelint
bun run format                 # Format files with Prettier
bun run format:check           # Check Prettier formatting
bun run build                  # Typecheck + production Vite bundle
bun run build:bundle           # Production Vite bundle without typechecking
bun run verify:prod-bundle     # Verify E2E hooks stripped, PWA & SEO valid
./scripts/generateOgImage.sh   # Regenerate 1200x630 public/og-image.png
./scripts/generatePwaIcons.sh  # Regenerate public/icons/*.png from favicon.svg
bun run preview                # Preview production build locally
bun run test:screenshots       # Run Playwright screenshot & E2E tests
bun run test:screenshots:update # Regenerate Playwright golden snapshots
bun run bench:perf             # Opt-in perf benchmark (leaves E2E hooks in dist/)
```

Note: `bun run bench:perf` replaces `dist/` with an instrumented
`VITE_ENABLE_TEST_HOOK=true` build (matching `bun run test:screenshots`). Run
`bun run build && bun run verify:prod-bundle` with `VITE_ENABLE_TEST_HOOK`
unset before previewing or publishing production files.

## Deployment (Cloudflare Workers + Static Assets)

Production and PR preview builds deploy through Cloudflare Workers Builds
(native Git integration) configured by root `wrangler.toml` (`name =
"walls-and-tails"`, `[assets] directory = "./dist"`, `not_found_handling =
"none"`):

- **Workers Builds settings (Cloudflare Dashboard):**
  - **Worker name:** `walls-and-tails` (serves at
    `https://walls-and-tails.j-zhivitsa.workers.dev/`)
  - **Production branch:** `main`
  - **Environment variables (Production & Preview triggers):**
    `SKIP_DEPENDENCY_INSTALL=true` (the repository uses Bun without a committed
    lockfile, so skipping auto-install prevents Cloudflare from running
    `npm install`)
  - **Build command:** `bun install && bun run build && bun run verify:prod-bundle`
  - **Deploy command (`main`):** `npx wrangler deploy`
  - **Non-production / Preview command:** `npx wrangler versions upload`
- **Static response headers (`public/_headers`):** Applies baseline security
  headers on `/*`, `Cache-Control: no-cache` on `/sw.js`, immutable 1-year
  caching on `/assets/*`, and revalidation on `/manifest.webmanifest`.
  Cloudflare automatically injects `X-Robots-Tag: noindex` on `*.workers.dev`
  Preview URLs while leaving production indexable.
- **PWA manifest `id` & custom domain migration:** `public/manifest.webmanifest`
  uses root-origin `"id": "/"` (migrated from GitHub Pages'
  `"/walls-and-tails-web/"`). Because browser `IndexedDB`/`localStorage` saves
  and installed PWA identities are strictly origin-scoped, changing origins
  (GitHub Pages → `*.workers.dev`, or later `*.workers.dev` → custom domain)
  starts a fresh browser origin. To attach a custom root domain later, bind a
  Custom Domain on the Worker, set `VITE_SITE_URL=https://<your-domain>/` (or
  update `DEFAULT_SITE_URL` and `index.html`), and disable `workers_dev` (or
  add a `https://*.workers.dev/*` `X-Robots-Tag: noindex` rule to
  `public/_headers`).

To deploy to another origin locally or in CI, set `VITE_SITE_URL` (an `https://`
URL, defaulting to `https://walls-and-tails.j-zhivitsa.workers.dev/`) for both
the build and verification:

```bash
export VITE_SITE_URL=https://example.com/
bun run build && bun run verify:prod-bundle
```
