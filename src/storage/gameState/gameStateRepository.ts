/**
 * Domain Repository for the active game run (`src/storage/gameState/`).
 *
 * Encapsulates persistence mapping, schema validation, and torus wall-graph
 * verification behind the `GameStateRepository` contract so callers work
 * strictly with domain `GameState` aggregates and never see `GameStateRecord`
 * or concrete database engines.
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
  toGameStateRecord,
  validateGameStateRecord,
} from './gameStateValidator';

/** Repository contract for managing the active resumable `GameState`. */
export interface GameStateRepository {
  /** Validates that `state` is a playable PLAYING state (throws RangeError). */
  assertPlayable(state: GameState): void;
  /** Returns the validated active run, or `null` if absent or corrupt. */
  findActive(): Promise<GameState | null>;
  /** Reports whether a valid resumable active run exists (even at score 0). */
  hasActive(): Promise<boolean>;
  /** Validates and persists a playable `GameState`. */
  save(state: GameState): Promise<void>;
  /** Deletes any persisted active run. */
  delete(): Promise<void>;
  /** Reads and validates the active run inside an existing transaction. */
  findActiveInTransaction(tx: DatabaseTransaction): Promise<GameState | null>;
  /** Validates and writes a playable `GameState` inside an existing tx. */
  saveInTransaction(tx: DatabaseTransaction, state: GameState): Promise<void>;
  /** Deletes the active run inside an existing transaction. */
  deleteInTransaction(tx: DatabaseTransaction): Promise<void>;
}

/** `Database`-backed implementation of `GameStateRepository`. */
export class DatabaseGameStateRepository implements GameStateRepository {
  private readonly db: Database;

  /** Creates a GameStateRepository backed by any `Database` implementation. */
  constructor(db: Database) {
    this.db = db;
  }

  /** Validates that `state` is a playable PLAYING state (throws RangeError). */
  assertPlayable(state: GameState): void {
    toGameStateRecord(state);
  }

  /** Reads and validates the active run inside an existing transaction. */
  async findActiveInTransaction(
    tx: DatabaseTransaction,
  ): Promise<GameState | null> {
    const raw: unknown = await tx
      .store(ObjectStoreName.GAME_STATE)
      .get(GameStateRecordKey.ACTIVE);
    return validateGameStateRecord(raw);
  }

  /** Validates and writes a playable `GameState` inside an existing tx. */
  async saveInTransaction(
    tx: DatabaseTransaction,
    state: GameState,
  ): Promise<void> {
    const record = toGameStateRecord(state);
    await tx
      .store(ObjectStoreName.GAME_STATE)
      .put(record, GameStateRecordKey.ACTIVE);
  }

  /** Deletes the active run inside an existing transaction. */
  async deleteInTransaction(tx: DatabaseTransaction): Promise<void> {
    await tx
      .store(ObjectStoreName.GAME_STATE)
      .delete(GameStateRecordKey.ACTIVE);
  }

  /** Loads and validates the active run in a read-only transaction. */
  findActive(): Promise<GameState | null> {
    return this.db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_ONLY,
      },
      (tx) => this.findActiveInTransaction(tx),
    );
  }

  /** Reports whether a valid resumable active run exists (even at score 0). */
  async hasActive(): Promise<boolean> {
    return (await this.findActive()) !== null;
  }

  /** Validates and persists a playable `GameState` in a read-write tx. */
  async save(state: GameState): Promise<void> {
    this.assertPlayable(state);
    await this.db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) => this.saveInTransaction(tx, state),
    );
  }

  /** Deletes any persisted active run in a read-write transaction. */
  delete(): Promise<void> {
    return this.db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) => this.deleteInTransaction(tx),
    );
  }
}

/** Creates a `GameStateRepository` over any `Database` implementation. */
export function createGameStateRepository(db: Database): GameStateRepository {
  return new DatabaseGameStateRepository(db);
}
