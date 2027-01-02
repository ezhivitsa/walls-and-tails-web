/**
 * Unit tests for swipe classification, OS edge-guard bands, and single-pointer
 * gesture tracking (`src/input/swipe/swipeRecognizer.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { Direction } from '@walls-and-tails/shared/game';

import {
  CARDINAL_SWIPE_CASES,
  EXACT_DIAGONAL_DELTAS,
  SAFE_SWIPE_ORIGIN,
  TEST_VIEWPORT_HEIGHT,
} from '../testing/testData';
import { createPointerEvent } from '../testing/testUtils';
import { MoveInputSource } from '../types';
import {
  classifySwipe,
  DEFAULT_SWIPE_CONFIG,
  isInEdgeGuardBand,
  PointerGestureKind,
  SwipeGestureTracker,
  TEST_ONLY,
} from './swipeRecognizer';

const { isTapWithinDeadzone } = TEST_ONLY;

describe('classifySwipe', () => {
  for (const { end, expected } of CARDINAL_SWIPE_CASES) {
    it(`classifies a ${expected} swipe from CSS pointer coordinates`, () => {
      expect(classifySwipe(SAFE_SWIPE_ORIGIN, end)).toBe(expected);
    });
  }

  it('rejects taps and travel within or equal to deadzonePx', () => {
    const deadzone = DEFAULT_SWIPE_CONFIG.deadzonePx;

    expect(
      classifySwipe(SAFE_SWIPE_ORIGIN, SAFE_SWIPE_ORIGIN, deadzone),
    ).toBeNull();
    expect(
      classifySwipe(
        SAFE_SWIPE_ORIGIN,
        { x: SAFE_SWIPE_ORIGIN.x + deadzone - 1, y: SAFE_SWIPE_ORIGIN.y },
        deadzone,
      ),
    ).toBeNull();
    expect(
      classifySwipe(
        SAFE_SWIPE_ORIGIN,
        { x: SAFE_SWIPE_ORIGIN.x + deadzone, y: SAFE_SWIPE_ORIGIN.y },
        deadzone,
      ),
    ).toBeNull();
    expect(
      classifySwipe(
        SAFE_SWIPE_ORIGIN,
        { x: SAFE_SWIPE_ORIGIN.x, y: SAFE_SWIPE_ORIGIN.y - deadzone },
        deadzone,
      ),
    ).toBeNull();
    expect(
      classifySwipe(
        SAFE_SWIPE_ORIGIN,
        { x: SAFE_SWIPE_ORIGIN.x + deadzone + 1, y: SAFE_SWIPE_ORIGIN.y },
        deadzone,
      ),
    ).toBe(Direction.RIGHT);
    expect(
      classifySwipe(
        SAFE_SWIPE_ORIGIN,
        { x: SAFE_SWIPE_ORIGIN.x, y: SAFE_SWIPE_ORIGIN.y - deadzone - 1 },
        deadzone,
      ),
    ).toBe(Direction.UP);
  });

  for (const { dx, dy } of EXACT_DIAGONAL_DELTAS) {
    it(`rejects exact 45-degree diagonal (${dx}, ${dy})`, () => {
      const end = {
        x: SAFE_SWIPE_ORIGIN.x + dx,
        y: SAFE_SWIPE_ORIGIN.y + dy,
      };
      expect(classifySwipe(SAFE_SWIPE_ORIGIN, end)).toBeNull();
    });
  }

  it('classifies oblique swipes by the strictly dominant axis', () => {
    expect(
      classifySwipe(SAFE_SWIPE_ORIGIN, {
        x: SAFE_SWIPE_ORIGIN.x + 51,
        y: SAFE_SWIPE_ORIGIN.y + 50,
      }),
    ).toBe(Direction.RIGHT);
    expect(
      classifySwipe(SAFE_SWIPE_ORIGIN, {
        x: SAFE_SWIPE_ORIGIN.x + 50,
        y: SAFE_SWIPE_ORIGIN.y + 51,
      }),
    ).toBe(Direction.DOWN);
    expect(
      classifySwipe(SAFE_SWIPE_ORIGIN, {
        x: SAFE_SWIPE_ORIGIN.x - 51,
        y: SAFE_SWIPE_ORIGIN.y - 50,
      }),
    ).toBe(Direction.LEFT);
    expect(
      classifySwipe(SAFE_SWIPE_ORIGIN, {
        x: SAFE_SWIPE_ORIGIN.x - 50,
        y: SAFE_SWIPE_ORIGIN.y - 51,
      }),
    ).toBe(Direction.UP);
  });

  it('returns null for non-finite coordinates', () => {
    expect(
      classifySwipe(SAFE_SWIPE_ORIGIN, { x: Number.NaN, y: 200 }),
    ).toBeNull();
    expect(
      classifySwipe(SAFE_SWIPE_ORIGIN, { x: 200, y: Number.POSITIVE_INFINITY }),
    ).toBeNull();
  });

  it('sanitizes negative and NaN deadzonePx to the default threshold', () => {
    const atDefault = {
      x: SAFE_SWIPE_ORIGIN.x + DEFAULT_SWIPE_CONFIG.deadzonePx,
      y: SAFE_SWIPE_ORIGIN.y,
    };
    const pastDefault = {
      x: SAFE_SWIPE_ORIGIN.x + DEFAULT_SWIPE_CONFIG.deadzonePx + 1,
      y: SAFE_SWIPE_ORIGIN.y,
    };

    expect(classifySwipe(SAFE_SWIPE_ORIGIN, atDefault, Number.NaN)).toBeNull();
    expect(
      classifySwipe(SAFE_SWIPE_ORIGIN, atDefault, /* deadzonePx= */ -5),
    ).toBeNull();
    expect(classifySwipe(SAFE_SWIPE_ORIGIN, pastDefault, Number.NaN)).toBe(
      Direction.RIGHT,
    );
  });
});

