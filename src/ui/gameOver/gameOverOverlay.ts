/**
 * Translucent paper Game Over overlay view (`Game over`, final score,
 * `Try Again`, `Go to Menu`) keeping the trapped board visible underneath
 * (`src/ui/gameOver/`).
 */
import type {
  GameOverOverlayView,
  UiButtonLike,
  UiElementLike,
} from '../types';

const CLICK_EVENT = 'click';
const GAME_OVER_HIDDEN_CLASS = 'game-over--hidden';

/** Elements and callbacks required to mount the Game Over overlay. */
export interface GameOverOverlayOptions {
  readonly container: UiElementLike;
  readonly scoreElement: UiElementLike;
  readonly tryAgainButton: UiButtonLike;
  readonly menuButton: UiButtonLike;
  readonly onTryAgain: () => void;
  readonly onBackToMenu: () => void;
}

/** Creates a Game Over overlay controller updating final score and actions. */
export function createGameOverOverlay(
  options: GameOverOverlayOptions,
): GameOverOverlayView {
  const {
    container,
    scoreElement,
    tryAgainButton,
    menuButton,
    onTryAgain,
    onBackToMenu,
  } = options;

  tryAgainButton.addEventListener(CLICK_EVENT, onTryAgain);
  menuButton.addEventListener(CLICK_EVENT, onBackToMenu);

  return {
    setVisible(visible: boolean): void {
      container.hidden = !visible;
      container.classList.toggle(GAME_OVER_HIDDEN_CLASS, !visible);
    },
    setFinalScore(score: number): void {
      scoreElement.textContent = String(score);
    },
    destroy(): void {
      tryAgainButton.removeEventListener(CLICK_EVENT, onTryAgain);
      menuButton.removeEventListener(CLICK_EVENT, onBackToMenu);
    },
  };
}
