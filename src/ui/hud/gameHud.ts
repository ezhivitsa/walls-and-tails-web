/**
 * Game HUD view binding (`SCORE: <N>`, Reload button, and Menu button)
 * (`src/ui/hud/`).
 */
import type { GameHudView, UiButtonLike, UiElementLike } from '../types';

const CLICK_EVENT = 'click';
const HUD_HIDDEN_CLASS = 'hud--hidden';

/** Elements and callbacks required to mount the Game HUD. */
export interface GameHudOptions {
  readonly container: UiElementLike;
  readonly scoreElement: UiElementLike;
  readonly reloadButton: UiButtonLike;
  readonly menuButton: UiButtonLike;
  readonly onReload: () => void;
  readonly onOpenMenu: () => void;
}

/** Creates a Game HUD view controller updating score and button events. */
export function createGameHud(options: GameHudOptions): GameHudView {
  const {
    container,
    scoreElement,
    reloadButton,
    menuButton,
    onReload,
    onOpenMenu,
  } = options;

  reloadButton.addEventListener(CLICK_EVENT, onReload);
  menuButton.addEventListener(CLICK_EVENT, onOpenMenu);

  return {
    setVisible(visible: boolean): void {
      container.hidden = !visible;
      container.classList.toggle(HUD_HIDDEN_CLASS, !visible);
    },
    setScore(score: number): void {
      const nextText = String(score);
      if (scoreElement.textContent !== nextText) {
        scoreElement.textContent = nextText;
      }
    },
    destroy(): void {
      reloadButton.removeEventListener(CLICK_EVENT, onReload);
      menuButton.removeEventListener(CLICK_EVENT, onOpenMenu);
    },
  };
}
