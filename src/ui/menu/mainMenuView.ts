/**
 * Main Menu view binding (`New Game`, `Continue Game`, `Leaderboard`)
 * (`src/ui/menu/`).
 */
import type { MainMenuView, UiButtonLike, UiElementLike } from '../types';

const CLICK_EVENT = 'click';
const MENU_HIDDEN_CLASS = 'menu--hidden';
const CONTINUE_DISABLED_CLASS = 'menu__button--disabled';
const ARIA_DISABLED_ATTR = 'aria-disabled';

/** Elements and callbacks required to mount the Main Menu screen. */
export interface MainMenuViewOptions {
  readonly container: UiElementLike;
  readonly newGameButton: UiButtonLike;
  readonly continueButton: UiButtonLike;
  readonly leaderboardButton: UiButtonLike;
  readonly onNewGame: () => void;
  readonly onContinueGame: () => void;
  readonly onOpenLeaderboard: () => void;
}

/** Syncs the Continue button's disabled, BEM modifier, and ARIA attributes. */
function applyContinueState(
  continueButton: UiButtonLike,
  canContinue: boolean,
): void {
  continueButton.disabled = !canContinue;
  continueButton.classList.toggle(CONTINUE_DISABLED_CLASS, !canContinue);
  if (canContinue) {
    continueButton.removeAttribute(ARIA_DISABLED_ATTR);
  } else {
    continueButton.setAttribute(ARIA_DISABLED_ATTR, 'true');
  }
}

/** Moves keyboard focus to Continue when enabled, else New Game. */
function focusMenuPrimary(
  continueButton: UiButtonLike,
  newGameButton: UiButtonLike,
): void {
  if (continueButton.disabled) {
    newGameButton.focus();
  } else {
    continueButton.focus();
  }
}

/** Creates a Main Menu view controller managing button events & enablement. */
export function createMainMenuView(options: MainMenuViewOptions): MainMenuView {
  const {
    container,
    newGameButton,
    continueButton,
    leaderboardButton,
    onNewGame,
    onContinueGame,
    onOpenLeaderboard,
  } = options;

  const handleContinueClick = (): void => {
    if (!continueButton.disabled) {
      onContinueGame();
    }
  };

  newGameButton.addEventListener(CLICK_EVENT, onNewGame);
  continueButton.addEventListener(CLICK_EVENT, handleContinueClick);
  leaderboardButton.addEventListener(CLICK_EVENT, onOpenLeaderboard);

  return {
    setVisible(visible: boolean): void {
      container.hidden = !visible;
      container.classList.toggle(MENU_HIDDEN_CLASS, !visible);
    },
    setCanContinue(canContinue: boolean): void {
      applyContinueState(continueButton, canContinue);
    },
    focusPrimary(): void {
      focusMenuPrimary(continueButton, newGameButton);
    },
    destroy(): void {
      newGameButton.removeEventListener(CLICK_EVENT, onNewGame);
      continueButton.removeEventListener(CLICK_EVENT, handleContinueClick);
      leaderboardButton.removeEventListener(CLICK_EVENT, onOpenLeaderboard);
    },
  };
}
