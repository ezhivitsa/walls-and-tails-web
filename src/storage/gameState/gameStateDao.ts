/**
 * Storage-agnostic Data Access Object for the active game state
 * (`src/storage/gameState/`).
 *
 * Operates exclusively through the unified `Database` / `DatabaseTransaction`
 * interfaces without knowing whether IndexedDB, `localStorage`, or in-memory
 * storage backs the database.
 */
import type { GameState } from 'src/game';

import {
  type Database,
  type DatabaseTransaction,
  DbTransactionMode,
  ObjectStoreName,
} from '../db';
import { GameStateRecordKey } from '../types';
import {
  type GameStateRecord,
  toGameStateRecord,
  validateGameStateRecord,
} from './gameStateValidator';

/** Data Access Object for persisting and validating the active game run. */
export class GameStateDao {
  private readonly db: Database;

  /** Creates a GameStateDao bound to any `Database` implementation. */
  constructor(db: Database) {
    this.db = db;
  }

  /** Reads and validates the active game state inside an open transaction. */
  async readInTransaction(tx: DatabaseTransaction): Promise<GameState | null> {
    const raw: unknown = await tx
      .store(ObjectStoreName.GAME_STATE)
      .get(GameStateRecordKey.ACTIVE);
    return validateGameStateRecord(raw);
  }

  /** Persists a pre-validated record inside an open write transaction. */
  async writeRecordInTransaction(
    tx: DatabaseTransaction,
    record: GameStateRecord,
  ): Promise<void> {
    await tx
      .store(ObjectStoreName.GAME_STATE)
      .put(record, GameStateRecordKey.ACTIVE);
  }

  /** Deletes the active run key inside an open write transaction. */
  async deleteInTransaction(tx: DatabaseTransaction): Promise<void> {
    await tx
      .store(ObjectStoreName.GAME_STATE)
      .delete(GameStateRecordKey.ACTIVE);
  }

  /** Loads and validates the active saved run in a read-only transaction. */
  load(): Promise<GameState | null> {
    return this.db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_ONLY,
      },
      (tx) => this.readInTransaction(tx),
    );
  }

  /** Validates and persists a PLAYING state in a read-write transaction. */
  async save(state: GameState): Promise<void> {
    const record = toGameStateRecord(state);
    await this.db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) => this.writeRecordInTransaction(tx, record),
    );
  }

  /** Deletes any stored active run record in a read-write transaction. */
  clear(): Promise<void> {
    return this.db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) => this.deleteInTransaction(tx),
    );
  }
}
