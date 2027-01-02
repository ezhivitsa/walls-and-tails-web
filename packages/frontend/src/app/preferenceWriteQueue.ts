/**
 * Serialized, coalescing async write queue shared by optimistic preference
 * persistence (`sound` and `locale`) in `GameApp`
 * (`src/app/preferenceWriteQueue.ts`).
 *
 * Guarantees at most one in-flight storage write per preference, coalesces
 * rapid intermediate bursts onto the latest value, skips redundant trailing
 * writes when an in-flight write succeeds with the same value, retries on
 * failure, suppresses `onError` after `destroy()`, and invokes an optional
 * post-destroy drain hook so storage connections reopened by an in-flight
 * write are closed cleanly.
 */

/** Configuration accepted by `PreferenceWriteQueue`. */
export interface PreferenceWriteQueueOptions<T> {
  /** Persists one preference value asynchronously. */
  readonly write: (value: T) => Promise<void>;
  /** Receives write errors while the queue has not been destroyed. */
  readonly onError: (error: unknown) => void;
  /** Optional hook run when an in-flight write settles after `destroy()`. */
  readonly onDestroyedDrainComplete?: () => void;
}

interface PendingSlot<T> {
  readonly value: T;
}

/** Coalescing single-flight write loop for optimistic UI preferences. */
export class PreferenceWriteQueue<T> {
  private readonly write: (value: T) => Promise<void>;
  private readonly onError: (error: unknown) => void;
  private readonly onDestroyedDrainComplete?: () => void;
  private pending: PendingSlot<T> | null = null;
  private inFlight = false;
  private destroyed = false;

  /** Creates a new write queue bound to an async persistence writer. */
  constructor(options: PreferenceWriteQueueOptions<T>) {
    this.write = options.write;
    this.onError = options.onError;
    this.onDestroyedDrainComplete = options.onDestroyedDrainComplete;
  }

  /** Queues `value` as the latest desired preference and starts draining. */
  enqueue(value: T): void {
    if (this.destroyed) {
      return;
    }
    this.pending = { value };
    if (this.inFlight) {
      return;
    }
    void this.drain();
  }

  /** Marks the queue destroyed and drops any unstarted queued write. */
  destroy(): void {
    this.destroyed = true;
    this.pending = null;
  }

  /** Drains queued writes sequentially until idle or destroyed. */
  private async drain(): Promise<void> {
    this.inFlight = true;
    try {
      while (this.pending !== null && !this.destroyed) {
        const { value } = this.pending;
        this.pending = null;
        await this.dispatchOne(value);
      }
    } finally {
      this.inFlight = false;
      if (this.destroyed) {
        this.onDestroyedDrainComplete?.();
      }
    }
  }

  /** Executes one write, deduplicating equal trailing values only on success. */
  private async dispatchOne(value: T): Promise<void> {
    try {
      await this.write(value);
      if (this.pending !== null && Object.is(this.pending.value, value)) {
        this.pending = null;
      }
    } catch (error) {
      if (!this.destroyed) {
        this.onError(error);
      }
    }
  }
}
