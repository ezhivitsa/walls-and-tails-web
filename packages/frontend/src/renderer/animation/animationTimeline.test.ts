/**
 * Pure unit tests for `BoardAnimationTimeline` and easing curves
 * (`src/renderer/animation/`).
 */
import { describe, expect, it } from 'bun:test';

import {
  type BlockedMoveOutcome,
  type CaptureMoveOutcome,
  Direction,
  type GameState,
  GameStatus,
  MoveBlockReason,
  MoveOutcomeStatus,
  MoveTransitionKind,
  type StepMoveOutcome,
  TargetType,
  type WallEdge,
  wallKey,
  WallSide,
  type ZeroStepResetMoveOutcome,
} from '@walls-and-tails/shared/game';

import {
  computeTrackProgress,
  glideNumeralAlpha,
  highlightEnvelope,
  recoilEnvelope,
  TEST_ONLY as EASING_TEST_ONLY,
} from './easing';
import {
  ANIMATION_TIMING,
  BlockerHighlightKind,
  type BoardAnimationFrame,
  BoardAnimationTimeline,
  HeadMotionKind,
  type HeadWrapGlideSample,
} from './index';

const { clamp01 } = EASING_TEST_ONLY;

/** Samples a non-null animation frame at `nowMs`, throwing if already idle. */
function requireFrame(
  timeline: BoardAnimationTimeline,
  nowMs: number,
): BoardAnimationFrame {
  const frame = timeline.sample(nowMs);
  if (!frame) {
    throw new Error(`Expected active animation frame at ${nowMs}ms`);
  }
  return frame;
}

/** Returns the first element of a non-empty array or throws in tests. */
function requireFirst<T>(items: readonly T[]): T {
  const first = items[0];
  if (first === undefined) {
    throw new Error('Expected at least one sampled animation item');
  }
  return first;
}

/** Asserts that a sampled value is non-null and returns it narrowed. */
function requirePresent<T>(value: T | null | undefined, label: string): T {
  if (value === null || value === undefined) {
    throw new Error(`Expected ${label} to be present`);
  }
  return value;
}

/** Returns a sampled `WRAP_GLIDE` head motion or throws in tests. */
function requireWrapGlide(frame: BoardAnimationFrame): HeadWrapGlideSample {
  if (frame.headMotion?.kind !== HeadMotionKind.WRAP_GLIDE) {
    throw new Error(
      `Expected wrap_glide headMotion, got ${frame.headMotion?.kind ?? 'null'}`,
    );
  }
  return frame.headMotion;
}

/** Builds a minimal valid `GameState` fixture for animation track tests. */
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

/** Builds a `StepMoveOutcome` between two cells along `direction`. */
function makeStepOutcome(options: {
  readonly from: { readonly row: number; readonly col: number };
  readonly to: { readonly row: number; readonly col: number };
  readonly direction: Direction;
  readonly wrapped?: boolean;
  readonly headNumber?: number;
}): StepMoveOutcome {
  const { from, to, direction, wrapped = false, headNumber = 1 } = options;
  return {
    status: MoveOutcomeStatus.MOVED,
    kind: MoveTransitionKind.STEP,
    nextState: makeState({
      steps: [
        { cell: from, number: headNumber + 1 },
        { cell: to, number: headNumber },
      ],
    }),
    fromCell: from,
    toCell: to,
    direction,
    wrapped,
    addedWalls: [],
    removedWalls: [],
    clearedTail: [],
    capturedTarget: null,
    spawnedTarget: null,
    becameGameOver: false,
  };
}

/** Builds a `CaptureMoveOutcome` with configurable wall deltas and target. */
function makeCaptureOutcome(options: {
  readonly addedWalls?: readonly WallEdge[];
  readonly removedWalls?: readonly WallEdge[];
  readonly capturedTarget?: {
    readonly cell: { readonly row: number; readonly col: number };
    readonly type: TargetType;
  };
  readonly spawnedCell?: { readonly row: number; readonly col: number };
  readonly spawnedType?: TargetType;
}): CaptureMoveOutcome {
  const addedWalls = options.addedWalls ?? [];
  const removedWalls = options.removedWalls ?? [];
  const spawnedTarget = {
    cell: options.spawnedCell ?? { row: 5, col: 5 },
    type: options.spawnedType ?? TargetType.REMOVE_WALL,
  };
  const capturedTarget = options.capturedTarget ?? {
    cell: { row: 2, col: 3 },
    type: TargetType.ADD_WALL,
  };
  return {
    status: MoveOutcomeStatus.MOVED,
    kind: MoveTransitionKind.CAPTURE,
    nextState: makeState({
      score: 10,
      captures: 1,
      captureStreak: 1,
      bestStreak: 1,
      round: 2,
      activeWalls: [...addedWalls],
      steps: [{ cell: capturedTarget.cell, number: 3 }],
      target: spawnedTarget,
    }),
    fromCell: { row: 2, col: 2 },
    toCell: capturedTarget.cell,
    direction: Direction.RIGHT,
    wrapped: false,
    addedWalls,
    removedWalls,
    clearedTail: [
      { cell: { row: 2, col: 1 }, number: 2 },
      { cell: { row: 2, col: 2 }, number: 1 },
    ],
    capturedTarget,
    spawnedTarget,
    scoreBreakdown: {
      total: 10,
      base: 10,
      streakBonus: 0,
      timeBonus: 0,
      nextStreak: 1,
    },
    becameGameOver: false,
  };
}

