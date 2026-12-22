/**
 * Reusable fakes and helpers for Walls and Tails persistence unit tests
 * (`src/storage/testing/testUtils.ts`).
 */
import type { StorageLike } from '../types';

/** Configurable failure modes simulated by FakeStorage. */
export enum StorageFailureMode {
  NONE = 'none',
  QUOTA_EXCEEDED_ON_SET = 'quota_exceeded_on_set',
  THROW_ON_GET = 'throw_on_get',
  THROW_ON_REMOVE = 'throw_on_remove',
  THROW_ON_ALL = 'throw_on_all',
}

/** In-memory StorageLike fake with fault injection and operation counters. */
export class FakeStorage implements StorageLike {
  private readonly store = new Map<string, string>();
  private failureMode: StorageFailureMode;
  private getCalls = 0;
  private setCalls = 0;
  private removeCalls = 0;

  /** Creates a FakeStorage optionally seeded with initial key/value pairs. */
  constructor(
    initialEntries: Readonly<Record<string, string>> = {},
    failureMode: StorageFailureMode = StorageFailureMode.NONE,
  ) {
    this.failureMode = failureMode;
    for (const [key, value] of Object.entries(initialEntries)) {
      this.store.set(key, value);
    }
  }

  /** Switches the active fault-injection mode at runtime. */
  setFailureMode(mode: StorageFailureMode): void {
    this.failureMode = mode;
  }

  /** Directly writes a raw string into backing memory bypassing failure modes. */
  seedRaw(key: string, value: string): void {
    this.store.set(key, value);
  }

  /** Directly inspects raw backing memory without incrementing getCalls. */
  peekRaw(key: string): string | null {
    return this.store.get(key) ?? null;
  }

  /** Returns counts of getItem, setItem, and removeItem invocations. */
  getCallCounts(): {
    readonly getCalls: number;
    readonly setCalls: number;
    readonly removeCalls: number;
  } {
    return {
      getCalls: this.getCalls,
      setCalls: this.setCalls,
      removeCalls: this.removeCalls,
    };
  }

  /** Reads key from backing store or throws when configured to fail reads. */
  getItem(key: string): string | null {
    this.getCalls += 1;
    if (
      this.failureMode === StorageFailureMode.THROW_ON_GET ||
      this.failureMode === StorageFailureMode.THROW_ON_ALL
    ) {
      throw new DOMException('Storage read blocked', 'SecurityError');
    }
    return this.store.get(key) ?? null;
  }

  /** Writes key/value to backing store or throws QuotaExceededError/SecurityError. */
  setItem(key: string, value: string): void {
    this.setCalls += 1;
    if (this.failureMode === StorageFailureMode.QUOTA_EXCEEDED_ON_SET) {
      throw new DOMException('Storage quota exceeded', 'QuotaExceededError');
    }
    if (this.failureMode === StorageFailureMode.THROW_ON_ALL) {
      throw new DOMException('Storage write blocked', 'SecurityError');
    }
    this.store.set(key, value);
  }

  /** Removes key from backing store or throws when configured to fail deletes. */
  removeItem(key: string): void {
    this.removeCalls += 1;
    if (
      this.failureMode === StorageFailureMode.THROW_ON_REMOVE ||
      this.failureMode === StorageFailureMode.THROW_ON_ALL
    ) {
      throw new DOMException('Storage remove blocked', 'SecurityError');
    }
    this.store.delete(key);
  }
}

/** Builds a UTC timestamp string offset by minutes from a fixed base instant. */
export function isoUtcAtMinute(minuteOffset: number): string {
  const baseMs = Date.UTC(
    /* year= */ 2026,
    /* monthIndex= */ 11,
    /* date= */ 22,
    /* hours= */ 10,
    /* minutes= */ 0,
    /* seconds= */ 0,
  );
  return new Date(baseMs + minuteOffset * 60_000).toISOString();
}
