/**
 * Translucent paper Game Over overlay view (`Game over`, final score,
 * `Try Again`, `Go to Menu`) keeping the trapped board visible underneath
 * (`src/ui/gameOver/`).
 */
import type {
  GameOverOverlayView,
  UiButtonLike,
  UiCancelEventLike,
  UiDialogLike,
  UiElementLike,
} from '../types';

const CLICK_EVENT = 'click';
const CANCEL_EVENT = 'cancel';
const GAME_OVER_HIDDEN_CLASS = 'game-over--hidden';

/** Elements and callbacks required to mount the Game Over overlay. */
export interface GameOverOverlayOptions {
  readonly container: UiDialogLike;
  readonly scoreElement: UiElementLike;
  readonly tryAgainButton: UiButtonLike;
  readonly menuButton: UiButtonLike;
  readonly onTryAgain: () => void;
  readonly onBackToMenu: () => void;
}

/** Syncs native `<dialog>` open/modal state, hidden class, and focus. */
function syncDialogVisibility(
  container: UiDialogLike,
  tryAgainButton: UiButtonLike,
  visible: boolean,
): void {
  container.classList.toggle(GAME_OVER_HIDDEN_CLASS, !visible);
  if (visible) {
    if (!container.open) {
      container.showModal();
    }
    tryAgainButton.focus();
  } else if (container.open) {
    container.close();
  }
}

/** Creates a modal Game Over `<dialog>` view for final score and actions. */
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

  const handleCancel = (event: UiCancelEventLike): void => {
    event.preventDefault();
    onBackToMenu();
  };

  container.addEventListener(CANCEL_EVENT, handleCancel);
  tryAgainButton.addEventListener(CLICK_EVENT, onTryAgain);
  menuButton.addEventListener(CLICK_EVENT, onBackToMenu);

  return {
    setVisible(visible: boolean): void {
      syncDialogVisibility(container, tryAgainButton, visible);
    },
    setFinalScore(score: number): void {
      scoreElement.textContent = String(score);
    },
    destroy(): void {
      if (container.open) {
        container.close();
      }
      container.removeEventListener(CANCEL_EVENT, handleCancel);
      tryAgainButton.removeEventListener(CLICK_EVENT, onTryAgain);
      menuButton.removeEventListener(CLICK_EVENT, onBackToMenu);
    },
  };
}
