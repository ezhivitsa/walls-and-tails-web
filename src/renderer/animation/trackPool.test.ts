/**
 * Pure unit tests for generic timed-track primitives (`TrackSlot`,
 * `KeyedTrackMap`, `CappedTrackList`, `sampleTrackProgress`, and
 * `isTimedTrackAlive` in `src/renderer/animation/trackPool.ts`).
 */
import { describe, expect, it, mock } from 'bun:test';

import { easeOutCubic } from './easing';
import {
  CappedTrackList,
  KeyedTrackMap,
  sampleTrackProgress,
  TEST_ONLY,
  TrackSlot,
} from './trackPool';

const { isTimedTrackAlive } = TEST_ONLY;

enum TestWallKind {
  DRAW = 'draw',
  FADE = 'fade',
}

/** Collects live keyed entries visited by `KeyedTrackMap.forEachAlive`. */
function collectAliveEntries<T>(
  map: KeyedTrackMap<T>,
  nowMs: number,
): { readonly key: string; readonly payload: T; readonly progress: number }[] {
  const visited: {
    readonly key: string;
    readonly payload: T;
    readonly progress: number;
  }[] = [];
  map.forEachAlive(nowMs, (payload, progress, key) => {
    visited.push({ key, payload, progress });
  });
  return visited;
}

describe('isTimedTrackAlive and sampleTrackProgress', () => {
  it('evaluates liveness strictly on (-Infinity, start + duration) with valid positive spans', () => {
    const timing = { startMs: 100, durationMs: 200 };

    // Staggered tracks remain alive before startMs and settle exactly at startMs + durationMs.
    expect(isTimedTrackAlive(timing, /* nowMs= */ 50)).toBe(true);
    expect(isTimedTrackAlive(timing, /* nowMs= */ 100)).toBe(true);
    expect(isTimedTrackAlive(timing, /* nowMs= */ 299.9)).toBe(true);
    expect(isTimedTrackAlive(timing, /* nowMs= */ 300)).toBe(false);
    expect(isTimedTrackAlive(timing, Number.NaN)).toBe(false);
    expect(isTimedTrackAlive(timing, Number.NEGATIVE_INFINITY)).toBe(false);
    expect(isTimedTrackAlive(timing, Number.POSITIVE_INFINITY)).toBe(false);
  });

  it('treats zero, negative, non-finite, or overflowing timing bounds as dead', () => {
    expect(
      isTimedTrackAlive({ startMs: 100, durationMs: 0 }, /* nowMs= */ 50),
    ).toBe(false);
    expect(
      isTimedTrackAlive({ startMs: 100, durationMs: -10 }, /* nowMs= */ 50),
    ).toBe(false);
    expect(
      isTimedTrackAlive(
        { startMs: Number.NaN, durationMs: 100 },
        /* nowMs= */ 50,
      ),
    ).toBe(false);
    expect(
      isTimedTrackAlive(
        { startMs: 0, durationMs: Number.POSITIVE_INFINITY },
        /* nowMs= */ 0,
      ),
    ).toBe(false);
    expect(
      isTimedTrackAlive(
        { startMs: Number.MAX_VALUE, durationMs: Number.MAX_VALUE },
        /* nowMs= */ 0,
      ),
    ).toBe(false);
  });

  it('evaluates linear and eased progress deterministically across stagger, span, and invalid bounds', () => {
    const timing = { startMs: 100, durationMs: 200 };

    expect(sampleTrackProgress(timing, /* nowMs= */ 40)).toBe(0);
    expect(sampleTrackProgress(timing, /* nowMs= */ 200)).toBe(0.5);
    expect(sampleTrackProgress(timing, /* nowMs= */ 200, easeOutCubic)).toBe(
      0.875,
    );
    expect(sampleTrackProgress(timing, /* nowMs= */ 350, easeOutCubic)).toBe(1);

    // Invalid timings settle to 1 before optional easing, agreeing with isTimedTrackAlive.
    expect(
      sampleTrackProgress({ startMs: 100, durationMs: 0 }, /* nowMs= */ 50),
    ).toBe(1);
    expect(
      sampleTrackProgress(
        { startMs: Number.MAX_VALUE, durationMs: Number.MAX_VALUE },
        /* nowMs= */ 0,
        (progress) => progress * 0.5,
      ),
    ).toBe(0.5);
  });
});

