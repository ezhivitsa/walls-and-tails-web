/**
 * Generic timed-track lifecycle primitives (`src/renderer/animation/`).
 *
 * Encapsulates monotonic liveness checks, progress/easing evaluation,
 * single-slot replacement (`TrackSlot`), last-write-wins keyed track handoffs
 * (`KeyedTrackMap`), and FIFO-capped ghost pools (`CappedTrackList`) so
 * `BoardAnimationTimeline` focuses purely on game-state transitions and
 * logical-coordinate sampling.
 */
import { computeTrackProgress } from './easing';

/** Monotonic start timestamp and positive duration (ms) for a timed track. */
export interface TrackTiming {
  readonly startMs: number;
  readonly durationMs: number;
}

/** Generic timed animation track pairing immutable payload with timing. */
export interface TimedTrack<T> extends TrackTiming {
  readonly payload: T;
}

/** Easing curve mapping linear `[0, 1]` progress into a transformed value. */
export type TrackEasing = (t: number) => number;

/** Reports whether timing has finite bounds and a strictly positive span. */
function isValidTrackTiming(timing: TrackTiming): boolean {
  return (
    Number.isFinite(timing.startMs) &&
    Number.isFinite(timing.durationMs) &&
    timing.durationMs > 0 &&
    Number.isFinite(timing.startMs + timing.durationMs)
  );
}

/** Reports whether a timed track is still active at `nowMs` (`nowMs < end`). */
function isTimedTrackAlive(track: TrackTiming, nowMs: number): boolean {
  return (
    Number.isFinite(nowMs) &&
    isValidTrackTiming(track) &&
    nowMs < track.startMs + track.durationMs
  );
}

/**
 * Evaluates clamped `[0, 1]` progress for `track` at `nowMs`, optionally eased.
 * Invalid timings (non-finite bounds, `durationMs <= 0`, or overflowing spans)
 * settle to raw progress `1` before optional easing, matching
 * `isTimedTrackAlive`'s dead classification.
 */
export function sampleTrackProgress(
  track: TrackTiming,
  nowMs: number,
  easing?: TrackEasing,
): number {
  const raw = isValidTrackTiming(track)
    ? computeTrackProgress({
        nowMs,
        startMs: track.startMs,
        durationMs: track.durationMs,
      })
    : 1;
  return easing ? easing(raw) : raw;
}

/** Single-slot timed track supporting replacement, peek, take, and pruning. */
export class TrackSlot<T> {
  private track: TimedTrack<T> | null = null;

  /** Replaces the active track, clearing the slot if `timing` is invalid. */
  set(payload: T, timing: TrackTiming): void {
    if (!isValidTrackTiming(timing)) {
      this.track = null;
      return;
    }
    this.track = {
      payload,
      startMs: timing.startMs,
      durationMs: timing.durationMs,
    };
  }

  /** Returns the current track without pruning or mutating the slot. */
  peek(): TimedTrack<T> | null {
    return this.track;
  }

  /** Clears the slot and returns the prior track only if alive at `nowMs`. */
  takeAlive(nowMs: number): TimedTrack<T> | null {
    const existing = this.track;
    this.track = null;
    if (!existing || !isTimedTrackAlive(existing, nowMs)) {
      return null;
    }
    return existing;
  }

  /** Clears the active track immediately. */
  clear(): void {
    this.track = null;
  }

  /**
   * Samples the active track if alive at `nowMs`, clearing it when expired or
   * when `nowMs` is non-finite.
   */
  sampleAndPrune<R>(
    nowMs: number,
    sample: (payload: T, progress: number) => R,
    easing?: TrackEasing,
  ): R | null {
    if (!this.track) {
      return null;
    }
    if (!isTimedTrackAlive(this.track, nowMs)) {
      this.track = null;
      return null;
    }
    return sample(
      this.track.payload,
      sampleTrackProgress(this.track, nowMs, easing),
    );
  }
}

/**
 * Last-write-wins keyed track map preserving recency insertion order for
 * deterministic handoffs and bounded FIFO eviction.
 */
export class KeyedTrackMap<T> {
  private readonly tracks = new Map<string, TimedTrack<T>>();

  /**
   * Stores `payload` under `key`, refreshing insertion order so newest writes
   * stay last; invalid timing deletes any prior entry at `key`.
   */
  set(key: string, payload: T, timing: TrackTiming): void {
    this.tracks.delete(key);
    if (!isValidTrackTiming(timing)) {
      return;
    }
    this.tracks.set(key, {
      payload,
      startMs: timing.startMs,
      durationMs: timing.durationMs,
    });
  }