describe('isInEdgeGuardBand', () => {
  it('flags coordinates strictly inside top and bottom margin bands', () => {
    const guard = DEFAULT_SWIPE_CONFIG.edgeGuardPx;

    expect(isInEdgeGuardBand(guard - 1, TEST_VIEWPORT_HEIGHT, guard)).toBe(
      true,
    );
    expect(isInEdgeGuardBand(guard, TEST_VIEWPORT_HEIGHT, guard)).toBe(false);
    expect(
      isInEdgeGuardBand(
        TEST_VIEWPORT_HEIGHT - guard,
        TEST_VIEWPORT_HEIGHT,
        guard,
      ),
    ).toBe(false);
    expect(
      isInEdgeGuardBand(
        TEST_VIEWPORT_HEIGHT - guard + 1,
        TEST_VIEWPORT_HEIGHT,
        guard,
      ),
    ).toBe(true);
  });

  it('disables guarding for zero, non-finite, or overlapping bands', () => {
    expect(
      isInEdgeGuardBand(
        /* clientY= */ 5,
        TEST_VIEWPORT_HEIGHT,
        /* edgeGuardPx= */ 0,
      ),
    ).toBe(false);
    expect(
      isInEdgeGuardBand(
        /* clientY= */ 5,
        /* viewportHeight= */ 0,
        /* edgeGuardPx= */ 28,
      ),
    ).toBe(false);
    expect(
      isInEdgeGuardBand(
        /* clientY= */ 20,
        /* viewportHeight= */ 40,
        /* edgeGuardPx= */ 28,
      ),
    ).toBe(false);
    expect(
      isInEdgeGuardBand(
        /* clientY= */ 200,
        TEST_VIEWPORT_HEIGHT,
        Number.POSITIVE_INFINITY,
      ),
    ).toBe(false);
  });
});

