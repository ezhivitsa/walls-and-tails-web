/**
 * React modal Game Over `<dialog>` component keeping the trapped 6x6 board
 * visible underneath (`src/ui/components/gameOver/`).
 */
import { type RefObject, useEffect, useLayoutEffect, useRef } from 'react';

import {
  GAME_OVER_ELEMENT_ID,
  GAME_OVER_HEADING_ID,
  GAME_OVER_MENU_BUTTON_ID,
  GAME_OVER_SCORE_ELEMENT_ID,
  GAME_OVER_TRY_AGAIN_BUTTON_ID,
} from 'src/domIds';

import { SketchButton, SketchButtonVariant } from '../button';
import styles from './GameOverDialog.module.css';

const CANCEL_EVENT = 'cancel';

/** Props controlling the native modal Game Over `<dialog>`. */
export interface GameOverDialogProps {
  readonly visible: boolean;
  readonly finalScore: number;
  readonly busy: boolean;
  readonly onTryAgain: () => void;
  readonly onBackToMenu: () => void;
}

interface ModalVisibilityOptions {
  readonly dialogRef: RefObject<HTMLDialogElement | null>;
  readonly tryAgainRef: RefObject<HTMLButtonElement | null>;
  readonly visible: boolean;
}

interface GameOverActionsProps {
  readonly tryAgainRef: RefObject<HTMLButtonElement | null>;
  readonly onTryAgain: () => void;
  readonly onBackToMenu: () => void;
}

/** Syncs native `<dialog>` open/close state before sibling focus effects. */
function useModalVisibility({
  dialogRef,
  tryAgainRef,
  visible,
}: ModalVisibilityOptions): void {
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }
    if (visible) {
      if (!dialog.open) {
        dialog.showModal();
      }
      tryAgainRef.current?.focus();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [dialogRef, tryAgainRef, visible]);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    return () => {
      if (dialog?.open) {
        dialog.close();
      }
    };
  }, [dialogRef]);
}

/** Intercepts native `<dialog>` cancel requests and routes to Main Menu. */
function useModalCancel(
  dialogRef: RefObject<HTMLDialogElement | null>,
  onBackToMenu: () => void,
): void {
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }
    const handleCancel = (event: Event): void => {
      event.preventDefault();
      onBackToMenu();
    };
    dialog.addEventListener(CANCEL_EVENT, handleCancel);
    return () => {
      dialog.removeEventListener(CANCEL_EVENT, handleCancel);
    };
  }, [dialogRef, onBackToMenu]);
}

/** Renders Try Again and Go to Menu buttons inside the Game Over card. */
function GameOverActions({
  tryAgainRef,
  onTryAgain,
  onBackToMenu,
}: GameOverActionsProps) {
  return (
    <div className={styles['game-over__actions']}>
      <SketchButton
        id={GAME_OVER_TRY_AGAIN_BUTTON_ID}
        ref={tryAgainRef}
        variant={SketchButtonVariant.PRIMARY}
        className={styles['game-over__button']}
        onClick={onTryAgain}
      >
        Try Again
      </SketchButton>
      <SketchButton
        id={GAME_OVER_MENU_BUTTON_ID}
        className={styles['game-over__button']}
        onClick={onBackToMenu}
      >
        Go to Menu
      </SketchButton>
    </div>
  );
}

/** Renders the Game Over final score readout. */
function GameOverScore({ finalScore }: { readonly finalScore: number }) {
  return (
    <p className={styles['game-over__score']}>
      <span className={styles['game-over__score-label']}>Final score</span>
      <span
        id={GAME_OVER_SCORE_ELEMENT_ID}
        className={styles['game-over__score-value']}
      >
        {finalScore}
      </span>
    </p>
  );
}

/** Renders the translucent paper Game Over modal dialog and action buttons. */
export function GameOverDialog({
  visible,
  finalScore,
  busy,
  onTryAgain,
  onBackToMenu,
}: GameOverDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const tryAgainRef = useRef<HTMLButtonElement>(null);

  useModalVisibility({ dialogRef, tryAgainRef, visible });
  useModalCancel(dialogRef, onBackToMenu);

  const dialogClass = visible
    ? styles['game-over']
    : `${styles['game-over']} ${styles['game-over--hidden']}`;

  return (
    <dialog
      ref={dialogRef}
      id={GAME_OVER_ELEMENT_ID}
      className={dialogClass}
      aria-labelledby={GAME_OVER_HEADING_ID}
      inert={busy}
    >
      <div className={styles['game-over__card']}>
        <h2 id={GAME_OVER_HEADING_ID} className={styles['game-over__title']}>
          Game over
        </h2>
        <GameOverScore finalScore={finalScore} />
        <GameOverActions
          tryAgainRef={tryAgainRef}
          onTryAgain={onTryAgain}
          onBackToMenu={onBackToMenu}
        />
      </div>
    </dialog>
  );
}