describe('BoardAnimationTimeline', () => {
  it('interpolates normal head glide monotonically, fades in numeral, and settles to null at t = 1', () => {
    const timeline = new BoardAnimationTimeline();
    const outcome = makeStepOutcome({
      from: { row: 2, col: 2 },
      to: { row: 2, col: 3 },
      direction: Direction.RIGHT,
    });

    timeline.applyOutcome(outcome, { nowMs: 1000, reducedMotion: false });

    const startFrame = timeline.sample(/* nowMs= */ 1000);
    expect(startFrame?.headMotion).toEqual({
      kind: HeadMotionKind.GLIDE,
      position: { row: 2, col: 2 },
      numeralAlpha: 0,
    });

    // Vsync timestamp slightly earlier than startMs clamps cleanly to progress 0.
    const skewFrame = timeline.sample(/* nowMs= */ 995);
    expect(skewFrame?.headMotion).toEqual({
      kind: HeadMotionKind.GLIDE,
      position: { row: 2, col: 2 },
      numeralAlpha: 0,
    });

    const earlyFrame = requireFrame(timeline, /* nowMs= */ 1012);
    expect(earlyFrame.headMotion?.kind).toBe(HeadMotionKind.GLIDE);
    if (earlyFrame.headMotion?.kind === HeadMotionKind.GLIDE) {
      expect(earlyFrame.headMotion.numeralAlpha).toBeGreaterThan(0);
      expect(earlyFrame.headMotion.numeralAlpha).toBeLessThan(1);
    }

    const midFrame = requireFrame(
      timeline,
      /* nowMs= */ 1000 + ANIMATION_TIMING.headGlideMs / 2,
    );
    expect(midFrame.headMotion).toEqual({
      kind: HeadMotionKind.GLIDE,
      position: { row: 2, col: 2.875 },
      numeralAlpha: 1,
    });

    expect(
      timeline.sample(/* nowMs= */ 1000 + ANIMATION_TIMING.headGlideMs),
    ).toBeNull();
  });

  // At t = 0.5, easeOutCubic(0.5) === 0.875 cells of displacement.
  for (const testCase of [
    {
      direction: Direction.RIGHT,
      from: { row: 2, col: 5 },
      to: { row: 2, col: 0 },
      expectedExit: { row: 2, col: 5.875 },
      expectedEnter: { row: 2, col: -0.125 },
    },
    {
      direction: Direction.LEFT,
      from: { row: 2, col: 0 },
      to: { row: 2, col: 5 },
      expectedExit: { row: 2, col: -0.875 },
      expectedEnter: { row: 2, col: 5.125 },
    },
    {
      direction: Direction.DOWN,
      from: { row: 5, col: 3 },
      to: { row: 0, col: 3 },
      expectedExit: { row: 5.875, col: 3 },
      expectedEnter: { row: -0.125, col: 3 },
    },
    {
      direction: Direction.UP,
      from: { row: 0, col: 3 },
      to: { row: 5, col: 3 },
      expectedExit: { row: -0.875, col: 3 },
      expectedEnter: { row: 5.125, col: 3 },
    },
  ]) {
    it(`produces exact dual-ghost edge-crossing positions when wrapping ${testCase.direction}`, () => {
      const timeline = new BoardAnimationTimeline();

      timeline.applyOutcome(
        makeStepOutcome({
          from: testCase.from,
          to: testCase.to,
          direction: testCase.direction,
          wrapped: true,
        }),
        { nowMs: 100, reducedMotion: false },
      );

      const mid = requireFrame(
        timeline,
        /* nowMs= */ 100 + ANIMATION_TIMING.headGlideMs / 2,
      );
      expect(requireWrapGlide(mid)).toEqual({
        kind: HeadMotionKind.WRAP_GLIDE,
        exitPosition: testCase.expectedExit,
        enterPosition: testCase.expectedEnter,
        numeralAlpha: 1,
      });
    });
  }

  it('commits B orthogonally on rapid perpendicular moves A->B->C with zero diagonal corner cut', () => {
    const timeline = new BoardAnimationTimeline();
    const moveAB = makeStepOutcome({
      from: { row: 2, col: 1 },
      to: { row: 2, col: 2 },
      direction: Direction.RIGHT,
    });
    const moveBC = makeStepOutcome({
      from: { row: 2, col: 2 },
      to: { row: 3, col: 2 },
      direction: Direction.DOWN,
    });

    timeline.applyOutcome(moveAB, { nowMs: 0, reducedMotion: false });
    // Interrupt 40ms into A->B with a perpendicular move B->C.
    timeline.applyOutcome(moveBC, { nowMs: 40, reducedMotion: false });

    const frameAtInterrupt = timeline.sample(/* nowMs= */ 40);
    expect(frameAtInterrupt?.headMotion).toEqual({
      kind: HeadMotionKind.GLIDE,
      position: { row: 2, col: 2 },
      numeralAlpha: 0,
    });

    const frameMidBC = requireFrame(timeline, /* nowMs= */ 80);
    expect(frameMidBC.headMotion?.kind).toBe(HeadMotionKind.GLIDE);
    if (frameMidBC.headMotion?.kind === HeadMotionKind.GLIDE) {
      // Strictly orthogonal along column 2 — never diagonally between col 1 and col 2.
      expect(frameMidBC.headMotion.position.col).toBe(2);
      expect(frameMidBC.headMotion.position.row).toBeGreaterThan(2);
      expect(frameMidBC.headMotion.position.row).toBeLessThan(3);
    }
  });

  it('hands off same wallKey cleanly across add->remove and remove->add without duplicates', () => {
    const timeline = new BoardAnimationTimeline();
    const wall: WallEdge = { row: 1, col: 2, side: WallSide.TOP };
    const key = wallKey(wall);

    // Add wall at t=0 -> draw-in begins after 60ms delay.
    timeline.applyOutcome(makeCaptureOutcome({ addedWalls: [wall] }), {
      nowMs: 0,
      reducedMotion: false,
    });
    const midDraw = requireFrame(timeline, /* nowMs= */ 120);
    expect(midDraw.wallDrawIns).toHaveLength(1);
    const partialProgress = requireFirst(midDraw.wallDrawIns).progress;
    expect(partialProgress).toBeGreaterThan(0);
    expect(partialProgress).toBeLessThan(1);

    // Remove the exact same wall at t=120 -> transitions immediately to fade-out
    // preserving partial clipProgress and leaving zero draw-in entry.
    timeline.applyOutcome(makeCaptureOutcome({ removedWalls: [wall] }), {
      nowMs: 120,
      reducedMotion: false,
    });
    const handoff = requireFrame(timeline, /* nowMs= */ 150);
    expect(handoff.wallDrawIns).toEqual([]);
    expect(handoff.wallFadeOuts).toHaveLength(1);
    const fadedWall = requireFirst(handoff.wallFadeOuts);
    expect(fadedWall.key).toBe(key);
    expect(fadedWall.clipProgress).toBeCloseTo(
      partialProgress,
      /* numDigits= */ 5,
    );
    expect(fadedWall.alpha).toBeLessThan(1);

    // Re-add the same wall at t=160 -> replaces fade-out with fresh draw-in.
    timeline.applyOutcome(makeCaptureOutcome({ addedWalls: [wall] }), {
      nowMs: 160,
      reducedMotion: false,
    });
    const readded = requireFrame(timeline, /* nowMs= */ 240);
    expect(readded.wallFadeOuts).toEqual([]);
    expect(readded.wallDrawIns).toHaveLength(1);
    expect(requireFirst(readded.wallDrawIns).key).toBe(key);
  });

  it('treats an unpruned expired wall draw-in identically to a pruned resting wall on removal', () => {
    const unpruned = new BoardAnimationTimeline();
    const pruned = new BoardAnimationTimeline();
    const wall: WallEdge = { row: 1, col: 2, side: WallSide.TOP };

    unpruned.applyOutcome(makeCaptureOutcome({ addedWalls: [wall] }), {
      nowMs: 0,
      reducedMotion: false,
    });
    pruned.applyOutcome(makeCaptureOutcome({ addedWalls: [wall] }), {
      nowMs: 0,
      reducedMotion: false,
    });
    // Prune only the second timeline right after draw-in expires (240ms).
    pruned.sample(/* nowMs= */ 241);

    unpruned.applyOutcome(makeCaptureOutcome({ removedWalls: [wall] }), {
      nowMs: 245,
      reducedMotion: false,
    });
    pruned.applyOutcome(makeCaptureOutcome({ removedWalls: [wall] }), {
      nowMs: 245,
      reducedMotion: false,
    });

    // At 270ms (inside the 50ms resting fade delay), both walls remain at alpha=1.
    const unprunedFade = requireFirst(
      requireFrame(unpruned, /* nowMs= */ 270).wallFadeOuts,
    );
    const prunedFade = requireFirst(
      requireFrame(pruned, /* nowMs= */ 270).wallFadeOuts,
    );
    expect(unprunedFade).toEqual(prunedFade);
    expect(unprunedFade.alpha).toBe(1);
    expect(unprunedFade.clipProgress).toBe(1);
  });

  it('drops an added wall silently if removed before its draw-in delay begins', () => {
    const timeline = new BoardAnimationTimeline();
    const wall: WallEdge = { row: 3, col: 4, side: WallSide.RIGHT };

    timeline.applyOutcome(makeCaptureOutcome({ addedWalls: [wall] }), {
      nowMs: 0,
      reducedMotion: false,
    });
    // Removed at t=20ms while still inside the 60ms stagger delay.
    timeline.applyOutcome(makeCaptureOutcome({ removedWalls: [wall] }), {
      nowMs: 20,
      reducedMotion: false,
    });

    const frame = timeline.sample(/* nowMs= */ 40);
    expect(frame?.wallDrawIns).toEqual([]);
    expect(frame?.wallFadeOuts).toEqual([]);
  });

  it('caps simultaneous removed-wall ghost strokes under rapid captures', () => {
    const timeline = new BoardAnimationTimeline();
    const walls: WallEdge[] = Array.from({ length: 12 }, (_, i) => ({
      row: Math.floor(i / 6),
      col: i % 6,
      side: WallSide.TOP,
    }));

    timeline.applyOutcome(makeCaptureOutcome({ removedWalls: walls }), {
      nowMs: 0,
      reducedMotion: false,
    });

    const frame = timeline.sample(/* nowMs= */ 60);
    expect(frame?.wallFadeOuts).toHaveLength(
      ANIMATION_TIMING.maxRemovedWallGhosts,
    );
  });

  it('runs capture micro-stagger (0-110ms head/pop/tail, 60-250ms walls/spawn)', () => {
    const timeline = new BoardAnimationTimeline();
    const added: WallEdge = { row: 0, col: 1, side: WallSide.TOP };
    const removed: WallEdge = { row: 4, col: 4, side: WallSide.RIGHT };

    timeline.applyOutcome(
      makeCaptureOutcome({ addedWalls: [added], removedWalls: [removed] }),
      { nowMs: 0, reducedMotion: false },
    );

    // At t=30ms: head gliding, captured target popping, cleared tail fading,
    // while added wall and spawned target wait at progress=0 during stagger.
    const early = requireFrame(timeline, /* nowMs= */ 30);
    expect(early.headMotion?.kind).toBe(HeadMotionKind.GLIDE);
    expect(early.capturedTargets).toHaveLength(1);
    expect(requireFirst(early.capturedTargets).revealProgress).toBe(1);
    expect(early.clearedTails).toHaveLength(1);
    expect(requireFirst(early.wallDrawIns).progress).toBe(0);
    expect(early.targetSpawn?.progress).toBe(0);

    // At t=130ms: head/pop/tail completed; wall draw-in, wall fade-out, and
    // spawned target sweep are actively progressing.
    const late = requireFrame(timeline, /* nowMs= */ 130);
    expect(late.headMotion).toBeNull();
    expect(late.capturedTargets).toEqual([]);
    expect(late.clearedTails).toEqual([]);
    expect(requireFirst(late.wallDrawIns).progress).toBeGreaterThan(0);
    expect(requireFirst(late.wallFadeOuts).alpha).toBeLessThan(1);
    expect(late.targetSpawn?.progress).toBeGreaterThan(0);

    // At t=250ms: every capture track has settled cleanly to resting state.
    expect(timeline.sample(/* nowMs= */ 250)).toBeNull();
  });

  it('hands partial spawn reveal to recapture pop and skips pop at zero reveal', () => {
    const partialTimeline = new BoardAnimationTimeline();
    const spawned = { cell: { row: 2, col: 4 }, type: TargetType.REMOVE_WALL };

    partialTimeline.applyOutcome(
      makeCaptureOutcome({
        spawnedCell: spawned.cell,
        spawnedType: spawned.type,
      }),
      { nowMs: 0, reducedMotion: false },
    );
    partialTimeline.applyOutcome(
      makeCaptureOutcome({
        capturedTarget: spawned,
        spawnedCell: { row: 5, col: 5 },
      }),
      { nowMs: 90, reducedMotion: false },
    );

    const partialFrame = requireFrame(partialTimeline, /* nowMs= */ 100);
    expect(partialFrame.capturedTargets).toHaveLength(1);
    const partialPop = requireFirst(partialFrame.capturedTargets);
    expect(partialPop.target).toEqual(spawned);
    expect(partialPop.revealProgress).toBeGreaterThan(0);
    expect(partialPop.revealProgress).toBeLessThan(0.42);

    const zeroTimeline = new BoardAnimationTimeline();
    zeroTimeline.applyOutcome(
      makeCaptureOutcome({
        spawnedCell: spawned.cell,
        spawnedType: spawned.type,
      }),
      { nowMs: 0, reducedMotion: false },
    );
    zeroTimeline.applyOutcome(
      makeCaptureOutcome({
        capturedTarget: spawned,
        spawnedCell: { row: 5, col: 5 },
      }),
      { nowMs: 40, reducedMotion: false },
    );

    // At 40ms the old spawn had 0 reveal, so its pop is skipped while clearedTail & next spawn proceed.
    const zeroFrame = requireFrame(zeroTimeline, /* nowMs= */ 50);
    expect(zeroFrame.capturedTargets.map((pop) => pop.target.cell)).toEqual([
      { row: 2, col: 3 },
    ]);
    expect(zeroFrame.clearedTails).toHaveLength(2);
    expect(zeroFrame.targetSpawn?.target.cell).toEqual({ row: 5, col: 5 });
  });

  it('animates 0-step reset cleared-tail ghost fade and same-cell target respawn', () => {
    const timeline = new BoardAnimationTimeline();
    const sameTarget = { cell: { row: 4, col: 4 }, type: TargetType.ADD_WALL };
    const resetOutcome: ZeroStepResetMoveOutcome = {
      status: MoveOutcomeStatus.MOVED,
      kind: MoveTransitionKind.ZERO_STEP_RESET,
      nextState: makeState({
        round: 2,
        steps: [{ cell: { row: 2, col: 3 }, number: 3 }],
        target: sameTarget,
      }),
      fromCell: { row: 2, col: 2 },
      toCell: { row: 2, col: 3 },
      direction: Direction.RIGHT,
      wrapped: false,
      addedWalls: [],
      removedWalls: [],
      clearedTail: [
        { cell: { row: 1, col: 2 }, number: 1 },
        { cell: { row: 2, col: 2 }, number: 0 },
      ],
      capturedTarget: null,
      spawnedTarget: sameTarget,
      streakBroken: false,
      becameGameOver: false,
    };

    timeline.applyOutcome(resetOutcome, { nowMs: 0, reducedMotion: false });

    const early = requireFrame(timeline, /* nowMs= */ 40);
    expect(early.capturedTargets).toEqual([]);
    expect(early.clearedTails).toHaveLength(1);
    const tailGhost = requireFirst(early.clearedTails);
    expect(tailGhost.steps).toHaveLength(2);
    expect(tailGhost.alpha).toBeGreaterThan(0);
    expect(tailGhost.alpha).toBeLessThan(1);

    const spawnMid = requireFrame(timeline, /* nowMs= */ 150);
    expect(spawnMid.targetSpawn?.target).toEqual(sameTarget);
    expect(spawnMid.targetSpawn?.progress).toBeGreaterThan(0);
    expect(spawnMid.targetSpawn?.progress).toBeLessThan(1);
  });

  it('tracks wall blocker recoil and clears highlight when that wall is removed', () => {
    const timeline = new BoardAnimationTimeline();
    const wall: WallEdge = { row: 0, col: 2, side: WallSide.TOP };
    const wallBlocked: BlockedMoveOutcome = {
      status: MoveOutcomeStatus.BLOCKED,
      nextState: makeState({
        activeWalls: [wall],
        steps: [{ cell: { row: 0, col: 2 }, number: 3 }],
      }),
      fromCell: { row: 0, col: 2 },
      direction: Direction.UP,
      wrapped: true,
      blocker: { kind: MoveBlockReason.WALL, wall },
    };

    timeline.applyOutcome(wallBlocked, { nowMs: 0, reducedMotion: false });

    const peak = requireFrame(timeline, /* nowMs= */ 35);
    const recoil = requirePresent(peak.headMotion, 'recoil headMotion');
    expect(recoil.kind).toBe(HeadMotionKind.RECOIL);
    if (recoil.kind === HeadMotionKind.RECOIL) {
      expect(recoil.position.row).toBeLessThan(0);
    }
    const wallBlocker = requirePresent(
      peak.blockerHighlight,
      'wall blockerHighlight',
    );
    expect(wallBlocker).toMatchObject({
      kind: BlockerHighlightKind.WALL,
      wall,
      direction: Direction.UP,
      reducedMotion: false,
    });
    expect(wallBlocker.intensity).toBeGreaterThan(0.5);

    timeline.applyOutcome(makeCaptureOutcome({ removedWalls: [wall] }), {
      nowMs: 50,
      reducedMotion: false,
    });

    expect(requireFrame(timeline, /* nowMs= */ 60).blockerHighlight).toBeNull();
  });

  it('clears tail blocker highlight on capture/reset tail clear and on entering RESET phase', () => {
    const tailBlocked: BlockedMoveOutcome = {
      status: MoveOutcomeStatus.BLOCKED,
      nextState: makeState(),
      fromCell: { row: 2, col: 2 },
      direction: Direction.LEFT,
      wrapped: false,
      blocker: { kind: MoveBlockReason.TAIL, cell: { row: 2, col: 1 } },
    };

    const captureTimeline = new BoardAnimationTimeline();
    captureTimeline.applyOutcome(tailBlocked, {
      nowMs: 300,
      reducedMotion: false,
    });
    expect(
      requireFrame(captureTimeline, /* nowMs= */ 340).blockerHighlight,
    ).toMatchObject({
      kind: BlockerHighlightKind.TAIL,
      cell: { row: 2, col: 1 },
    });

    captureTimeline.applyOutcome(makeCaptureOutcome({}), {
      nowMs: 360,
      reducedMotion: false,
    });
    expect(
      requireFrame(captureTimeline, /* nowMs= */ 370).blockerHighlight,
    ).toBeNull();

    const resetPhaseTimeline = new BoardAnimationTimeline();
    resetPhaseTimeline.applyOutcome(tailBlocked, {
      nowMs: 300,
      reducedMotion: false,
    });
    resetPhaseTimeline.applyOutcome(
      makeStepOutcome({
        from: { row: 2, col: 2 },
        to: { row: 2, col: 3 },
        direction: Direction.RIGHT,
        headNumber: 0,
      }),
      { nowMs: 360, reducedMotion: false },
    );
    expect(
      requireFrame(resetPhaseTimeline, /* nowMs= */ 370).blockerHighlight,
    ).toBeNull();
  });

  it('retains locked-target highlight across 4 -> 3 countdown steps and clears it at 3 -> 2', () => {
    const timeline = new BoardAnimationTimeline();
    const lockedBlocked: BlockedMoveOutcome = {
      status: MoveOutcomeStatus.BLOCKED,
      nextState: makeState({
        steps: [{ cell: { row: 2, col: 2 }, number: 4 }],
      }),
      fromCell: { row: 2, col: 2 },
      direction: Direction.RIGHT,
      wrapped: false,
      blocker: {
        kind: MoveBlockReason.LOCKED_TARGET,
        cell: { row: 2, col: 3 },
      },
    };

    timeline.applyOutcome(lockedBlocked, { nowMs: 600, reducedMotion: false });
    expect(
      requireFrame(timeline, /* nowMs= */ 630).blockerHighlight,
    ).toMatchObject({
      kind: BlockerHighlightKind.LOCKED_TARGET,
      targetCell: { row: 2, col: 3 },
      headCell: { row: 2, col: 2 },
    });

    // Stepping 4 -> 3 keeps target locked, retaining the target cue with original headCell.
    timeline.applyOutcome(
      makeStepOutcome({
        from: { row: 2, col: 2 },
        to: { row: 1, col: 2 },
        direction: Direction.UP,
        headNumber: 3,
      }),
      { nowMs: 650, reducedMotion: false },
    );
    expect(
      requireFrame(timeline, /* nowMs= */ 660).blockerHighlight,
    ).toMatchObject({
      kind: BlockerHighlightKind.LOCKED_TARGET,
      targetCell: { row: 2, col: 3 },
      headCell: { row: 2, col: 2 },
    });

    // Stepping 3 -> 2 unlocks the target and clears the blocker highlight.
    timeline.applyOutcome(
      makeStepOutcome({
        from: { row: 1, col: 2 },
        to: { row: 1, col: 3 },
        direction: Direction.RIGHT,
        headNumber: 2,
      }),
      { nowMs: 680, reducedMotion: false },
    );
    expect(
      requireFrame(timeline, /* nowMs= */ 690).blockerHighlight,
    ).toBeNull();
  });

  it('settles active wall draw-in or target spawn immediately when bumped during stagger', () => {
    const timeline = new BoardAnimationTimeline();
    const wall: WallEdge = { row: 2, col: 3, side: WallSide.TOP };
    const spawnedCell = { row: 2, col: 4 };

    timeline.applyOutcome(
      makeCaptureOutcome({ addedWalls: [wall], spawnedCell }),
      { nowMs: 0, reducedMotion: false },
    );
    expect(requireFrame(timeline, /* nowMs= */ 10).wallDrawIns).toHaveLength(1);
    expect(requireFrame(timeline, /* nowMs= */ 10).targetSpawn).not.toBeNull();

    // Bump the newly added wall during its 60ms stagger delay.
    timeline.applyOutcome(
      {
        status: MoveOutcomeStatus.BLOCKED,
        nextState: makeState({ activeWalls: [wall] }),
        fromCell: { row: 2, col: 3 },
        direction: Direction.UP,
        wrapped: false,
        blocker: { kind: MoveBlockReason.WALL, wall },
      },
      { nowMs: 20, reducedMotion: false },
    );
    const afterWallBump = requireFrame(timeline, /* nowMs= */ 30);
    expect(afterWallBump.wallDrawIns).toEqual([]);
    expect(afterWallBump.blockerHighlight?.kind).toBe(
      BlockerHighlightKind.WALL,
    );

    // Bump the newly spawned locked target during its 70ms stagger delay.
    timeline.applyOutcome(
      {
        status: MoveOutcomeStatus.BLOCKED,
        nextState: makeState({
          steps: [{ cell: { row: 2, col: 3 }, number: 3 }],
        }),
        fromCell: { row: 2, col: 3 },
        direction: Direction.RIGHT,
        wrapped: false,
        blocker: { kind: MoveBlockReason.LOCKED_TARGET, cell: spawnedCell },
      },
      { nowMs: 40, reducedMotion: false },
    );
    const afterTargetBump = requireFrame(timeline, /* nowMs= */ 50);
    expect(afterTargetBump.targetSpawn).toBeNull();
    expect(afterTargetBump.blockerHighlight?.kind).toBe(
      BlockerHighlightKind.LOCKED_TARGET,
    );
  });

  it('suppresses slides/sweeps/recoil under reducedMotion while retaining stationary soft-fade blocker highlight', () => {
    const timeline = new BoardAnimationTimeline();

    // Moved outcomes produce zero active tracks under reducedMotion.
    timeline.applyOutcome(
      makeCaptureOutcome({
        addedWalls: [{ row: 1, col: 1, side: WallSide.TOP }],
      }),
      { nowMs: 0, reducedMotion: true },
    );
    expect(timeline.sample(/* nowMs= */ 0)).toBeNull();

    // Blocked outcome omits head recoil displacement but retains ~200ms fade.
    const blocked: BlockedMoveOutcome = {
      status: MoveOutcomeStatus.BLOCKED,
      nextState: makeState(),
      fromCell: { row: 2, col: 2 },
      direction: Direction.UP,
      wrapped: false,
      blocker: {
        kind: MoveBlockReason.WALL,
        wall: { row: 2, col: 2, side: WallSide.TOP },
      },
    };
    timeline.applyOutcome(blocked, { nowMs: 100, reducedMotion: true });

    const peak = requireFrame(timeline, /* nowMs= */ 130);
    expect(peak.headMotion).toBeNull();
    const peakBlocker = requirePresent(peak.blockerHighlight, 'peak blocker');
    const midBlocker = requirePresent(
      requireFrame(timeline, /* nowMs= */ 200).blockerHighlight,
      'mid blocker',
    );
    const lateBlocker = requirePresent(
      requireFrame(timeline, /* nowMs= */ 260).blockerHighlight,
      'late blocker',
    );
    expect(peakBlocker.reducedMotion).toBe(true);
    expect(peakBlocker.intensity).toBeGreaterThan(midBlocker.intensity);
    expect(midBlocker.intensity).toBeGreaterThan(lateBlocker.intensity);
    expect(
      timeline.sample(
        /* nowMs= */ 100 + ANIMATION_TIMING.blockerReducedHighlightMs,
      ),
    ).toBeNull();
  });

  it('flushes spatial tracks on switchToReducedMotion while keeping stationary blocker fade', () => {
    const timeline = new BoardAnimationTimeline();
    const blocked: BlockedMoveOutcome = {
      status: MoveOutcomeStatus.BLOCKED,
      nextState: makeState(),
      fromCell: { row: 2, col: 2 },
      direction: Direction.RIGHT,
      wrapped: false,
      blocker: { kind: MoveBlockReason.TAIL, cell: { row: 2, col: 3 } },
    };

    timeline.applyOutcome(blocked, { nowMs: 0, reducedMotion: false });
    expect(timeline.sample(/* nowMs= */ 20)?.headMotion?.kind).toBe(
      HeadMotionKind.RECOIL,
    );

    timeline.switchToReducedMotion(/* nowMs= */ 30);

    const afterSwitch = timeline.sample(/* nowMs= */ 40);
    expect(afterSwitch?.headMotion).toBeNull();
    expect(afterSwitch?.blockerHighlight?.kind).toBe(BlockerHighlightKind.TAIL);
    expect(afterSwitch?.blockerHighlight?.reducedMotion).toBe(true);
  });

  it('ignores IGNORED outcomes and clears tracks on non-finite timestamps', () => {
    const timeline = new BoardAnimationTimeline();

    timeline.applyOutcome(
      { status: MoveOutcomeStatus.IGNORED, nextState: makeState() },
      { nowMs: 100, reducedMotion: false },
    );
    expect(timeline.sample(/* nowMs= */ 100)).toBeNull();

    timeline.applyOutcome(
      makeStepOutcome({
        from: { row: 2, col: 2 },
        to: { row: 2, col: 3 },
        direction: Direction.RIGHT,
      }),
      { nowMs: 100, reducedMotion: false },
    );

    expect(timeline.sample(Number.NaN)).toBeNull();
  });

  it('supports null-next-target capture and zero-step reset outcomes and clears stale spawns', () => {
    const timeline = new BoardAnimationTimeline();
    const addedWall: WallEdge = { row: 2, col: 1, side: WallSide.RIGHT };

    // Start a live spawn track first to ensure null-target transitions clear it.
    timeline.applyOutcome(
      makeCaptureOutcome({
        spawnedCell: { row: 5, col: 5 },
        spawnedType: TargetType.REMOVE_WALL,
      }),
      { nowMs: 0, reducedMotion: false },
    );
    expect(
      requireFrame(timeline, ANIMATION_TIMING.targetSpawnDelayMs + 10)
        .targetSpawn,
    ).not.toBeNull();

    const tutorialCapture: CaptureMoveOutcome<null> = {
      status: MoveOutcomeStatus.MOVED,
      kind: MoveTransitionKind.CAPTURE,
      nextState: {
        ...makeState({
          score: 10,
          captures: 1,
          captureStreak: 1,
          bestStreak: 1,
          round: 2,
          activeWalls: [addedWall],
          steps: [{ cell: { row: 2, col: 0 }, number: 3 }],
        }),
        target: null,
      },
      fromCell: { row: 1, col: 0 },
      toCell: { row: 2, col: 0 },
      direction: Direction.DOWN,
      wrapped: false,
      addedWalls: [addedWall],
      removedWalls: [],
      clearedTail: [
        { cell: { row: 2, col: 5 }, number: 3 },
        { cell: { row: 1, col: 5 }, number: 2 },
        { cell: { row: 1, col: 0 }, number: 1 },
      ],
      capturedTarget: { cell: { row: 2, col: 0 }, type: TargetType.ADD_WALL },
      spawnedTarget: null,
      scoreBreakdown: {
        total: 10,
        base: 10,
        streakBonus: 0,
        timeBonus: 0,
        nextStreak: 1,
      },
      becameGameOver: false,
    };

    timeline.applyOutcome(tutorialCapture, {
      nowMs: 100,
      reducedMotion: false,
    });
    const midCapture = requireFrame(timeline, /* nowMs= */ 160);
    expect(midCapture.headMotion?.kind).toBe(HeadMotionKind.GLIDE);
    expect(midCapture.targetSpawn).toBeNull();
    expect(midCapture.capturedTargets).toHaveLength(1);
    expect(midCapture.clearedTails.length).toBeGreaterThanOrEqual(1);
    expect(requireFirst(midCapture.wallDrawIns).key).toBe(wallKey(addedWall));

    // Re-seed a spawn track and confirm ZERO_STEP_RESET with spawnedTarget: null clears it.
    const seededSpawn = makeCaptureOutcome({ spawnedCell: { row: 4, col: 4 } });
    timeline.applyOutcome(seededSpawn, { nowMs: 500, reducedMotion: false });
    const tutorialReset: ZeroStepResetMoveOutcome<null> = {
      status: MoveOutcomeStatus.MOVED,
      kind: MoveTransitionKind.ZERO_STEP_RESET,
      nextState: {
        ...makeState({
          round: 2,
          startSteps: 4,
          steps: [{ cell: { row: 3, col: 3 }, number: 4 }],
        }),
        target: null,
      },
      fromCell: { row: 3, col: 2 },
      toCell: { row: 3, col: 3 },
      direction: Direction.RIGHT,
      wrapped: false,
      addedWalls: [],
      removedWalls: [],
      clearedTail: [{ cell: { row: 3, col: 2 }, number: 0 }],
      capturedTarget: null,
      spawnedTarget: null,
      streakBroken: false,
      becameGameOver: false,
    };
    timeline.applyOutcome(tutorialReset, { nowMs: 540, reducedMotion: false });
    const midReset = requireFrame(timeline, /* nowMs= */ 580);
    expect(midReset.headMotion?.kind).toBe(HeadMotionKind.GLIDE);
    expect(midReset.targetSpawn).toBeNull();
    expect(midReset.clearedTails.map((ghost) => ghost.steps)).toContainEqual(
      tutorialReset.clearedTail,
    );
  });

  it('evaluates easing and envelope boundaries deterministically', () => {
    expect(clamp01(Number.NaN)).toBe(1);
    expect(
      computeTrackProgress({ nowMs: 100, startMs: 100, durationMs: 0 }),
    ).toBe(1);
    expect(
      computeTrackProgress({ nowMs: 50, startMs: 100, durationMs: 0 }),
    ).toBe(1);
    expect(recoilEnvelope(0)).toBe(0);
    expect(recoilEnvelope(1)).toBe(0);
    expect(highlightEnvelope(0, { reducedMotion: true })).toBe(0);
    expect(highlightEnvelope(1, { reducedMotion: false })).toBe(0);
    expect(glideNumeralAlpha(0)).toBe(0);
    expect(glideNumeralAlpha(0.4)).toBeCloseTo(0.5, /* numDigits= */ 5);
    expect(glideNumeralAlpha(1)).toBe(1);
  });
});
