/**
 * Root React UI shell rendering all non-game screens (`GameHud`,
 * `TutorialChrome`, `ScoreNotice`, `MainMenu`, `SettingsScreen`,
 * `SettingsDialog`, `BoardGuideDialog`, `ConfirmDialog`, `ConsentDialog`,
 * `GameOverDialog`, `LeaderboardScreen`) around the stable Canvas2D stage
 * (`src/ui/components/shell/`).
 */
import { memo, type RefObject, useRef } from 'react';
import { useSelector } from 'react-redux';

import {
  GAME_CANVAS_ELEMENT_ID,
  GAME_ROOT_ELEMENT_ID,
  SOUND_STATUS_ELEMENT_ID,
  STAGE_ELEMENT_ID,
} from 'src/domIds';
import { getMessages } from 'src/i18n';
import { useScreenFocus } from 'src/ui/hooks';
import {
  selectBusy,
  selectHudVisible,
  selectLocale,
  selectPlayingLayout,
  selectShellSoundAnnouncement,
  selectStageCovered,
  selectStageFocusToken,
  selectStageInert,
} from 'src/ui/state';
import visuallyHiddenStyles from 'src/ui/styles/visuallyHidden.module.css';
import { formatSoundAnnouncement } from 'src/ui/utils';

import { BoardGuideDialog } from '../boardGuide';
import { ConfirmDialog } from '../confirmDialog';
import { ConsentDialog } from '../consentDialog';
import { GameOverDialog } from '../gameOver';
import { GameHud } from '../hud';
import { LeaderboardScreen } from '../leaderboard';
import { MainMenu } from '../menu';
import { ScoreNotice } from '../scoreNotice';
import { SettingsDialog, SettingsScreen } from '../settings';
import { TutorialChrome } from '../tutorial';
import styles from './gameUiShell.module.css';

/** Props connecting `GameUiShell` to the stable `#stage` and canvas refs. */
export interface GameUiShellProps {
  readonly stageRef: RefObject<HTMLDivElement | null>;
  readonly canvasRef: RefObject<HTMLCanvasElement | null>;
}

interface GameCanvasStageProps {
  readonly stageCovered: boolean;
  readonly stageInert: boolean;
  readonly canvasAriaLabel: string;
  readonly stageRef: RefObject<HTMLDivElement | null>;
  readonly canvasRef: RefObject<HTMLCanvasElement | null>;
}

/** Memoized Canvas2D host so unrelated UI updates never touch canvas DOM. */
const GameCanvasStage = memo(function GameCanvasStage({
  stageCovered,
  stageInert,
  canvasAriaLabel,
  stageRef,
  canvasRef,
}: GameCanvasStageProps) {
  return (
    <div
      id={STAGE_ELEMENT_ID}
      ref={stageRef}
      className={styles.game__stage}
      tabIndex={-1}
      inert={stageInert}
      aria-hidden={stageCovered || undefined}
    >
      <canvas
        id={GAME_CANVAS_ELEMENT_ID}
        ref={canvasRef}
        className={styles.game__canvas}
        role="img"
        aria-label={canvasAriaLabel}
      />
    </div>
  );
});

/** Renders the shell's polite screen-reader status region for sound toggles. */
function ShellSoundStatus() {
  const locale = useSelector(selectLocale);
  const soundAnnouncement = formatSoundAnnouncement(
    useSelector(selectShellSoundAnnouncement),
    locale,
  );
  return (
    <p
      id={SOUND_STATUS_ELEMENT_ID}
      className={visuallyHiddenStyles['sr-only']}
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      {soundAnnouncement}
    </p>
  );
}

/** Reads layout state from Redux and renders all screens around canvas. */
export function GameUiShell({ stageRef, canvasRef }: GameUiShellProps) {
  const playingLayout = useSelector(selectPlayingLayout);
  const hudVisible = useSelector(selectHudVisible);
  const busy = useSelector(selectBusy);
  const stageCovered = useSelector(selectStageCovered);
  const stageInert = useSelector(selectStageInert);
  const stageFocusToken = useSelector(selectStageFocusToken);
  const locale = useSelector(selectLocale);
  const { canvas } = getMessages(locale);
  const settingsButtonRef = useRef<HTMLButtonElement>(null);
  const hintButtonRef = useRef<HTMLButtonElement>(null);
  const newGameButtonRef = useRef<HTMLButtonElement>(null);
  const reloadButtonRef = useRef<HTMLButtonElement>(null);
  const rootClass = playingLayout
    ? `${styles.game} ${styles['game--playing']}`
    : styles.game;

  useScreenFocus({
    visible: hudVisible && !stageCovered,
    inert: stageInert,
    focusToken: stageFocusToken,
    targetRef: stageRef,
    preventScroll: true,
  });

  return (
    <main
      id={GAME_ROOT_ELEMENT_ID}
      className={rootClass}
      aria-busy={busy || undefined}
    >
      <GameHud
        settingsButtonRef={settingsButtonRef}
        hintButtonRef={hintButtonRef}
        reloadButtonRef={reloadButtonRef}
      />
      <TutorialChrome />
      <div className={styles['game__stage-slot']}>
        <GameCanvasStage
          stageCovered={stageCovered}
          stageInert={stageInert}
          canvasAriaLabel={canvas.ariaLabel}
          stageRef={stageRef}
          canvasRef={canvasRef}
        />
        <ScoreNotice />
      </div>
      <MainMenu newGameButtonRef={newGameButtonRef} />
      <SettingsScreen />
      <SettingsDialog returnFocusRef={settingsButtonRef} />
      <BoardGuideDialog returnFocusRef={hintButtonRef} />
      <ConfirmDialog
        newGameButtonRef={newGameButtonRef}
        reloadButtonRef={reloadButtonRef}
      />
      <ConsentDialog />
      <GameOverDialog />
      <LeaderboardScreen />
      <ShellSoundStatus />
    </main>
  );
}
