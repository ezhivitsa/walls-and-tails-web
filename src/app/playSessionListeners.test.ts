/**
 * Unit tests for standard `PlaySessionListener` factories
 * (`src/app/playSessionListeners.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { SoundEventType } from '../audio';
import {
  Direction,
  MoveBlockReason,
  MoveOutcomeStatus,
  MoveTransitionKind,
  resolveMove,
  TimingProfile,
  WallSide,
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

describe('createPlaySoundListener', () => {
  it('forwards blocked and moved outcomes to SoundPlayer', () => {
    const sound = createMockSoundPlayer();
    const listener = createPlaySoundListener(sound.player);
    const blocked = {
      status: MoveOutcomeStatus.BLOCKED as const,
      nextState: APP_ZERO_SCORE_STATE,
      fromCell: { row: 2, col: 2 },
      direction: Direction.UP,
      wrapped: false,
      blocker: {
        kind: MoveBlockReason.WALL as const,
        wall: { row: 2, col: 2, side: WallSide.TOP },
      },
    };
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

  it('ignores blocked moves, emits capture notices, and clears notices on step/reset/Game Over', () => {
    const { hud, scores, streaks, notices } = createRecordingHud();
    const listener = createPlayHudListener(hud);

    const blocked = {
      status: MoveOutcomeStatus.BLOCKED as const,
      nextState: APP_ZERO_SCORE_STATE,
      fromCell: { row: 2, col: 2 },
      direction: Direction.UP,
      wrapped: false,
      blocker: {
        kind: MoveBlockReason.WALL as const,
        wall: { row: 2, col: 2, side: WallSide.TOP },
      },
    };
    const capture = resolveMove(APP_ONE_MOVE_FROM_CAPTURE, Direction.RIGHT, {
      roundTiming: { elapsedMs: 100, profile: TimingProfile.DESKTOP },
    });
    const reset = resolveMove(APP_ONE_MOVE_FROM_ZERO_RESET, Direction.RIGHT);
    const lethal = resolveMove(APP_ONE_MOVE_FROM_GAME_OVER, Direction.RIGHT);
    if (
      capture.status !== MoveOutcomeStatus.MOVED ||
      capture.kind !== MoveTransitionKind.CAPTURE ||
      reset.status !== MoveOutcomeStatus.MOVED ||
      lethal.status !== MoveOutcomeStatus.MOVED
    ) {
      throw new Error('Expected moved outcomes from fixtures');
    }

    listener.onMoveResolved?.(blocked, MoveInputSource.TOUCH);
    expect(scores).toEqual([]);
    expect(streaks).toEqual([]);
    expect(notices).toEqual([]);

    listener.onMoveResolved?.(capture, MoveInputSource.KEYBOARD_OR_MOUSE);
    listener.onMoveResolved?.(reset, MoveInputSource.TOUCH);
    listener.onMoveResolved?.(lethal, MoveInputSource.KEYBOARD_OR_MOUSE);
    // Defensive: even a hypothetical lethal capture clears the capture notice.
    listener.onMoveResolved?.(
      { ...capture, becameGameOver: true },
      MoveInputSource.KEYBOARD_OR_MOUSE,
    );

    expect(scores).toEqual([52, 30, 66, 52]);
    expect(streaks).toEqual([1, 0, 0, 1]);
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
    ]);
  });
});
