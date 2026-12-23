/**
 * Data Access Objects for the active game state (`src/storage/gameState/`).
 *
 * Provides `IndexedDbGameStateDao` (supporting both standalone operations and
 * shared multi-store IndexedDB transactions) and `MemoryGameStateDao` for
 * session-scoped fallback when IndexedDB is unavailable or exceeds quota.
 */
import type { GameState } from 'src/game';

import { requestToPromise, runTransaction } from '../db';
import {
  DbTransactionMode,
  GameStateRecordKey,
  ObjectStoreName,
} from '../types';
import {
  type GameStateRecord,
  toGameStateRecord,
  validateGameStateRecord,
} from './gameStateValidator';

/** Data Access Object contract for persisting the active game state. */
export interface GameStateDao {
  /** Loads and validates the active saved run, or null if absent/corrupt. */
  load(): Promise<GameState | null>;
  /** Validates and stores a PLAYING state record. */
  save(state: GameState): Promise<void>;
  /** Deletes any stored active run record. */
  clear(): Promise<void>;
}

/** IndexedDB-backed DAO operating on the `game_state` object store. */
export class IndexedDbGameStateDao implements GameStateDao {
  private readonly db: IDBDatabase;

  /** Creates a DAO bound to an open IndexedDB database connection. */
  constructor(db: IDBDatabase) {
    this.db = db;
  }

  /** Reads and validates the active game state inside an open transaction. */
  async readInTransaction(tx: IDBTransaction): Promise<GameState | null> {
    const store = tx.objectStore(ObjectStoreName.GAME_STATE);
    const raw: unknown = await requestToPromise(
      store.get(GameStateRecordKey.ACTIVE),
    );
    return validateGameStateRecord(raw);
  }

  /** Queues a put of a pre-validated record inside an open write transaction. */
  writeRecordInTransaction(tx: IDBTransaction, record: GameStateRecord): void {
    const store = tx.objectStore(ObjectStoreName.GAME_STATE);
    store.put(record, GameStateRecordKey.ACTIVE);
  }

  /** Queues a delete of the active run key inside an open write transaction. */
  deleteInTransaction(tx: IDBTransaction): void {
    const store = tx.objectStore(ObjectStoreName.GAME_STATE);
    store.delete(GameStateRecordKey.ACTIVE);
  }

  /** Loads and validates the active saved run in a read-only transaction. */
  load(): Promise<GameState | null> {
    return runTransaction(
      this.db,
      {
        storeNames: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_ONLY,
      },
      (tx) => this.readInTransaction(tx),
    );
  }

  /** Validates and persists a PLAYING state in a read-write transaction. */
  async save(state: GameState): Promise<void> {
    const record = toGameStateRecord(state);
    await runTransaction(
      this.db,
      {
        storeNames: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) => {
        this.writeRecordInTransaction(tx, record);
      },
    );
  }

  /** Deletes any stored active run record in a read-write transaction. */
  clear(): Promise<void> {
    return runTransaction(
      this.db,
      {
        storeNames: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) => {
        this.deleteInTransaction(tx);
      },
    );
  }
}

/** In-memory DAO mirroring active run state when IndexedDB is unavailable. */
export class MemoryGameStateDao implements GameStateDao {
  private record: GameStateRecord | null = null;

  /** Synchronously returns a fresh validated copy of the in-memory run. */
  readSync(): GameState | null {
    return this.record === null ? null : validateGameStateRecord(this.record);
  }

  /** Synchronously stores a pre-validated active run record in memory. */
  writeRecordSync(record: GameStateRecord): void {
    this.record = record;
  }

  /** Synchronously clears the active run record from memory. */
  deleteSync(): void {
    this.record = null;
  }

  /** Loads and validates the active saved run from memory. */
  load(): Promise<GameState | null> {
    return Promise.resolve(this.readSync());
  }

  /** Validates and stores a PLAYING state in memory. */
  async save(state: GameState): Promise<void> {
    this.writeRecordSync(toGameStateRecord(state));
  }

  /** Clears the active saved run from memory. */
  clear(): Promise<void> {
    this.deleteSync();
    return Promise.resolve();
  }
}