describe('SwipeGestureTracker', () => {
  it('ignores swipes initiated inside the top or bottom OS edge band', () => {
    const tracker = new SwipeGestureTracker();
    const topEdgeDown = createPointerEvent({ pointerId: 1, clientY: 10 });
    const topEdgeUp = createPointerEvent({ pointerId: 1, clientY: 180 });

    expect(tracker.handlePointerDown(topEdgeDown, TEST_VIEWPORT_HEIGHT)).toBe(
      false,
    );
    expect(tracker.handlePointerUp(topEdgeUp)).toBeNull();

    const bottomEdgeDown = createPointerEvent({
      pointerId: 2,
      clientY: TEST_VIEWPORT_HEIGHT - 10,
    });
    const bottomEdgeUp = createPointerEvent({
      pointerId: 2,
      clientY: TEST_VIEWPORT_HEIGHT - 180,
    });

    expect(
      tracker.handlePointerDown(bottomEdgeDown, TEST_VIEWPORT_HEIGHT),
    ).toBe(false);
    expect(tracker.handlePointerUp(bottomEdgeUp)).toBeNull();
  });

  it('allows swipes started safely that end inside the outer edge band', () => {
    const tracker = new SwipeGestureTracker();
    const start = createPointerEvent({
      pointerId: 1,
      clientX: 200,
      clientY: 80,
    });
    const end = createPointerEvent({ pointerId: 1, clientX: 200, clientY: 5 });

    expect(tracker.handlePointerDown(start, TEST_VIEWPORT_HEIGHT)).toBe(true);
    expect(tracker.handlePointerUp(end)).toEqual({
      kind: PointerGestureKind.SWIPE,
      direction: Direction.UP,
      source: MoveInputSource.KEYBOARD_OR_MOUSE,
    });
  });

  it('isolates a single primary pointerId across multi-touch events', () => {
    const tracker = new SwipeGestureTracker();
    const primaryDown = createPointerEvent({
      pointerId: 10,
      clientX: 200,
      clientY: 400,
      isPrimary: true,
    });
    const secondaryDown = createPointerEvent({
      pointerId: 11,
      clientX: 100,
      clientY: 300,
      isPrimary: false,
    });
    const secondaryUp = createPointerEvent({
      pointerId: 11,
      clientX: 100,
      clientY: 100,
      isPrimary: false,
    });
    const secondaryCancel = createPointerEvent({
      pointerId: 11,
      isPrimary: false,
    });
    const primaryUp = createPointerEvent({
      pointerId: 10,
      clientX: 300,
      clientY: 400,
      isPrimary: true,
    });

    expect(tracker.handlePointerDown(primaryDown, TEST_VIEWPORT_HEIGHT)).toBe(
      true,
    );
    expect(tracker.handlePointerDown(secondaryDown, TEST_VIEWPORT_HEIGHT)).toBe(
      false,
    );
    expect(tracker.handlePointerUp(secondaryUp)).toBeNull();
    tracker.handlePointerCancel(secondaryCancel);
    expect(tracker.handlePointerUp(primaryUp)).toEqual({
      kind: PointerGestureKind.SWIPE,
      direction: Direction.RIGHT,
      source: MoveInputSource.KEYBOARD_OR_MOUSE,
    });
  });

  it('ignores a competing eligible primary pointer with a different ID', () => {
    const tracker = new SwipeGestureTracker();
    const firstDown = createPointerEvent({
      pointerId: 10,
      clientX: 200,
      clientY: 400,
      isPrimary: true,
    });
    const competingPrimaryDown = createPointerEvent({
      pointerId: 20,
      clientX: 300,
      clientY: 400,
      isPrimary: true,
    });
    const competingPrimaryUp = createPointerEvent({
      pointerId: 20,
      clientX: 300,
      clientY: 200,
      isPrimary: true,
    });
    const firstUp = createPointerEvent({
      pointerId: 10,
      clientX: 100,
      clientY: 400,
      isPrimary: true,
    });

    expect(tracker.handlePointerDown(firstDown, TEST_VIEWPORT_HEIGHT)).toBe(
      true,
    );
    expect(
      tracker.handlePointerDown(competingPrimaryDown, TEST_VIEWPORT_HEIGHT),
    ).toBe(false);
    expect(tracker.handlePointerUp(competingPrimaryUp)).toBeNull();
    expect(tracker.handlePointerUp(firstUp)).toEqual({
      kind: PointerGestureKind.SWIPE,
      direction: Direction.LEFT,
      source: MoveInputSource.KEYBOARD_OR_MOUSE,
    });
  });

  it('replaces a stale origin on reused pointerId without phantom move', () => {
    const tracker = new SwipeGestureTracker();

    expect(
      tracker.handlePointerDown(
        createPointerEvent({ pointerId: 1, clientX: 100, clientY: 400 }),
        TEST_VIEWPORT_HEIGHT,
      ),
    ).toBe(true);
    // Same pointerId arrives again after a dropped pointerup -> fresh start.
    expect(
      tracker.handlePointerDown(
        createPointerEvent({ pointerId: 1, clientX: 300, clientY: 400 }),
        TEST_VIEWPORT_HEIGHT,
      ),
    ).toBe(true);
    expect(
      tracker.handlePointerUp(
        createPointerEvent({ pointerId: 1, clientX: 305, clientY: 400 }),
      ),
    ).toEqual({
      kind: PointerGestureKind.TAP,
      start: { x: 300, y: 400 },
      end: { x: 305, y: 400 },
      source: MoveInputSource.KEYBOARD_OR_MOUSE,
    });

    // An ineligible same-ID re-press also discards the prior stale swipe.
    expect(
      tracker.handlePointerDown(
        createPointerEvent({ pointerId: 1, clientX: 100, clientY: 400 }),
        TEST_VIEWPORT_HEIGHT,
      ),
    ).toBe(true);
    expect(
      tracker.handlePointerDown(
        createPointerEvent({ pointerId: 1, clientX: 300, clientY: 5 }),
        TEST_VIEWPORT_HEIGHT,
      ),
    ).toBe(false);
    expect(
      tracker.handlePointerUp(
        createPointerEvent({ pointerId: 1, clientX: 300, clientY: 400 }),
      ),
    ).toBeNull();
  });

  it('rejects non-primary fingers, secondary buttons, and NaN IDs', () => {
    const tracker = new SwipeGestureTracker();

    expect(
      tracker.handlePointerDown(
        createPointerEvent({ pointerId: 2, isPrimary: false }),
        TEST_VIEWPORT_HEIGHT,
      ),
    ).toBe(false);
    expect(
      tracker.handlePointerDown(
        createPointerEvent({ pointerId: 3, button: 2 }),
        TEST_VIEWPORT_HEIGHT,
      ),
    ).toBe(false);
    expect(
      tracker.handlePointerDown(
        createPointerEvent({ pointerId: Number.NaN }),
        TEST_VIEWPORT_HEIGHT,
      ),
    ).toBe(false);
    expect(
      tracker.handlePointerDown(
        createPointerEvent({ pointerId: 4, clientX: 200, clientY: 400 }),
        TEST_VIEWPORT_HEIGHT,
      ),
    ).toBe(true);
  });

  it('resets state on pointercancel and accepts subsequent swipes', () => {
    const tracker = new SwipeGestureTracker();
    const firstDown = createPointerEvent({
      pointerId: 1,
      clientX: 200,
      clientY: 400,
    });
    const firstCancel = createPointerEvent({ pointerId: 1 });
    const strayFirstUp = createPointerEvent({
      pointerId: 1,
      clientX: 320,
      clientY: 400,
    });

    expect(tracker.handlePointerDown(firstDown, TEST_VIEWPORT_HEIGHT)).toBe(
      true,
    );
    tracker.handlePointerCancel(firstCancel);
    expect(tracker.handlePointerUp(strayFirstUp)).toBeNull();

    const nextDown = createPointerEvent({
      pointerId: 2,
      clientX: 200,
      clientY: 400,
    });
    const nextUp = createPointerEvent({
      pointerId: 2,
      clientX: 200,
      clientY: 500,
    });
    expect(tracker.handlePointerDown(nextDown, TEST_VIEWPORT_HEIGHT)).toBe(
      true,
    );
    expect(tracker.handlePointerUp(nextUp)).toEqual({
      kind: PointerGestureKind.SWIPE,
      direction: Direction.DOWN,
      source: MoveInputSource.KEYBOARD_OR_MOUSE,
    });
  });

  it('falls back on invalid config and honors zero edgeGuardPx', () => {
    const invalidConfigTracker = new SwipeGestureTracker({
      deadzonePx: -10,
      edgeGuardPx: Number.NaN,
    });
    expect(
      invalidConfigTracker.handlePointerDown(
        createPointerEvent({ pointerId: 1, clientY: 10 }),
        TEST_VIEWPORT_HEIGHT,
      ),
    ).toBe(false);
    expect(
      invalidConfigTracker.handlePointerDown(
        createPointerEvent({ pointerId: 2, clientX: 200, clientY: 400 }),
        TEST_VIEWPORT_HEIGHT,
      ),
    ).toBe(true);
    expect(
      invalidConfigTracker.handlePointerUp(
        createPointerEvent({
          pointerId: 2,
          clientX: 200 + DEFAULT_SWIPE_CONFIG.deadzonePx,
          clientY: 400,
        }),
      ),
    ).toEqual({
      kind: PointerGestureKind.TAP,
      start: { x: 200, y: 400 },
      end: { x: 200 + DEFAULT_SWIPE_CONFIG.deadzonePx, y: 400 },
      source: MoveInputSource.KEYBOARD_OR_MOUSE,
    });
    expect(
      invalidConfigTracker.handlePointerDown(
        createPointerEvent({ pointerId: 3, clientX: 200, clientY: 400 }),
        TEST_VIEWPORT_HEIGHT,
      ),
    ).toBe(true);
    expect(
      invalidConfigTracker.handlePointerUp(
        createPointerEvent({
          pointerId: 3,
          clientX: 200 + DEFAULT_SWIPE_CONFIG.deadzonePx + 1,
          clientY: 400,
        }),
      ),
    ).toEqual({
      kind: PointerGestureKind.SWIPE,
      direction: Direction.RIGHT,
      source: MoveInputSource.KEYBOARD_OR_MOUSE,
    });

    const noGuardTracker = new SwipeGestureTracker({
      deadzonePx: 24,
      edgeGuardPx: 0,
    });
    expect(
      noGuardTracker.handlePointerDown(
        createPointerEvent({ pointerId: 1, clientX: 200, clientY: 4 }),
        TEST_VIEWPORT_HEIGHT,
      ),
    ).toBe(true);
    expect(
      noGuardTracker.handlePointerUp(
        createPointerEvent({ pointerId: 1, clientX: 200, clientY: 30 }),
      ),
    ).toEqual({
      kind: PointerGestureKind.SWIPE,
      direction: Direction.DOWN,
      source: MoveInputSource.KEYBOARD_OR_MOUSE,
    });
  });

  for (const pointerType of ['touch', 'pen'] as const) {
    it(`tags ${pointerType} pointer swipes as MoveInputSource.TOUCH using pointerdown modality`, () => {
      const tracker = new SwipeGestureTracker();
      const down = createPointerEvent({
        pointerId: 1,
        clientX: 200,
        clientY: 400,
        pointerType,
      });
      // Deliberately provide a different pointerType on pointerup to prove
      // the primary pointerdown classification is authoritative.
      const up = createPointerEvent({
        pointerId: 1,
        clientX: 300,
        clientY: 400,
        pointerType: 'mouse',
      });

      expect(tracker.handlePointerDown(down, TEST_VIEWPORT_HEIGHT)).toBe(true);
      expect(tracker.handlePointerUp(up)).toEqual({
        kind: PointerGestureKind.SWIPE,
        direction: Direction.RIGHT,
        source: MoveInputSource.TOUCH,
      });
    });
  }

  it('tags mouse pointer drags and omitted pointerType as MoveInputSource.KEYBOARD_OR_MOUSE', () => {
    const tracker = new SwipeGestureTracker();

    expect(
      tracker.handlePointerDown(
        createPointerEvent({
          pointerId: 1,
          clientX: 200,
          clientY: 400,
          pointerType: 'mouse',
        }),
        TEST_VIEWPORT_HEIGHT,
      ),
    ).toBe(true);
    expect(
      tracker.handlePointerUp(
        createPointerEvent({
          pointerId: 1,
          clientX: 100,
          clientY: 400,
          pointerType: 'touch',
        }),
      ),
    ).toEqual({
      kind: PointerGestureKind.SWIPE,
      direction: Direction.LEFT,
      source: MoveInputSource.KEYBOARD_OR_MOUSE,
    });

    expect(
      tracker.handlePointerDown(
        createPointerEvent({ pointerId: 2, clientX: 200, clientY: 400 }),
        TEST_VIEWPORT_HEIGHT,
      ),
    ).toBe(true);
    expect(
      tracker.handlePointerUp(
        createPointerEvent({ pointerId: 2, clientX: 200, clientY: 300 }),
      ),
    ).toEqual({
      kind: PointerGestureKind.SWIPE,
      direction: Direction.UP,
      source: MoveInputSource.KEYBOARD_OR_MOUSE,
    });
  });

  for (const pointerType of ['', 'TOUCH', 'eraser'] as const) {
    it(`falls back to MoveInputSource.KEYBOARD_OR_MOUSE for non-touch pointerType ${JSON.stringify(pointerType)}`, () => {
      const tracker = new SwipeGestureTracker();

      expect(
        tracker.handlePointerDown(
          createPointerEvent({
            pointerId: 1,
            clientX: 200,
            clientY: 400,
            pointerType,
          }),
          TEST_VIEWPORT_HEIGHT,
        ),
      ).toBe(true);
      expect(
        tracker.handlePointerUp(
          createPointerEvent({
            pointerId: 1,
            clientX: 300,
            clientY: 400,
            pointerType: 'touch',
          }),
        ),
      ).toEqual({
        kind: PointerGestureKind.SWIPE,
        direction: Direction.RIGHT,
        source: MoveInputSource.KEYBOARD_OR_MOUSE,
      });
    });
  }

  it('preserves primary pointerType across multi-touch secondary and competing pointers', () => {
    const tracker = new SwipeGestureTracker();

    expect(
      tracker.handlePointerDown(
        createPointerEvent({
          pointerId: 10,
          clientX: 200,
          clientY: 400,
          isPrimary: true,
          pointerType: 'touch',
        }),
        TEST_VIEWPORT_HEIGHT,
      ),
    ).toBe(true);
    expect(
      tracker.handlePointerDown(
        createPointerEvent({
          pointerId: 11,
          clientX: 100,
          clientY: 300,
          isPrimary: false,
          pointerType: 'mouse',
        }),
        TEST_VIEWPORT_HEIGHT,
      ),
    ).toBe(false);
    expect(
      tracker.handlePointerDown(
        createPointerEvent({
          pointerId: 12,
          clientX: 120,
          clientY: 320,
          isPrimary: true,
          pointerType: 'mouse',
        }),
        TEST_VIEWPORT_HEIGHT,
      ),
    ).toBe(false);
    tracker.handlePointerCancel(
      createPointerEvent({
        pointerId: 11,
        isPrimary: false,
        pointerType: 'mouse',
      }),
    );

    expect(
      tracker.handlePointerUp(
        createPointerEvent({
          pointerId: 10,
          clientX: 300,
          clientY: 400,
          isPrimary: true,
          pointerType: 'touch',
        }),
      ),
    ).toEqual({
      kind: PointerGestureKind.SWIPE,
      direction: Direction.RIGHT,
      source: MoveInputSource.TOUCH,
    });
  });

  it('preserves primary mouse modality across secondary and competing touch contacts', () => {
    const tracker = new SwipeGestureTracker();

    expect(
      tracker.handlePointerDown(
        createPointerEvent({
          pointerId: 10,
          clientX: 200,
          clientY: 400,
          isPrimary: true,
          pointerType: 'mouse',
        }),
        TEST_VIEWPORT_HEIGHT,
      ),
    ).toBe(true);
    expect(
      tracker.handlePointerDown(
        createPointerEvent({
          pointerId: 11,
          clientX: 100,
          clientY: 300,
          isPrimary: false,
          pointerType: 'touch',
        }),
        TEST_VIEWPORT_HEIGHT,
      ),
    ).toBe(false);
    expect(
      tracker.handlePointerDown(
        createPointerEvent({
          pointerId: 12,
          clientX: 120,
          clientY: 320,
          isPrimary: true,
          pointerType: 'touch',
        }),
        TEST_VIEWPORT_HEIGHT,
      ),
    ).toBe(false);

    expect(
      tracker.handlePointerUp(
        createPointerEvent({
          pointerId: 10,
          clientX: 300,
          clientY: 400,
          isPrimary: true,
          pointerType: 'mouse',
        }),
      ),
    ).toEqual({
      kind: PointerGestureKind.SWIPE,
      direction: Direction.RIGHT,
      source: MoveInputSource.KEYBOARD_OR_MOUSE,
    });
  });

  it('clears touch pointerType on pointercancel before a same-ID mouse swipe', () => {
    const tracker = new SwipeGestureTracker();

    expect(
      tracker.handlePointerDown(
        createPointerEvent({
          pointerId: 1,
          clientX: 200,
          clientY: 400,
          pointerType: 'touch',
        }),
        TEST_VIEWPORT_HEIGHT,
      ),
    ).toBe(true);
    tracker.handlePointerCancel(
      createPointerEvent({ pointerId: 1, pointerType: 'touch' }),
    );
    expect(
      tracker.handlePointerUp(
        createPointerEvent({ pointerId: 1, clientX: 300, clientY: 400 }),
      ),
    ).toBeNull();
    expect(
      tracker.handlePointerDown(
        createPointerEvent({
          pointerId: 1,
          clientX: 200,
          clientY: 400,
          pointerType: 'mouse',
        }),
        TEST_VIEWPORT_HEIGHT,
      ),
    ).toBe(true);

    expect(
      tracker.handlePointerUp(
        createPointerEvent({
          pointerId: 1,
          clientX: 300,
          clientY: 400,
          pointerType: 'mouse',
        }),
      ),
    ).toEqual({
      kind: PointerGestureKind.SWIPE,
      direction: Direction.RIGHT,
      source: MoveInputSource.KEYBOARD_OR_MOUSE,
    });
  });

  it('clears pen pointerType on reset() before a same-ID omitted-type swipe', () => {
    const tracker = new SwipeGestureTracker();

    expect(
      tracker.handlePointerDown(
        createPointerEvent({
          pointerId: 1,
          clientX: 200,
          clientY: 400,
          pointerType: 'pen',
        }),
        TEST_VIEWPORT_HEIGHT,
      ),
    ).toBe(true);
    tracker.reset();
    expect(
      tracker.handlePointerUp(
        createPointerEvent({ pointerId: 1, clientX: 300, clientY: 400 }),
      ),
    ).toBeNull();
    expect(
      tracker.handlePointerDown(
        createPointerEvent({ pointerId: 1, clientX: 200, clientY: 400 }),
        TEST_VIEWPORT_HEIGHT,
      ),
    ).toBe(true);

    expect(
      tracker.handlePointerUp(
        createPointerEvent({ pointerId: 1, clientX: 200, clientY: 500 }),
      ),
    ).toEqual({
      kind: PointerGestureKind.SWIPE,
      direction: Direction.DOWN,
      source: MoveInputSource.KEYBOARD_OR_MOUSE,
    });
  });

  it('clears touch pointerType after a below-deadzone tap before a mouse drag', () => {
    const tracker = new SwipeGestureTracker();

    expect(
      tracker.handlePointerDown(
        createPointerEvent({
          pointerId: 1,
          clientX: 200,
          clientY: 400,
          pointerType: 'touch',
        }),
        TEST_VIEWPORT_HEIGHT,
      ),
    ).toBe(true);
    expect(
      tracker.handlePointerUp(
        createPointerEvent({
          pointerId: 1,
          clientX: 205,
          clientY: 400,
          pointerType: 'touch',
        }),
      ),
    ).toEqual({
      kind: PointerGestureKind.TAP,
      start: { x: 200, y: 400 },
      end: { x: 205, y: 400 },
      source: MoveInputSource.TOUCH,
    });
    expect(
      tracker.handlePointerUp(
        createPointerEvent({ pointerId: 1, clientX: 300, clientY: 400 }),
      ),
    ).toBeNull();
    expect(
      tracker.handlePointerDown(
        createPointerEvent({
          pointerId: 1,
          clientX: 200,
          clientY: 400,
          pointerType: 'mouse',
        }),
        TEST_VIEWPORT_HEIGHT,
      ),
    ).toBe(true);

    expect(
      tracker.handlePointerUp(
        createPointerEvent({
          pointerId: 1,
          clientX: 100,
          clientY: 400,
          pointerType: 'mouse',
        }),
      ),
    ).toEqual({
      kind: PointerGestureKind.SWIPE,
      direction: Direction.LEFT,
      source: MoveInputSource.KEYBOARD_OR_MOUSE,
    });
  });

  it('replaces touch pointerType when a dropped gesture reuses the same pointerId', () => {
    const tracker = new SwipeGestureTracker();

    expect(
      tracker.handlePointerDown(
        createPointerEvent({
          pointerId: 1,
          clientX: 200,
          clientY: 400,
          pointerType: 'touch',
        }),
        TEST_VIEWPORT_HEIGHT,
      ),
    ).toBe(true);
    expect(
      tracker.handlePointerDown(
        createPointerEvent({
          pointerId: 1,
          clientX: 200,
          clientY: 400,
          pointerType: 'mouse',
        }),
        TEST_VIEWPORT_HEIGHT,
      ),
    ).toBe(true);

    expect(
      tracker.handlePointerUp(
        createPointerEvent({
          pointerId: 1,
          clientX: 200,
          clientY: 300,
          pointerType: 'mouse',
        }),
      ),
    ).toEqual({
      kind: PointerGestureKind.SWIPE,
      direction: Direction.UP,
      source: MoveInputSource.KEYBOARD_OR_MOUSE,
    });
  });

  it('returns TAP within Euclidean deadzone and null for > deadzonePx diagonals or non-finite ends', () => {
    const tracker = new SwipeGestureTracker();

    // Small diagonal jitter (19, 19) -> hypot 26.87 <= 28 -> TAP.
    expect(
      tracker.handlePointerDown(
        createPointerEvent({
          pointerId: 1,
          clientX: 200,
          clientY: 400,
          pointerType: 'pen',
        }),
        TEST_VIEWPORT_HEIGHT,
      ),
    ).toBe(true);
    expect(
      tracker.handlePointerUp(
        createPointerEvent({
          pointerId: 1,
          clientX: 219,
          clientY: 419,
          pointerType: 'mouse',
        }),
      ),
    ).toEqual({
      kind: PointerGestureKind.TAP,
      start: { x: 200, y: 400 },
      end: { x: 219, y: 419 },
      source: MoveInputSource.TOUCH,
    });

    // Diagonal (20, 20) -> hypot 28.28 > 28 -> null.
    expect(
      tracker.handlePointerDown(
        createPointerEvent({ pointerId: 2, clientX: 200, clientY: 400 }),
        TEST_VIEWPORT_HEIGHT,
      ),
    ).toBe(true);
    expect(
      tracker.handlePointerUp(
        createPointerEvent({ pointerId: 2, clientX: 220, clientY: 420 }),
      ),
    ).toBeNull();

    // Oblique non-swipe beyond Euclidean radius -> null.
    expect(
      tracker.handlePointerDown(
        createPointerEvent({ pointerId: 4, clientX: 200, clientY: 400 }),
        TEST_VIEWPORT_HEIGHT,
      ),
    ).toBe(true);
    expect(
      tracker.handlePointerUp(
        createPointerEvent({ pointerId: 4, clientX: 228, clientY: 410 }),
      ),
    ).toBeNull();

    // Non-finite pointerup clears active pointer and returns null.
    expect(
      tracker.handlePointerDown(
        createPointerEvent({ pointerId: 5, clientX: 200, clientY: 400 }),
        TEST_VIEWPORT_HEIGHT,
      ),
    ).toBe(true);
    expect(
      tracker.handlePointerUp(
        createPointerEvent({ pointerId: 5, clientX: Number.NaN, clientY: 400 }),
      ),
    ).toBeNull();
    expect(
      tracker.handlePointerUp(
        createPointerEvent({ pointerId: 5, clientX: 200, clientY: 400 }),
      ),
    ).toBeNull();
  });

  for (const { dx, dy } of EXACT_DIAGONAL_DELTAS) {
    it(`returns null for exact diagonal drag (${dx}, ${dy})`, () => {
      const tracker = new SwipeGestureTracker();

      expect(
        tracker.handlePointerDown(
          createPointerEvent({ pointerId: 3, clientX: 200, clientY: 400 }),
          TEST_VIEWPORT_HEIGHT,
        ),
      ).toBe(true);
      expect(
        tracker.handlePointerUp(
          createPointerEvent({
            pointerId: 3,
            clientX: 200 + dx,
            clientY: 400 + dy,
          }),
        ),
      ).toBeNull();
    });
  }
});

