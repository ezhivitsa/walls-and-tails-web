import { describe, expect, it } from 'bun:test';
import {
  CARDINAL_SWIPE_CASES,
  EXACT_DIAGONAL_DELTAS,
  SAFE_SWIPE_ORIGIN,
  TEST_VIEWPORT_HEIGHT,
} from '../testing/testData';
import { createPointerEvent } from '../testing/testUtils';
import {
  classifySwipe,
  DEFAULT_SWIPE_CONFIG,
  isInEdgeGuardBand,
  SwipeGestureTracker,
} from './swipeRecognizer';

describe('classifySwipe', () => {
  for (const { end, expected } of CARDINAL_SWIPE_CASES) {
    it(`classifies a ${expected} swipe from CSS pointer coordinates`, () => {
      expect(classifySwipe(SAFE_SWIPE_ORIGIN, end)).toBe(expected);
    });
  }

  it('rejects taps and travel within or equal to deadzonePx', () => {
    const deadzone = DEFAULT_SWIPE_CONFIG.deadzonePx;

    expect(classifySwipe(SAFE_SWIPE_ORIGIN, SAFE_SWIPE_ORIGIN, deadzone)).toBe(
      null,
    );
    expect(
      classifySwipe(
        SAFE_SWIPE_ORIGIN,
        { x: SAFE_SWIPE_ORIGIN.x + deadzone - 1, y: SAFE_SWIPE_ORIGIN.y },
        deadzone,
      ),
    ).toBe(null);
    expect(
      classifySwipe(
        SAFE_SWIPE_ORIGIN,
        { x: SAFE_SWIPE_ORIGIN.x + deadzone, y: SAFE_SWIPE_ORIGIN.y },
        deadzone,
      ),
    ).toBe(null);
    expect(
      classifySwipe(
        SAFE_SWIPE_ORIGIN,
        { x: SAFE_SWIPE_ORIGIN.x, y: SAFE_SWIPE_ORIGIN.y - deadzone },
        deadzone,
      ),
    ).toBe(null);
    expect(
      classifySwipe(
        SAFE_SWIPE_ORIGIN,
        { x: SAFE_SWIPE_ORIGIN.x + deadzone + 1, y: SAFE_SWIPE_ORIGIN.y },
        deadzone,
      ),
    ).toBe('RIGHT');
    expect(
      classifySwipe(
        SAFE_SWIPE_ORIGIN,
        { x: SAFE_SWIPE_ORIGIN.x, y: SAFE_SWIPE_ORIGIN.y - deadzone - 1 },
        deadzone,
      ),
    ).toBe('UP');
  });

  for (const { dx, dy } of EXACT_DIAGONAL_DELTAS) {
    it(`rejects exact 45-degree diagonal (${dx}, ${dy})`, () => {
      const end = {
        x: SAFE_SWIPE_ORIGIN.x + dx,
        y: SAFE_SWIPE_ORIGIN.y + dy,
      };
      expect(classifySwipe(SAFE_SWIPE_ORIGIN, end)).toBe(null);
    });
  }

  it('classifies oblique swipes by the strictly dominant axis', () => {
    expect(
      classifySwipe(SAFE_SWIPE_ORIGIN, {
        x: SAFE_SWIPE_ORIGIN.x + 51,
        y: SAFE_SWIPE_ORIGIN.y + 50,
      }),
    ).toBe('RIGHT');
    expect(
      classifySwipe(SAFE_SWIPE_ORIGIN, {
        x: SAFE_SWIPE_ORIGIN.x + 50,
        y: SAFE_SWIPE_ORIGIN.y + 51,
      }),
    ).toBe('DOWN');
    expect(
      classifySwipe(SAFE_SWIPE_ORIGIN, {
        x: SAFE_SWIPE_ORIGIN.x - 51,
        y: SAFE_SWIPE_ORIGIN.y - 50,
      }),
    ).toBe('LEFT');
    expect(
      classifySwipe(SAFE_SWIPE_ORIGIN, {
        x: SAFE_SWIPE_ORIGIN.x - 50,
        y: SAFE_SWIPE_ORIGIN.y - 51,
      }),
    ).toBe('UP');
  });

  it('returns null for non-finite coordinates', () => {
    expect(
      classifySwipe(SAFE_SWIPE_ORIGIN, { x: Number.NaN, y: 200 }),
    ).toBeNull();
    expect(
      classifySwipe(SAFE_SWIPE_ORIGIN, { x: 200, y: Number.POSITIVE_INFINITY }),
    ).toBeNull();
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

  it('disables guarding for non-positive edgeGuardPx or viewportHeight', () => {
    expect(
      isInEdgeGuardBand(/* clientY= */ 5, TEST_VIEWPORT_HEIGHT, /* guard= */ 0),
    ).toBe(false);
    expect(
      isInEdgeGuardBand(
        /* clientY= */ 5,
        /* viewportHeight= */ 0,
        /* guard= */ 28,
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
    expect(tracker.handlePointerUp(end)).toBe('UP');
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
    expect(tracker.handlePointerUp(primaryUp)).toBe('RIGHT');
  });

  it('rejects non-primary fingers and secondary mouse buttons', () => {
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
    expect(tracker.handlePointerUp(nextUp)).toBe('DOWN');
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
    ).toBe('DOWN');
  });
});
