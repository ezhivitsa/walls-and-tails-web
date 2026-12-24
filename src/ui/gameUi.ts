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

/** Binds the top/side Game HUD elements and button callbacks. */
function bindHud(doc: Document, callbacks: GameUiCallbacks): GameHudView {
  return createGameHud({
    container: requireElement(doc, HUD_ELEMENT_ID),
    scoreElement: requireElement(doc, HUD_SCORE_ELEMENT_ID),
    reloadButton: requireButton(doc, HUD_RELOAD_BUTTON_ID),
    menuButton: requireButton(doc, HUD_MENU_BUTTON_ID),
    onReload: callbacks.onReloadGame,
    onOpenMenu: callbacks.onOpenMenu,
  });
}

/** Binds the Main Menu elements and action callbacks. */
function bindMenu(doc: Document, callbacks: GameUiCallbacks): MainMenuView {
  return createMainMenuView({
    container: requireElement(doc, MAIN_MENU_ELEMENT_ID),
    newGameButton: requireButton(doc, MENU_NEW_GAME_BUTTON_ID),
    continueButton: requireButton(doc, MENU_CONTINUE_BUTTON_ID),
    leaderboardButton: requireButton(doc, MENU_LEADERBOARD_BUTTON_ID),
    onNewGame: callbacks.onNewGame,
    onContinueGame: callbacks.onContinueGame,
    onOpenLeaderboard: callbacks.onOpenLeaderboard,
  });
}

/** Binds the translucent Game Over overlay elements and callbacks. */
function bindGameOver(
  doc: Document,
  callbacks: GameUiCallbacks,
): GameOverOverlayView {
  return createGameOverOverlay({
    container: requireElement(doc, GAME_OVER_ELEMENT_ID),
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
  callbacks: GameUiCallbacks,
): LeaderboardView {
  return createLeaderboardView({
    container: requireElement(doc, LEADERBOARD_ELEMENT_ID),
    listContainer: requireElement(doc, LEADERBOARD_LIST_ELEMENT_ID),
    backButton: requireButton(doc, LEADERBOARD_BACK_BUTTON_ID),
    onBackToMenu: callbacks.onBackToMenu,
  });
}

/** Resolves all DOM elements in `doc` and binds the 4 Walls and Tails views. */
export function createBrowserGameUi(
  doc: Document,
  callbacks: GameUiCallbacks,
): GameUi {
  const root = requireElement(doc, GAME_ROOT_ELEMENT_ID);
  const hud = bindHud(doc, callbacks);
  const menu = bindMenu(doc, callbacks);
  const gameOver = bindGameOver(doc, callbacks);
  const leaderboard = bindLeaderboard(doc, callbacks);

  return {
    hud,
    menu,
    gameOver,
    leaderboard,
    setPlayingLayout(playing: boolean): void {
      root.classList.toggle(GAME_PLAYING_CLASS, playing);
    },
    destroy(): void {
      hud.destroy();
      menu.destroy();
      gameOver.destroy();
      leaderboard.destroy();
    },
  };
}