describe('TrackSlot', () => {
  it('samples, eases, prunes on expiry, and rejects non-finite timestamps', () => {
    const slot = new TrackSlot<string>();
    expect(slot.peek()).toBeNull();
    expect(slot.sampleAndPrune(/* nowMs= */ 0, (label) => label)).toBeNull();

    slot.set('glide', { startMs: 100, durationMs: 100 });
    expect(
      slot.sampleAndPrune(
        /* nowMs= */ 150,
        (label, progress) => ({ label, progress }),
        easeOutCubic,
      ),
    ).toEqual({ label: 'glide', progress: 0.875 });

    // Expired track returns null and clears the slot.
    expect(slot.sampleAndPrune(/* nowMs= */ 200, (label) => label)).toBeNull();
    expect(slot.peek()).toBeNull();

    // Non-finite timestamp clears an otherwise live slot.
    slot.set('recoil', { startMs: 300, durationMs: 100 });
    expect(slot.sampleAndPrune(Number.NaN, (label) => label)).toBeNull();
    expect(slot.peek()).toBeNull();
  });

  it('clears the slot on invalid timing and returns live-only entries from takeAlive', () => {
    const slot = new TrackSlot<string>();
    slot.set('active', { startMs: 100, durationMs: 50 });

    // Replacing with non-positive duration clears the prior entry.
    slot.set('invalid', { startMs: 100, durationMs: 0 });
    expect(slot.peek()).toBeNull();

    slot.set('live', { startMs: 100, durationMs: 50 });
    expect(slot.takeAlive(/* nowMs= */ 120)).toEqual({
      payload: 'live',
      startMs: 100,
      durationMs: 50,
    });
    expect(slot.peek()).toBeNull();

    // Taking an expired slot returns null and still clears the slot.
    slot.set('stale', { startMs: 100, durationMs: 50 });
    expect(slot.takeAlive(/* nowMs= */ 150)).toBeNull();
    expect(slot.peek()).toBeNull();
  });
});

describe('KeyedTrackMap', () => {
  it('refreshes insertion order on last-write-wins overwrites and supports filtered FIFO eviction', () => {
    const map = new KeyedTrackMap<{ readonly kind: TestWallKind }>();

    map.set('a', { kind: TestWallKind.FADE }, { startMs: 0, durationMs: 100 });
    map.set(
      'draw1',
      { kind: TestWallKind.DRAW },
      { startMs: 0, durationMs: 100 },
    );
    map.set('b', { kind: TestWallKind.FADE }, { startMs: 10, durationMs: 100 });
    map.set('c', { kind: TestWallKind.FADE }, { startMs: 20, durationMs: 100 });
    // Overwriting 'a' moves it to newest position so 'b' becomes oldest fade.
    map.set('a', { kind: TestWallKind.FADE }, { startMs: 30, durationMs: 100 });

    map.evictOldest(
      /* maxCount= */ 2,
      (payload) => payload.kind === TestWallKind.FADE,
    );

    expect(map.get('b')).toBeUndefined();
    expect(map.get('draw1')).toBeDefined();
    expect(
      collectAliveEntries(map, /* nowMs= */ 50).map((entry) => entry.key),
    ).toEqual(['draw1', 'c', 'a']);
  });

  it('prunes expired keys during forEachAlive, supports takeAlive, and clears on invalid timing or NaN', () => {
    const map = new KeyedTrackMap<string>();
    map.set('short', 's', { startMs: 0, durationMs: 50 });
    map.set('long', 'l', { startMs: 0, durationMs: 150 });
    map.set('handoff', 'h', { startMs: 0, durationMs: 100 });

    expect(map.takeAlive('handoff', /* nowMs= */ 60)?.payload).toBe('h');
    expect(map.get('handoff')).toBeUndefined();
    expect(map.takeAlive('short', /* nowMs= */ 50)).toBeNull();
    expect(map.get('short')).toBeUndefined();

    // Invalid timing deletes any existing key rather than keeping stale state.
    map.set('long', 'dead', { startMs: 0, durationMs: 0 });
    expect(map.get('long')).toBeUndefined();
    expect(collectAliveEntries(map, /* nowMs= */ 0)).toEqual([]);

    map.set('k1', 'v1', { startMs: 100, durationMs: 100 });
    map.set('k2', 'v2', { startMs: 100, durationMs: 50 });
    expect(collectAliveEntries(map, /* nowMs= */ 150)).toEqual([
      { key: 'k1', payload: 'v1', progress: 0.5 },
    ]);
    // Expired k2 was pruned and cannot reappear at an earlier timestamp.
    expect(map.get('k2')).toBeUndefined();

    // Non-finite nowMs clears all remaining entries.
    expect(collectAliveEntries(map, Number.NaN)).toEqual([]);
    expect(collectAliveEntries(map, /* nowMs= */ 120)).toEqual([]);
  });

  for (const badCap of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    it(`throws RangeError for invalid eviction cap ${badCap}`, () => {
      const map = new KeyedTrackMap<string>();
      expect(() => map.evictOldest(badCap)).toThrow(RangeError);
    });
  }

  for (const cap of [2, 3]) {
    it(`short-circuits eviction without calling predicate when size <= maxCount (${cap})`, () => {
      const map = new KeyedTrackMap<string>();
      map.set('a', 'a', { startMs: 0, durationMs: 100 });
      map.set('b', 'b', { startMs: 0, durationMs: 100 });
      const predicate = mock(() => true);

      map.evictOldest(cap, predicate);

      expect(predicate).not.toHaveBeenCalled();
      expect(
        collectAliveEntries(map, /* nowMs= */ 0).map((entry) => entry.key),
      ).toEqual(['a', 'b']);
    });
  }

  it('evicts matching or all entries when maxCount is 0', () => {
    const map = new KeyedTrackMap<string>();
    map.set('a', 'a', { startMs: 0, durationMs: 100 });
    map.set('b', 'b', { startMs: 0, durationMs: 100 });

    map.evictOldest(/* maxCount= */ 0, (value) => value === 'a');
    expect(
      collectAliveEntries(map, /* nowMs= */ 0).map((entry) => entry.key),
    ).toEqual(['b']);

    map.evictOldest(/* maxCount= */ 0);
    expect(collectAliveEntries(map, /* nowMs= */ 0)).toEqual([]);
  });
});

