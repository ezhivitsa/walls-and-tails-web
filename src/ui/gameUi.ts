/**
 * Unified browser UI binder connecting DOM elements in `index.html` to the
 * four screen views (`GameHud`, `MainMenuView`, `GameOverOverlay`,
 * `LeaderboardView`) (`src/ui/`).
 */
import {
  GAME_OVER_ELEMENT_ID,
  GAME_OVER_MENU_BUTTON_ID,
  GAME_OVER_SCORE_ELEMENT_ID,
  GAME_OVER_TRY_AGAIN_BUTTON_ID,
  GAME_ROOT_ELEMENT_ID,
  HUD_ELEMENT_ID,
  HUD_MENU_BUTTON_ID,
  HUD_RELOAD_BUTTON_ID,
  HUD_SCORE_ELEMENT_ID,
  LEADERBOARD_BACK_BUTTON_ID,
  LEADERBOARD_ELEMENT_ID,
  LEADERBOARD_LIST_ELEMENT_ID,
  MAIN_MENU_ELEMENT_ID,
  MENU_CONTINUE_BUTTON_ID,
  MENU_LEADERBOARD_BUTTON_ID,
  MENU_NEW_GAME_BUTTON_ID,
  STAGE_ELEMENT_ID,
} from '../domIds';
import { createGameOverOverlay } from './gameOver';
import { createGameHud } from './hud';
import { createLeaderboardView } from './leaderboard';
import { createMainMenuView } from './menu';
import type {
  GameHudView,
  GameOverOverlayView,
  GameUi,
  GameUiCallbacks,
  LeaderboardView,
  MainMenuView,
} from './types';

const GAME_PLAYING_CLASS = 'game--playing';
const ARIA_HIDDEN_ATTR = 'aria-hidden';
const ARIA_BUSY_ATTR = 'aria-busy';

/** Looks up a required HTMLElement by ID or throws a clear startup error. */
function requireElement(doc: Document, id: string): HTMLElement {
  const el = doc.getElementById(id);
  if (!(el instanceof HTMLElement)) {
    throw new Error(`Required UI element #${id} was not found.`);
  }
  return el;
}

/** Looks up a required HTMLButtonElement by ID or throws a startup error. */
function requireButton(doc: Document, id: string): HTMLButtonElement {
  const el = doc.getElementById(id);
  if (!(el instanceof HTMLButtonElement)) {
    throw new Error(`Required UI button #${id} was not found.`);
  }
  return el;
}

/** Looks up a required HTMLDialogElement by ID or throws a startup error. */
function requireDialog(doc: Document, id: string): HTMLDialogElement {
  const el = doc.getElementById(id);
  if (!(el instanceof HTMLDialogElement)) {
    throw new Error(`Required UI dialog #${id} was not found.`);
  }
  return el;
}

/** Binds the top/side Game HUD elements and button callbacks. */
function bindHud(
  doc: Document,
  container: HTMLElement,
  callbacks: GameUiCallbacks,
): GameHudView {
  return createGameHud({
    container,
    scoreElement: requireElement(doc, HUD_SCORE_ELEMENT_ID),
    reloadButton: requireButton(doc, HUD_RELOAD_BUTTON_ID),
    menuButton: requireButton(doc, HUD_MENU_BUTTON_ID),
    onReload: callbacks.onReloadGame,
    onOpenMenu: callbacks.onOpenMenu,
  });
}

/** Binds the Main Menu elements and action callbacks. */
function bindMenu(
  doc: Document,
  container: HTMLElement,
  callbacks: GameUiCallbacks,
): MainMenuView {
  return createMainMenuView({
    container,
    newGameButton: requireButton(doc, MENU_NEW_GAME_BUTTON_ID),
    continueButton: requireButton(doc, MENU_CONTINUE_BUTTON_ID),
    leaderboardButton: requireButton(doc, MENU_LEADERBOARD_BUTTON_ID),
    onNewGame: callbacks.onNewGame,
    onContinueGame: callbacks.onContinueGame,
    onOpenLeaderboard: callbacks.onOpenLeaderboard,
  });
}

