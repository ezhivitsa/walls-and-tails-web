/**
 * Unit tests for shared `MoveOutcome -> SoundPlayer` audio playback mapping
 * (`src/app/moveSound.ts`).
 */
import { describe, expect, it } from 'bun:test';

import {
  type CaptureMoveOutcome,
  Direction,
  type GameState,
  GameStatus,
  MoveBlockReason,
  type MovedMoveOutcome,
  type MoveOutcome,
  MoveOutcomeStatus,
  MoveTransitionKind,
  type StepMoveOutcome,
  TargetType,
  WallSide,
  type ZeroStepResetMoveOutcome,
} from '@walls-and-tails/shared/game';

import { SoundEventType } from '../audio';
import { playMoveOutcomeSounds, TEST_ONLY } from './moveSound';
import { createMockSoundPlayer } from './testing/testUtils';

const { toTransitionSoundEvent } = TEST_ONLY;

/** Builds a minimal valid `GameState` fixture for sound-mapping tests. */
function makeState(overrides: Partial<GameState> = {}): GameState {
  return {
    status: GameStatus.PLAYING,
    score: 0,
    captures: 0,
    captureStreak: 0,
    bestStreak: 0,
    round: 1,
    startSteps: 3,
    steps: [{ cell: { row: 2, col: 2 }, number: 2 }],
    target: { cell: { row: 4, col: 4 }, type: TargetType.ADD_WALL },
    activeWalls: [],
    ...overrides,
  };
}

/** Builds a `StepMoveOutcome` with configurable wrap and game-over flags. */
function makeStepOutcome(options: {
  readonly wrapped: boolean;
  readonly becameGameOver?: boolean;
}): StepMoveOutcome {
  const becameGameOver = options.becameGameOver ?? false;
  return {
    status: MoveOutcomeStatus.MOVED,
    kind: MoveTransitionKind.STEP,
    nextState: makeState({
      status: becameGameOver ? GameStatus.GAME_OVER : GameStatus.PLAYING,
    }),
    fromCell: { row: 1, col: 5 },
    toCell: { row: 1, col: 0 },
    direction: Direction.RIGHT,
    wrapped: options.wrapped,
    addedWalls: [],
    removedWalls: [],
    clearedTail: [],
    capturedTarget: null,
    spawnedTarget: null,
    becameGameOver,
  };
}

describe('moveSound', () => {
  it('maps STEP (interior & wrapped), CAPTURE (including null next target), and ZERO_STEP_RESET cues', () => {
    const interiorStep = makeStepOutcome({ wrapped: false });
    const wrappedStep = makeStepOutcome({ wrapped: true });
    expect(toTransitionSoundEvent(interiorStep)).toEqual({
      type: SoundEventType.STEP,
      wrapped: false,
    });
    expect(toTransitionSoundEvent(wrappedStep)).toEqual({
      type: SoundEventType.STEP,
      wrapped: true,
    });

    const capture: CaptureMoveOutcome<null> = {
      status: MoveOutcomeStatus.MOVED,
      kind: MoveTransitionKind.CAPTURE,
      nextState: { ...makeState({ score: 10, captures: 1 }), target: null },
      fromCell: { row: 1, col: 0 },
      toCell: { row: 2, col: 0 },
      direction: Direction.DOWN,
      wrapped: false,
      capturedTarget: { cell: { row: 2, col: 0 }, type: TargetType.ADD_WALL },
      spawnedTarget: null,
      addedWalls: [{ row: 2, col: 1, side: WallSide.RIGHT }],
      removedWalls: [],
      clearedTail: [{ cell: { row: 1, col: 0 }, number: 1 }],
      scoreBreakdown: {
        total: 10,
        base: 10,
        streakBonus: 0,
        timeBonus: 0,
        nextStreak: 1,
      },
      becameGameOver: false,
    };
    expect(toTransitionSoundEvent(capture)).toEqual({
      type: SoundEventType.CAPTURE,
      addedWallCount: 1,
      removedWallCount: 0,
    });

    const reset: ZeroStepResetMoveOutcome<null> = {
      status: MoveOutcomeStatus.MOVED,
      kind: MoveTransitionKind.ZERO_STEP_RESET,
      nextState: { ...makeState({ round: 2, startSteps: 4 }), target: null },
      fromCell: { row: 3, col: 2 },
      toCell: { row: 3, col: 3 },
      direction: Direction.RIGHT,
      wrapped: false,
      capturedTarget: null,
      spawnedTarget: null,
      addedWalls: [],
      removedWalls: [],
      clearedTail: [{ cell: { row: 3, col: 2 }, number: 0 }],
      streakBroken: false,
      becameGameOver: false,
    };
    expect(toTransitionSoundEvent(reset)).toEqual({
      type: SoundEventType.ZERO_STEP_RESET,
    });
  });

  it('plays silence on IGNORED, BLOCKED thud on BLOCKED, and appends GAME_OVER on lethal moves', () => {
    const sound = createMockSoundPlayer();

    playMoveOutcomeSounds(sound.player, {
      status: MoveOutcomeStatus.IGNORED,
      nextState: makeState({ status: GameStatus.GAME_OVER }),
    });
    expect(sound.playedEvents).toEqual([]);

    playMoveOutcomeSounds(sound.player, {
      status: MoveOutcomeStatus.BLOCKED,
      nextState: makeState(),
      fromCell: { row: 2, col: 2 },
      direction: Direction.UP,
      wrapped: false,
      blocker: {
        kind: MoveBlockReason.WALL,
        wall: { row: 2, col: 2, side: WallSide.TOP },
      },
    });
    expect(sound.playedEvents).toEqual([{ type: SoundEventType.BLOCKED }]);

    sound.playedEvents.length = 0;
    playMoveOutcomeSounds(
      sound.player,
      makeStepOutcome({ wrapped: false, becameGameOver: true }),
    );
    expect(sound.playedEvents).toEqual([
      { type: SoundEventType.STEP, wrapped: false },
      { type: SoundEventType.GAME_OVER },
    ]);
  });

  it('throws RangeError on malformed runtime move outcome kinds or statuses', () => {
    const sound = createMockSoundPlayer();

    expect(() =>
      toTransitionSoundEvent({
        ...makeStepOutcome({ wrapped: false }),
        kind: 'teleport' as MoveTransitionKind.STEP,
      } as unknown as MovedMoveOutcome),
    ).toThrow(RangeError);
    expect(() =>
      playMoveOutcomeSounds(sound.player, {
        status: 'invalid' as MoveOutcomeStatus.IGNORED,
        nextState: makeState(),
      } as unknown as MoveOutcome),
    ).toThrow(RangeError);
  });
});
