/**
 * Data Access Objects for the active game state (`src/storage/gameState/`).
 *
 * Provides a 3-tier DAO stack implementing `GameStateDao`:
 * 1. `IndexedDbGameStateDao` (primary, supporting shared multi-store tx)
 * 2. `LocalStorageGameStateDao` (durable fallback when IndexedDB is unavailable)
 * 3. `MemoryGameStateDao` (session-scoped last-resort fallback)
 */
import type { GameState } from 'src/game';

import { requestToPromise, runTransaction } from '../db';
import { parseJsonSafe } from '../guards';
import {
  DbTransactionMode,
  GameStateRecordKey,
  type KeyValueStorage,
  LocalStorageKey,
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

/** Synchronous GameState DAO contract shared by localStorage and memory tiers. */
export interface SyncGameStateDao extends GameStateDao {
  /** Synchronously reads and validates the active saved run. */
  readSync(): GameState | null;
  /** Synchronously writes a pre-validated GameStateRecord. */
  writeRecordSync(record: GameStateRecord): void;
  /** Synchronously removes the active saved run record. */
  deleteSync(): void;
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

  /** Queues a put of a pre-validated record inside an open write tx. */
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

/** Durable `localStorage`-backed DAO used when IndexedDB is unavailable. */
export class LocalStorageGameStateDao implements SyncGameStateDao {
  private readonly store: KeyValueStorage;

  /** Creates a DAO bound to a synchronous key-value storage instance. */
  constructor(store: KeyValueStorage) {
    this.store = store;
  }

  /** Synchronously reads, parses, and validates the active run from storage. */
  readSync(): GameState | null {
    const raw = this.store.getItem(LocalStorageKey.GAME_STATE);
    if (raw === null) {
      return null;
    }
    return validateGameStateRecord(parseJsonSafe(raw));
  }

  /** Synchronously serializes a pre-validated record into `localStorage`. */
  writeRecordSync(record: GameStateRecord): void {
    this.store.setItem(LocalStorageKey.GAME_STATE, JSON.stringify(record));
  }

  /** Synchronously removes the active run key from `localStorage`. */
  deleteSync(): void {
    this.store.removeItem(LocalStorageKey.GAME_STATE);
  }

  /** Loads and validates the active saved run from `localStorage`. */
  async load(): Promise<GameState | null> {
    return this.readSync();
  }

  /** Validates and persists a PLAYING state into `localStorage`. */
  async save(state: GameState): Promise<void> {
    this.writeRecordSync(toGameStateRecord(state));
  }

  /** Deletes the active saved run key from `localStorage`. */
  async clear(): Promise<void> {
    this.deleteSync();
  }
}

/** Last-resort in-memory DAO used when IndexedDB and localStorage both fail. */
export class MemoryGameStateDao implements SyncGameStateDao {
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