/** Binds the translucent Game Over `<dialog>` elements and callbacks. */
function bindGameOver(
  doc: Document,
  container: HTMLDialogElement,
  callbacks: GameUiCallbacks,
): GameOverOverlayView {
  return createGameOverOverlay({
    container,
    scoreElement: requireElement(doc, GAME_OVER_SCORE_ELEMENT_ID),
    tryAgainButton: requireButton(doc, GAME_OVER_TRY_AGAIN_BUTTON_ID),
    menuButton: requireButton(doc, GAME_OVER_MENU_BUTTON_ID),
    onTryAgain: callbacks.onTryAgain,
    onBackToMenu: callbacks.onBackToMenu,
  });
}

/** Binds the Top-10 Leaderboard screen elements and Back callback. */
function bindLeaderboard(
  doc: Document,
  container: HTMLElement,
  callbacks: GameUiCallbacks,
): LeaderboardView {
  return createLeaderboardView<HTMLElement>({
    container,
    listContainer: requireElement(doc, LEADERBOARD_LIST_ELEMENT_ID),
    backButton: requireButton(doc, LEADERBOARD_BACK_BUTTON_ID),
    onBackToMenu: callbacks.onBackToMenu,
  });
}

/** Toggles `aria-hidden="true"` on an element covered by an active overlay. */
function setAriaHidden(element: HTMLElement, hidden: boolean): void {
  if (hidden) {
    element.setAttribute(ARIA_HIDDEN_ATTR, 'true');
  } else {
    element.removeAttribute(ARIA_HIDDEN_ATTR);
  }
}

interface UiDomNodes {
  readonly root: HTMLElement;
  readonly stage: HTMLElement;
  readonly hudEl: HTMLElement;
  readonly menuEl: HTMLElement;
  readonly gameOverEl: HTMLDialogElement;
  readonly leaderboardEl: HTMLElement;
}

/** Resolves the top-level screen and stage container elements from `doc`. */
function resolveTopLevelNodes(doc: Document): UiDomNodes {
  return {
    root: requireElement(doc, GAME_ROOT_ELEMENT_ID),
    stage: requireElement(doc, STAGE_ELEMENT_ID),
    hudEl: requireElement(doc, HUD_ELEMENT_ID),
    menuEl: requireElement(doc, MAIN_MENU_ELEMENT_ID),
    gameOverEl: requireDialog(doc, GAME_OVER_ELEMENT_ID),
    leaderboardEl: requireElement(doc, LEADERBOARD_ELEMENT_ID),
  };
}

/** Applies busy & background-isolation inertness across screen containers. */
function syncInteractiveContainers(
  nodes: UiDomNodes,
  busy: boolean,
  hudInert: boolean,
): void {
  nodes.hudEl.inert = busy || hudInert;
  nodes.menuEl.inert = busy;
  nodes.gameOverEl.inert = busy;
  nodes.leaderboardEl.inert = busy;
}

/** Toggles `aria-busy="true"` on the root container during transitions. */
function setAriaBusy(root: HTMLElement, busy: boolean): void {
  if (busy) {
    root.setAttribute(ARIA_BUSY_ATTR, 'true');
  } else {
    root.removeAttribute(ARIA_BUSY_ATTR);
  }
}

/** Resolves all DOM elements in `doc` and binds the 4 Walls and Tails views. */
export function createBrowserGameUi(
  doc: Document,
  callbacks: GameUiCallbacks,
): GameUi {
  const nodes = resolveTopLevelNodes(doc);
  const hud = bindHud(doc, nodes.hudEl, callbacks);
  const menu = bindMenu(doc, nodes.menuEl, callbacks);
  const gameOver = bindGameOver(doc, nodes.gameOverEl, callbacks);
  const leaderboard = bindLeaderboard(doc, nodes.leaderboardEl, callbacks);
  let hudInert = false;
  let busy = false;

  return {
    hud,
    menu,
    gameOver,
    leaderboard,
    setPlayingLayout: (playing) => {
      nodes.root.classList.toggle(GAME_PLAYING_CLASS, playing);
    },
    setBackgroundIsolation: ({ stageCovered, hudInert: nextHudInert }) => {
      nodes.stage.inert = stageCovered;
      setAriaHidden(nodes.stage, stageCovered);
      hudInert = nextHudInert;
      syncInteractiveContainers(nodes, busy, hudInert);
    },
    setBusy: (nextBusy) => {
      busy = nextBusy;
      setAriaBusy(nodes.root, busy);
      syncInteractiveContainers(nodes, busy, hudInert);
    },
    destroy: () => {
      hud.destroy();
      menu.destroy();
      gameOver.destroy();
      leaderboard.destroy();
    },
  };
}