  /** Returns the track stored under `key` without pruning or mutating. */
  get(key: string): TimedTrack<T> | undefined {
    return this.tracks.get(key);
  }

  /** Removes the track stored under `key`, returning true if one existed. */
  delete(key: string): boolean {
    return this.tracks.delete(key);
  }

  /** Removes `key` and returns its track only if still alive at `nowMs`. */
  takeAlive(key: string, nowMs: number): TimedTrack<T> | null {
    const existing = this.tracks.get(key);
    this.tracks.delete(key);
    if (!existing || !isTimedTrackAlive(existing, nowMs)) {
      return null;
    }
    return existing;
  }

  /**
   * Evicts the oldest entries matching the pure filter `predicate` (or all
   * entries when omitted) above `maxCount`, preserving insertion order for
   * surviving keys. Short-circuits without invoking `predicate` when the map
   * already holds at most `maxCount` entries.
   */
  evictOldest(maxCount: number, predicate?: (payload: T) => boolean): void {
    if (!Number.isInteger(maxCount) || maxCount < 0) {
      throw new RangeError('KeyedTrackMap cap must be a non-negative integer.');
    }
    if (this.tracks.size <= maxCount) {
      return;
    }
    const matchingKeys: string[] = [];
    for (const [key, track] of this.tracks) {
      if (!predicate || predicate(track.payload)) {
        matchingKeys.push(key);
      }
    }
    const excess = matchingKeys.length - maxCount;
    for (let i = 0; i < excess; i += 1) {
      const key = matchingKeys[i];
      if (key !== undefined) {
        this.tracks.delete(key);
      }
    }
  }

  /** Discards all stored keyed tracks immediately. */
  clear(): void {
    this.tracks.clear();
  }

  /**
   * Prunes expired tracks (or clears all tracks when `nowMs` is non-finite)
   * and visits each live entry in insertion order.
   */
  forEachAlive(
    nowMs: number,
    visit: (payload: T, progress: number, key: string) => void,
    easing?: TrackEasing,
  ): void {
    for (const [key, track] of this.tracks) {
      if (!isTimedTrackAlive(track, nowMs)) {
        this.tracks.delete(key);
        continue;
      }
      visit(track.payload, sampleTrackProgress(track, nowMs, easing), key);
    }
  }
}

/** FIFO-capped timed track pool supporting bounded appends and pruning. */
export class CappedTrackList<T> {
  private readonly capacity: number;
  private readonly tracks: TimedTrack<T>[] = [];

  /** Creates a bounded FIFO track pool retaining at most `capacity` entries. */
  constructor(capacity: number) {
    if (!Number.isInteger(capacity) || capacity < 1) {
      throw new RangeError(
        'CappedTrackList capacity must be a positive integer.',
      );
    }
    this.capacity = capacity;
  }

  /**
   * Appends a valid track (ignoring invalid timing without evicting existing
   * entries) and evicts the oldest entries above `capacity`.
   */
  push(payload: T, timing: TrackTiming): void {
    if (!isValidTrackTiming(timing)) {
      return;
    }
    this.tracks.push({
      payload,
      startMs: timing.startMs,
      durationMs: timing.durationMs,
    });
    while (this.tracks.length > this.capacity) {
      this.tracks.shift();
    }
  }

  /** Discards all stored tracks immediately. */
  clear(): void {
    this.tracks.length = 0;
  }

  /**
   * Prunes expired tracks in place (or clears all tracks when `nowMs` is
   * non-finite) and returns mapped samples in FIFO order.
   */
  sampleAndPrune<R>(
    nowMs: number,
    sample: (payload: T, progress: number) => R,
    easing?: TrackEasing,
  ): readonly R[] {
    let writeIndex = 0;
    for (const track of this.tracks) {
      if (isTimedTrackAlive(track, nowMs)) {
        this.tracks[writeIndex] = track;
        writeIndex += 1;
      }
    }
    this.tracks.length = writeIndex;
    return this.tracks.map((track) =>
      sample(track.payload, sampleTrackProgress(track, nowMs, easing)),
    );
  }
}

/** Internal track liveness helper exposed only for unit tests. */
export const TEST_ONLY = {
  isTimedTrackAlive,
};
