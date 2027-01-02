/**
 * Standard synchronous side-effect listeners subscribed to
 * `PlaySessionController` (`src/app/playSessionListeners.ts`).
 *
 * Isolates move SFX dispatch and HUD score/streak/capture-notice projection
 * behind `PlaySessionListener` so `PlaySessionController` stays focused on
 * live state, board rendering, round par timing, and CAS persistence.
 */
import {
  type GameState,
  MoveOutcomeStatus,
  MoveTransitionKind,
} from '@walls-and-tails/shared/game';

import type { SoundPlayer } from '../audio';
import type { GameHudView } from '../ui';
import { playMoveOutcomeSounds } from './moveSound';
import type { PlaySessionListener } from './playSession';

/** Synchronizes HUD score/streak counters and clears any prior capture pill. */
function syncHudRunState(hud: GameHudView, state: GameState): void {
  hud.setScore(state.score);
  hud.setStreak(state.captureStreak);
  hud.clearCaptureNotice();
}

/** Creates a listener that fans resolved live moves to `SoundPlayer` SFX. */
export function createPlaySoundListener(
  soundPlayer: SoundPlayer,
): PlaySessionListener {
  return {
    onMoveResolved: (outcome) => {
      playMoveOutcomeSounds(soundPlayer, outcome);
    },
  };
}

/** Creates a listener projecting live run starts, resumes, and moves to HUD. */
export function createPlayHudListener(hud: GameHudView): PlaySessionListener {
  return {
    onRunStarted: (state) => {
      syncHudRunState(hud, state);
    },
    onRunContinued: (state) => {
      syncHudRunState(hud, state);
    },
    onMoveResolved: (outcome) => {
      if (outcome.status !== MoveOutcomeStatus.MOVED) {
        return;
      }
      hud.setScore(outcome.nextState.score);
      hud.setStreak(outcome.nextState.captureStreak);
      if (
        outcome.kind === MoveTransitionKind.CAPTURE &&
        !outcome.becameGameOver
      ) {
        const { total, base, streakBonus, timeBonus, nextStreak } =
          outcome.scoreBreakdown;
        hud.setCaptureNotice({
          total,
          base,
          streakBonus,
          timeBonus,
          streak: nextStreak,
        });
        return;
      }
      hud.clearCaptureNotice();
    },
  };
}
