/**
 * Unit tests for the generic coalescing `PreferenceWriteQueue`
 * (`src/app/preferenceWriteQueue.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { Locale } from '../i18n';
import { PreferenceWriteQueue } from './preferenceWriteQueue';
import { flushAsyncWork } from './testing/testUtils';

interface ControlledWriter<T> {
  readonly written: T[];
  readonly write: (value: T) => Promise<void>;
  readonly resolveCurrent: () => void;
  readonly rejectCurrent: (error: unknown) => void;
}

/** Creates a manually stepped async writer for single-flight queue tests. */
function createControlledWriter<T>(): ControlledWriter<T> {
  const written: T[] = [];
  let pendingResolve: (() => void) | null = null;
  let pendingReject: ((error: unknown) => void) | null = null;

  return {
    written,
    write: (value) => {
      written.push(value);
      return new Promise<void>((resolve, reject) => {
        pendingResolve = resolve;
        pendingReject = reject;
      });
    },
    resolveCurrent: () => {
      const resolve = pendingResolve;
      pendingResolve = null;
      pendingReject = null;
      resolve?.();
    },
    rejectCurrent: (error) => {
      const reject = pendingReject;
      pendingResolve = null;
      pendingReject = null;
      reject?.(error);
    },
  };
}

describe('PreferenceWriteQueue', () => {
  it('serializes writes and coalesces rapid intermediate bursts onto the latest value', async () => {
    const writer = createControlledWriter<Locale>();
    const errors: unknown[] = [];
    const queue = new PreferenceWriteQueue<Locale>({
      write: writer.write,
      onError: (error) => {
        errors.push(error);
      },
    });

    queue.enqueue(Locale.RU);
    queue.enqueue(Locale.EN);
    queue.enqueue(Locale.RU);
    queue.enqueue(Locale.EN);
    expect(writer.written).toEqual([Locale.RU]);

    writer.resolveCurrent();
    await flushAsyncWork();
    expect(writer.written).toEqual([Locale.RU, Locale.EN]);

    writer.resolveCurrent();
    await flushAsyncWork();
    expect(writer.written).toEqual([Locale.RU, Locale.EN]);
    expect(errors).toEqual([]);
  });

  it('deduplicates an equal trailing value after an in-flight write succeeds', async () => {
    const writer = createControlledWriter<Locale>();
    const queue = new PreferenceWriteQueue<Locale>({
      write: writer.write,
      onError: () => undefined,
    });

    queue.enqueue(Locale.RU);
    queue.enqueue(Locale.EN);
    queue.enqueue(Locale.RU);
    expect(writer.written).toEqual([Locale.RU]);

    writer.resolveCurrent();
    await flushAsyncWork();
    expect(writer.written).toEqual([Locale.RU]);
  });

  it('retries an equal trailing value when the in-flight write rejects', async () => {
    const writer = createControlledWriter<Locale>();
    const errors: unknown[] = [];
    const queue = new PreferenceWriteQueue<Locale>({
      write: writer.write,
      onError: (error) => {
        errors.push(error);
      },
    });

    queue.enqueue(Locale.RU);
    queue.enqueue(Locale.EN);
    queue.enqueue(Locale.RU);
    expect(writer.written).toEqual([Locale.RU]);

    const failure = new Error('transient disk error');
    writer.rejectCurrent(failure);
    await flushAsyncWork();

    expect(errors).toEqual([failure]);
    expect(writer.written).toEqual([Locale.RU, Locale.RU]);

    writer.resolveCurrent();
    await flushAsyncWork();
    expect(writer.written).toEqual([Locale.RU, Locale.RU]);
  });

  it('continues draining subsequent writes after an isolated error', async () => {
    const errors: unknown[] = [];
    const written: boolean[] = [];
    let shouldFail = true;
    const queue = new PreferenceWriteQueue<boolean>({
      write: async (value) => {
        written.push(value);
        if (shouldFail) {
          shouldFail = false;
          throw new Error('temporary failure');
        }
      },
      onError: (error) => {
        errors.push(error);
      },
    });

    queue.enqueue(false);
    await flushAsyncWork();
    expect(errors).toHaveLength(1);
    expect(written).toEqual([false]);

    queue.enqueue(true);
    await flushAsyncWork();
    expect(written).toEqual([false, true]);
    expect(errors).toHaveLength(1);
  });

  it('drops pending writes, suppresses post-destroy errors, and runs drain hook after destroy()', async () => {
    const writer = createControlledWriter<Locale>();
    const errors: unknown[] = [];
    let drainCompleteCalls = 0;
    const queue = new PreferenceWriteQueue<Locale>({
      write: writer.write,
      onError: (error) => {
        errors.push(error);
      },
      onDestroyedDrainComplete: () => {
        drainCompleteCalls += 1;
      },
    });

    queue.enqueue(Locale.RU);
    queue.enqueue(Locale.EN);
    queue.destroy();
    queue.enqueue(Locale.RU);
    expect(drainCompleteCalls).toBe(0);

    writer.rejectCurrent(new Error('late error after destroy'));
    await flushAsyncWork();

    expect(writer.written).toEqual([Locale.RU]);
    expect(errors).toEqual([]);
    expect(drainCompleteCalls).toBe(1);
  });

  it('does not invoke onDestroyedDrainComplete when destroyed while idle', async () => {
    let drainCompleteCalls = 0;
    const queue = new PreferenceWriteQueue<Locale>({
      write: async () => undefined,
      onError: () => undefined,
      onDestroyedDrainComplete: () => {
        drainCompleteCalls += 1;
      },
    });

    queue.destroy();
    queue.enqueue(Locale.RU);
    await flushAsyncWork();
    expect(drainCompleteCalls).toBe(0);
  });
});
