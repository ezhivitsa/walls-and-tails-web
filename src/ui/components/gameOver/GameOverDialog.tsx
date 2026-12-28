/**
 * React modal Game Over `<dialog>` component keeping the trapped 6x6 board
 * visible underneath (`src/ui/components/gameOver/`).
 */
import { type RefObject, useRef } from 'react';
import { useSelector } from 'react-redux';

import {
  GAME_OVER_ELEMENT_ID,
  GAME_OVER_HEADING_ID,
  GAME_OVER_MENU_BUTTON_ID,
  GAME_OVER_SCORE_ELEMENT_ID,
  GAME_OVER_TRY_AGAIN_BUTTON_ID,
} from 'src/domIds';
import { useUiCallbacks } from 'src/ui/context';
import {
  selectBusy,
  selectGameOverScore,
  selectGameOverSoundAnnouncement,
  selectGameOverVisible,
} from 'src/ui/state';

import { SketchButton, SketchButtonVariant } from '../button';
import { SketchDialog } from '../dialog';
import styles from './GameOverDialog.module.css';

interface GameOverActionsProps {
  readonly tryAgainRef: RefObject<HTMLButtonElement | null>;
}

/** Renders Try Again and Go to Menu buttons inside the Game Over card. */
function GameOverActions({ tryAgainRef }: GameOverActionsProps) {
  const { onTryAgain, onBackToMenu } = useUiCallbacks();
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
export function GameOverDialog() {
  const visible = useSelector(selectGameOverVisible);
  const finalScore = useSelector(selectGameOverScore);
  const busy = useSelector(selectBusy);
  const soundAnnouncement = useSelector(selectGameOverSoundAnnouncement);
  const { onBackToMenu } = useUiCallbacks();
  const tryAgainRef = useRef<HTMLButtonElement>(null);

  return (
    <SketchDialog
      open={visible}
      id={GAME_OVER_ELEMENT_ID}
      ariaLabelledBy={GAME_OVER_HEADING_ID}
      inert={busy}
      cardClassName={styles['game-over__card']}
      initialFocusRef={tryAgainRef}
      onCancel={onBackToMenu}
      statusAnnouncement={soundAnnouncement}
    >
      <h2 id={GAME_OVER_HEADING_ID} className={styles['game-over__title']}>
        Game over
      </h2>
      <GameOverScore finalScore={finalScore} />
      <GameOverActions tryAgainRef={tryAgainRef} />
    </SketchDialog>
  );
}
