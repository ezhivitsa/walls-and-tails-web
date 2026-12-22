/**
 * Fault-tolerant StorageLike wrapper with per-key in-memory fallback
 * (`src/storage/backend/`).
 *
 * Wraps every primary `getItem`, `setItem`, and `removeItem` call in
 * `try/catch` so private browsing, disabled storage, or `QuotaExceededError`
 * never crash gameplay. Per-key overrides (`Map<string, string | null>`) keep
 * failed writes and tombstoned deletes authoritative for the current session
 * so subsequent reads never resurrect stale primary values.
 */
import type { StorageLike } from '../types';

/** Fault-tolerant storage adapter delegating to primary with memory fallback. */
export class SafeStorage implements StorageLike {
  private readonly primary: StorageLike | null;
  /**
   * Per-key fallback entries used when primary is absent or a write/delete
   * throws: a `string` holds the latest in-memory value and `null` acts as a
   * deletion tombstone preventing stale reads from primary.
   */
  private readonly memoryOverrides = new Map<string, string | null>();

  /** Creates a SafeStorage wrapper around an optional primary StorageLike. */
  constructor(primary: StorageLike | null) {
    this.primary = primary;
  }

  /** Reads from in-memory override first, falling back safely to primary. */
  getItem(key: string): string | null {
    if (this.memoryOverrides.has(key)) {
      return this.memoryOverrides.get(key) ?? null;
    }
    if (this.primary === null) {
      return null;
    }
    try {
      return this.primary.getItem(key);
    } catch {
      return null;
    }
  }

  /** Writes to primary and clears overrides on success, else saves in memory. */
  setItem(key: string, value: string): void {
    if (this.primary === null) {
      this.memoryOverrides.set(key, value);
      return;
    }
    try {
      this.primary.setItem(key, value);
      this.memoryOverrides.delete(key);
    } catch {
      this.memoryOverrides.set(key, value);
    }
  }

  /** Deletes from primary, recording a null tombstone if deletion throws. */
  removeItem(key: string): void {
    if (this.primary === null) {
      this.memoryOverrides.delete(key);
      return;
    }
    try {
      this.primary.removeItem(key);
      this.memoryOverrides.delete(key);
    } catch {
      // Tombstone prevents stale values still sitting in primary from returning.
      this.memoryOverrides.set(key, null);
    }
  }
}