describe('isTapWithinDeadzone', () => {
  it('evaluates circular Euclidean deadzone boundaries and rejects non-finite points', () => {
    const deadzone = DEFAULT_SWIPE_CONFIG.deadzonePx;

    expect(
      isTapWithinDeadzone(SAFE_SWIPE_ORIGIN, SAFE_SWIPE_ORIGIN, deadzone),
    ).toBe(true);
    expect(
      isTapWithinDeadzone(
        SAFE_SWIPE_ORIGIN,
        { x: SAFE_SWIPE_ORIGIN.x + deadzone, y: SAFE_SWIPE_ORIGIN.y },
        deadzone,
      ),
    ).toBe(true);
    expect(
      isTapWithinDeadzone(
        SAFE_SWIPE_ORIGIN,
        { x: SAFE_SWIPE_ORIGIN.x + 19, y: SAFE_SWIPE_ORIGIN.y + 19 },
        deadzone,
      ),
    ).toBe(true);
    expect(
      isTapWithinDeadzone(
        SAFE_SWIPE_ORIGIN,
        { x: SAFE_SWIPE_ORIGIN.x + 20, y: SAFE_SWIPE_ORIGIN.y + 20 },
        deadzone,
      ),
    ).toBe(false);
    expect(
      isTapWithinDeadzone(
        SAFE_SWIPE_ORIGIN,
        { x: SAFE_SWIPE_ORIGIN.x + deadzone + 1, y: SAFE_SWIPE_ORIGIN.y },
        deadzone,
      ),
    ).toBe(false);
    expect(
      isTapWithinDeadzone(
        SAFE_SWIPE_ORIGIN,
        SAFE_SWIPE_ORIGIN,
        /* deadzonePx= */ 0,
      ),
    ).toBe(true);
    expect(
      isTapWithinDeadzone(
        SAFE_SWIPE_ORIGIN,
        { x: SAFE_SWIPE_ORIGIN.x + 1, y: SAFE_SWIPE_ORIGIN.y },
        /* deadzonePx= */ 0,
      ),
    ).toBe(false);
    expect(
      isTapWithinDeadzone(
        SAFE_SWIPE_ORIGIN,
        { x: SAFE_SWIPE_ORIGIN.x + deadzone, y: SAFE_SWIPE_ORIGIN.y },
        /* deadzonePx= */ -5,
      ),
    ).toBe(true);
    expect(
      isTapWithinDeadzone(SAFE_SWIPE_ORIGIN, { x: Number.NaN, y: 400 }),
    ).toBe(false);
    expect(
      isTapWithinDeadzone(
        { x: Number.NEGATIVE_INFINITY, y: 400 },
        SAFE_SWIPE_ORIGIN,
      ),
    ).toBe(false);
  });
});
