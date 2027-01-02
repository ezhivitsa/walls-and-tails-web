/**
 * Serialization contract tests for staged-transaction database engines
 * (`LocalStorageDatabase` and `MemoryDatabase`)
 * (`src/storage/db/stagedTransaction.ts`).
 */
import { describe, expect, it } from 'bun:test';

import {
  createTestLocalStorage,
  type DatabaseCase,
} from '../testing/testUtils';
import { LocalStorageDatabase } from './localStorage';
import { MemoryDatabase } from './memory';
import {
  type DatabaseTransactionOptions,
  DbTransactionMode,
  GameStateRecordKey,
  ObjectStoreName,
} from './types';

interface Gate {
  readonly promise: Promise<void>;
  readonly release: () => void;
}

/** Creates an unsettled promise paired with its release callback. */
function createGate(): Gate {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

/** Flushes queued microtasks so any unserialized follower would enter. */
async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

const STAGED_DATABASE_CASES: readonly DatabaseCase[] = [
  {
    label: 'LocalStorageDatabase',
    createDb: () => new LocalStorageDatabase(createTestLocalStorage()),
  },
  {
    label: 'MemoryDatabase',
    createDb: () => new MemoryDatabase(),
  },
];

const GAME_STATE_READ: DatabaseTransactionOptions = {
  stores: [ObjectStoreName.GAME_STATE],
  mode: DbTransactionMode.READ_ONLY,
};
const GAME_STATE_WRITE: DatabaseTransactionOptions = {
  stores: [ObjectStoreName.GAME_STATE],
  mode: DbTransactionMode.READ_WRITE,
};

describe('createStagedTransactionRunner serialization', () => {
  for (const { label, createDb } of STAGED_DATABASE_CASES) {
    it(`serializes queued reads behind in-flight writes on ${label}`, async () => {
      const db = createDb();
      const started = createGate();
      const releaseGate = createGate();
      const events: string[] = [];

      const firstWrite = db.transaction(GAME_STATE_WRITE, async (tx) => {
        events.push('firstWrite:start');
        await tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ score: 42 }, GameStateRecordKey.ACTIVE);
        started.release();
        await releaseGate.promise;
        events.push('firstWrite:end');
      });
      const queuedRead = db.transaction(GAME_STATE_READ, (tx) => {
        events.push('queuedRead');
        return tx
          .store(ObjectStoreName.GAME_STATE)
          .get(GameStateRecordKey.ACTIVE);
      });

      await started.promise;
      await flushMicrotasks();
      expect(events).toEqual(['firstWrite:start']);

      releaseGate.release();
      await firstWrite;
      expect(await queuedRead).toEqual({ score: 42 });
      expect(events).toEqual([
        'firstWrite:start',
        'firstWrite:end',
        'queuedRead',
      ]);
    });

    it(`rolls back a rejecting write and recovers queued followers on ${label}`, async () => {
      const db = createDb();
      await db.transaction(GAME_STATE_WRITE, (tx) =>
        tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ score: 42 }, GameStateRecordKey.ACTIVE),
      );
      const started = createGate();
      const releaseGate = createGate();
      const events: string[] = [];

      const failingWrite = db.transaction(GAME_STATE_WRITE, async (tx) => {
        events.push('failingWrite:start');
        await tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ score: 99 }, GameStateRecordKey.ACTIVE);
        started.release();
        await releaseGate.promise;
        events.push('failingWrite:throw');
        throw new RangeError('Queued tx abort');
      });
      const followerWrite = db.transaction(GAME_STATE_WRITE, (tx) => {
        events.push('followerWrite');
        return tx
          .store(ObjectStoreName.GAME_STATE)
          .put({ version: 1, locale: 'ru' }, GameStateRecordKey.LOCALE);
      });
      const followerRead = db.transaction(GAME_STATE_READ, async (tx) => {
        events.push('followerRead');
        const store = tx.store(ObjectStoreName.GAME_STATE);
        return {
          active: await store.get(GameStateRecordKey.ACTIVE),
          locale: await store.get(GameStateRecordKey.LOCALE),
        };
      });

      await started.promise;
      await flushMicrotasks();
      expect(events).toEqual(['failingWrite:start']);

      releaseGate.release();
      await expect(failingWrite).rejects.toThrow(RangeError);
      await followerWrite;
      expect(await followerRead).toEqual({
        active: { score: 42 },
        locale: { version: 1, locale: 'ru' },
      });
      expect(events).toEqual([
        'failingWrite:start',
        'failingWrite:throw',
        'followerWrite',
        'followerRead',
      ]);
    });
  }
});