describe('CappedTrackList', () => {
  for (const badCap of [0, -2, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    it(`throws RangeError for invalid capacity ${badCap}`, () => {
      expect(() => new CappedTrackList(badCap)).toThrow(RangeError);
    });
  }

  it('evicts oldest entries in FIFO order and ignores invalid timing without evicting live tracks', () => {
    const pool = new CappedTrackList<string>(/* capacity= */ 2);
    pool.push('first', { startMs: 0, durationMs: 100 });
    pool.push('second', { startMs: 10, durationMs: 100 });
    // Invalid timing does not evict existing valid tracks.
    pool.push('ignored', { startMs: 15, durationMs: 0 });
    expect(pool.sampleAndPrune(/* nowMs= */ 20, (label) => label)).toEqual([
      'first',
      'second',
    ]);

    pool.push('third', { startMs: 20, durationMs: 100 });
    expect(
      pool.sampleAndPrune(/* nowMs= */ 60, (label, progress) => ({
        label,
        progress,
      })),
    ).toEqual([
      { label: 'second', progress: 0.5 },
      { label: 'third', progress: 0.4 },
    ]);
  });

  it('prunes expired tracks in place while preserving oldest-to-newest order and clears on NaN', () => {
    const pool = new CappedTrackList<string>(/* capacity= */ 3);
    pool.push('oldest-long', { startMs: 0, durationMs: 200 });
    pool.push('middle-short', { startMs: 0, durationMs: 50 });
    pool.push('newest-long', { startMs: 50, durationMs: 200 });

    const sampled = pool.sampleAndPrune(
      /* nowMs= */ 100,
      (label, eased) => ({ label, eased }),
      easeOutCubic,
    );
    // easeOutCubic(0.5) === 7/8 === 0.875; easeOutCubic(0.25) === 37/64 === 0.578125.
    expect(sampled).toEqual([
      { label: 'oldest-long', eased: 0.875 },
      { label: 'newest-long', eased: 0.578125 },
    ]);
    // Expired middle-short was pruned and cannot reappear at an earlier timestamp.
    expect(pool.sampleAndPrune(/* nowMs= */ 20, (label) => label)).toEqual([
      'oldest-long',
      'newest-long',
    ]);

    // Non-finite nowMs clears all entries permanently.
    expect(pool.sampleAndPrune(Number.NaN, (label) => label)).toEqual([]);
    expect(pool.sampleAndPrune(/* nowMs= */ 100, (label) => label)).toEqual([]);
  });
});
