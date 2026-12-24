/**
 * Root React UI shell rendering all non-game screens (`GameHud`, `MainMenu`,
 * `GameOverDialog`, `LeaderboardScreen`) around the stable Canvas2D stage
 * (`src/ui/components/shell/`).
 */
import { memo, type RefObject, useSyncExternalStore } from 'react';

import {
  GAME_CANVAS_ELEMENT_ID,
  GAME_ROOT_ELEMENT_ID,
  STAGE_ELEMENT_ID,
} from 'src/domIds';
import type { GameUiStore } from 'src/ui/state';
import type { GameUiCallbacks, GameUiState } from 'src/ui/types';

import { GameOverDialog } from '../gameOver';
import { GameHud } from '../hud';
import { LeaderboardScreen } from '../leaderboard';
import { MainMenu } from '../menu';
import styles from './GameUiShell.module.css';

/** Props connecting `GameUiShell` to `GameUiStore`, callbacks, and refs. */
export interface GameUiShellProps {
  readonly store: GameUiStore;
  readonly callbacks: GameUiCallbacks;
  readonly stageRef: RefObject<HTMLDivElement | null>;
  readonly canvasRef: RefObject<HTMLCanvasElement | null>;
}

interface GameCanvasStageProps {
  readonly stageCovered: boolean;
  readonly stageRef: RefObject<HTMLDivElement | null>;
  readonly canvasRef: RefObject<HTMLCanvasElement | null>;
}

interface GameOverlaysProps {
  readonly state: GameUiState;
  readonly callbacks: GameUiCallbacks;
}

/** Memoized Canvas2D host so score updates never re-render the canvas DOM. */
const GameCanvasStage = memo(function GameCanvasStage({
  stageCovered,
  stageRef,
  canvasRef,
}: GameCanvasStageProps) {
  return (
    <div
      id={STAGE_ELEMENT_ID}
      ref={stageRef}
      className={styles.game__stage}
      inert={stageCovered}
      aria-hidden={stageCovered || undefined}
    >
      <canvas
        id={GAME_CANVAS_ELEMENT_ID}
        ref={canvasRef}
        className={styles.game__canvas}
        role="application"
        aria-label="Walls and Tails game field"
      />
    </div>
  );
});

/** Renders the Menu, Game Over dialog, and Top-10 Leaderboard overlays. */
function GameOverlays({ state, callbacks }: GameOverlaysProps) {
  return (
    <>
      <MainMenu
        visible={state.menuVisible}
        canContinue={state.canContinue}
        busy={state.busy}
        focusToken={state.menuFocusToken}
        onNewGame={callbacks.onNewGame}
        onContinueGame={callbacks.onContinueGame}
        onOpenLeaderboard={callbacks.onOpenLeaderboard}
      />
      <GameOverDialog
        visible={state.gameOverVisible}
        finalScore={state.gameOverScore}
        busy={state.busy}
        onTryAgain={callbacks.onTryAgain}
        onBackToMenu={callbacks.onBackToMenu}
      />
      <LeaderboardScreen
        visible={state.leaderboardVisible}
        entries={state.leaderboardEntries}
        busy={state.busy}
        focusToken={state.leaderboardFocusToken}
        onBackToMenu={callbacks.onBackToMenu}
      />
    </>
  );
}

/** Subscribes to `GameUiStore` and renders the responsive app UI. */
export function GameUiShell({
  store,
  callbacks,
  stageRef,
  canvasRef,
}: GameUiShellProps) {
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const rootClass = state.playingLayout
    ? `${styles.game} ${styles['game--playing']}`
    : styles.game;

  return (
    <main
      id={GAME_ROOT_ELEMENT_ID}
      className={rootClass}
      aria-busy={state.busy || undefined}
    >
      <GameHud
        visible={state.hudVisible}
        score={state.hudScore}
        inert={state.busy || state.hudInert}
        onReload={callbacks.onReloadGame}
        onOpenMenu={callbacks.onOpenMenu}
      />
      <GameCanvasStage
        stageCovered={state.stageCovered}
        stageRef={stageRef}
        canvasRef={canvasRef}
      />
      <GameOverlays state={state} callbacks={callbacks} />
    </main>
  );
}
