/**
 * Unit tests for standard `PlaySessionListener` factories
 * (`src/app/playSessionListeners.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { SoundEventType } from '../audio';
import {
  type BlockedMoveOutcome,
  Direction,
  MoveOutcomeStatus,
  MoveTransitionKind,
  resolveMove,
  TimingProfile,
} from '../game';
import { MoveInputSource } from '../input';
import type { CaptureNoticeInput, GameHudView } from '../ui';
import {
  createPlayHudListener,
  createPlaySoundListener,
} from './playSessionListeners';
import {
  APP_ONE_MOVE_FROM_CAPTURE,
  APP_ONE_MOVE_FROM_GAME_OVER,
  APP_ONE_MOVE_FROM_ZERO_RESET,
  APP_ZERO_SCORE_STATE,
} from './testing/testData';
import { createMockSoundPlayer } from './testing/testUtils';

/** Creates a recording `GameHudView` for testing `createPlayHudListener`. */
function createRecordingHud() {
  const scores: number[] = [];
  const streaks: number[] = [];
  const notices: Array<CaptureNoticeInput | null> = [];
  const hud: GameHudView = {
    setScore: (score) => {
      scores.push(score);
    },
    setStreak: (streak) => {
      streaks.push(streak);
    },
    setCaptureNotice: (notice) => {
      notices.push(notice);
    },
    clearCaptureNotice: () => {
      notices.push(null);
    },
  };
  return { hud, scores, streaks, notices };
}

/** Resolves a real engine-produced blocked move (tail blocks DOWN). */
function createBlockedMoveOutcome(): BlockedMoveOutcome {
  const blocked = resolveMove(APP_ONE_MOVE_FROM_GAME_OVER, Direction.DOWN);
  if (blocked.status !== MoveOutcomeStatus.BLOCKED) {
    throw new Error('Expected blocked move outcome from fixture');
  }
  return blocked;
}

describe('createPlaySoundListener', () => {
  it('forwards blocked and moved outcomes to SoundPlayer', () => {
    const sound = createMockSoundPlayer();
    const listener = createPlaySoundListener(sound.player);
    const blocked = createBlockedMoveOutcome();
    const lethal = resolveMove(APP_ONE_MOVE_FROM_GAME_OVER, Direction.RIGHT);
    if (lethal.status !== MoveOutcomeStatus.MOVED) {
      throw new Error('Expected lethal moved outcome');
    }

    listener.onMoveResolved?.(blocked, MoveInputSource.TOUCH);
    listener.onMoveResolved?.(lethal, MoveInputSource.KEYBOARD_OR_MOUSE);

    expect(sound.playedEvents).toEqual([
      { type: SoundEventType.BLOCKED },
      { type: SoundEventType.STEP, wrapped: false },
      { type: SoundEventType.GAME_OVER },
    ]);
  });
});

describe('createPlayHudListener', () => {
  it('syncs score/streak and clears notice on run start and continue', () => {
    const { hud, scores, streaks, notices } = createRecordingHud();
    const listener = createPlayHudListener(hud);

    listener.onRunStarted?.(APP_ZERO_SCORE_STATE);
    listener.onRunContinued?.({
      ...APP_ONE_MOVE_FROM_CAPTURE,
      captureStreak: 3,
    });

    expect(scores).toEqual([0, 40]);
    expect(streaks).toEqual([0, 3]);
    expect(notices).toEqual([null, null]);
  });

  it('ignores blocked moves without mutating HUD state', () => {
    const { hud, scores, streaks, notices } = createRecordingHud();
    const listener = createPlayHudListener(hud);
    const blocked = createBlockedMoveOutcome();

    expect(listener.onMoveResolved).toBeDefined();
    listener.onMoveResolved?.(blocked, MoveInputSource.TOUCH);

    expect(scores).toEqual([]);
    expect(streaks).toEqual([]);
    expect(notices).toEqual([]);
  });

  it('emits capture notices and clears notices on step, reset, and lethal moves', () => {
    const { hud, scores, streaks, notices } = createRecordingHud();
    const listener = createPlayHudListener(hud);

    const capture = resolveMove(APP_ONE_MOVE_FROM_CAPTURE, Direction.RIGHT, {
      roundTiming: { elapsedMs: 100, profile: TimingProfile.DESKTOP },
    });
    const step = resolveMove(APP_ZERO_SCORE_STATE, Direction.UP);
    const reset = resolveMove(APP_ONE_MOVE_FROM_ZERO_RESET, Direction.RIGHT);
    const lethal = resolveMove(APP_ONE_MOVE_FROM_GAME_OVER, Direction.RIGHT);
    if (
      capture.status !== MoveOutcomeStatus.MOVED ||
      capture.kind !== MoveTransitionKind.CAPTURE ||
      step.status !== MoveOutcomeStatus.MOVED ||
      step.kind !== MoveTransitionKind.STEP ||
      step.becameGameOver ||
      reset.status !== MoveOutcomeStatus.MOVED ||
      lethal.status !== MoveOutcomeStatus.MOVED
    ) {
      throw new Error('Expected moved outcomes from fixtures');
    }

    listener.onMoveResolved?.(capture, MoveInputSource.KEYBOARD_OR_MOUSE);
    listener.onMoveResolved?.(step, MoveInputSource.TOUCH);
    listener.onMoveResolved?.(reset, MoveInputSource.TOUCH);
    listener.onMoveResolved?.(lethal, MoveInputSource.KEYBOARD_OR_MOUSE);
    // Lethal captures (becameGameOver: true) must also clear the capture notice.
    listener.onMoveResolved?.(
      { ...capture, becameGameOver: true },
      MoveInputSource.KEYBOARD_OR_MOUSE,
    );

    expect(scores).toEqual([52, 0, 30, 66, 52]);
    expect(streaks).toEqual([1, 0, 0, 0, 1]);
    expect(notices).toEqual([
      {
        total: 12,
        base: 10,
        streakBonus: 0,
        timeBonus: 2,
        streak: 1,
      },
      null,
      null,
      null,
      null,
    ]);
  });
});
