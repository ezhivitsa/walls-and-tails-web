/**
 * React modal Game Over `<dialog>` component keeping the trapped 6x6 board
 * visible underneath (`src/ui/components/gameOver/`).
 */
import { type RefObject, useRef } from 'react';
import { useSelector } from 'react-redux';

import {
  GAME_OVER_BEST_STREAK_ELEMENT_ID,
  GAME_OVER_ELEMENT_ID,
  GAME_OVER_HEADING_ID,
  GAME_OVER_MENU_BUTTON_ID,
  GAME_OVER_SCORE_ELEMENT_ID,
  GAME_OVER_STATS_ELEMENT_ID,
  GAME_OVER_TARGETS_ELEMENT_ID,
  GAME_OVER_TRY_AGAIN_BUTTON_ID,
} from 'src/domIds';
import { useUiCallbacks } from 'src/ui/context';
import {
  selectBusy,
  selectGameOverScore,
  selectGameOverSoundAnnouncement,
  selectGameOverStats,
  selectGameOverVisible,
} from 'src/ui/state';
import type { GameOverStats } from 'src/ui/types';
import { formatSoundAnnouncement } from 'src/ui/utils';

import { SketchButton, SketchButtonVariant } from '../button';
import { SketchDialog } from '../dialog';
import styles from './gameOverDialog.module.css';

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

/** Renders the compact inline targets and best-streak run summary row. */
function GameOverStatsRow({ stats }: { readonly stats: GameOverStats }) {
  return (
    <p id={GAME_OVER_STATS_ELEMENT_ID} className={styles['game-over__stats']}>
      <span className={styles['game-over__stat']}>
        <span className={styles['game-over__stat-label']}>Targets:</span>{' '}
        <span
          id={GAME_OVER_TARGETS_ELEMENT_ID}
          className={styles['game-over__stat-value']}
        >
          {stats.captures}
        </span>
      </span>
      <span className={styles['game-over__stat-divider']} aria-hidden="true">
        ·
      </span>
      <span className={styles['game-over__stat']}>
        <span className={styles['game-over__stat-label']}>Best streak:</span>{' '}
        <span
          id={GAME_OVER_BEST_STREAK_ELEMENT_ID}
          className={styles['game-over__stat-value']}
        >
          {stats.bestStreak}
        </span>
      </span>
    </p>
  );
}

/** Renders the translucent paper Game Over modal dialog and action buttons. */
export function GameOverDialog() {
  const visible = useSelector(selectGameOverVisible);
  const finalScore = useSelector(selectGameOverScore);
  const stats = useSelector(selectGameOverStats);
  const busy = useSelector(selectBusy);
  const soundAnnouncement = formatSoundAnnouncement(
    useSelector(selectGameOverSoundAnnouncement),
  );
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
      <div className={styles['game-over__summary']}>
        <GameOverScore finalScore={finalScore} />
        <GameOverStatsRow stats={stats} />
      </div>
      <GameOverActions tryAgainRef={tryAgainRef} />
    </SketchDialog>
  );
}
