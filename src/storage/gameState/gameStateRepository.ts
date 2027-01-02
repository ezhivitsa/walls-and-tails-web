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
  type ReadOnlyDatabaseTransaction,
} from '../db';
import { GameStateRecordKey } from '../types';
import {
  type GameStateRecord,
  type SavedGameRun,
  toGameStateRecord,
  validateGameStateRun,
} from './gameStateValidator';
import {
  assertTutorialDismissedFlag,
  createTutorialDismissalRecord,
  validateTutorialDismissed,
} from './tutorialValidator';

const PREPARED_GAME_STATE_BRAND: unique symbol = Symbol('PreparedGameState');

/**
 * Opaque handle wrapping a `GameState` (and optional `runId`) already
 * validated by `GameStateRepository.preparePlayable()` for single-pass
 * persistence via `savePreparedInTransaction()`.
 */
export interface PreparedGameState {
  readonly [PREPARED_GAME_STATE_BRAND]: true;
}

const PREPARED_RECORDS = new WeakMap<PreparedGameState, GameStateRecord>();

/** Wraps a validated `GameStateRecord` in an opaque `PreparedGameState`. */
function createPreparedGameState(record: GameStateRecord): PreparedGameState {
  const token = Object.freeze({
    [PREPARED_GAME_STATE_BRAND]: true as const,
  });
  PREPARED_RECORDS.set(token, record);
  return token;
}

/** Unwraps a repository-issued `PreparedGameState` or throws `RangeError`. */
function unwrapPreparedGameState(prepared: PreparedGameState): GameStateRecord {
  if (typeof prepared !== 'object' || prepared === null) {
    throw new RangeError('Expected a PreparedGameState from preparePlayable');
  }
  const record = PREPARED_RECORDS.get(prepared);
  if (record === undefined) {
    throw new RangeError('Expected a PreparedGameState from preparePlayable');
  }
  return record;
}

/** Thrown when a stale tab tries to update/finish a replaced or deleted run. */
export class RunConflictError extends Error {
  /** Creates a RunConflictError indicating the active run identity changed. */
  constructor(message = 'Active saved run was replaced or cleared.') {
    super(message);
    this.name = 'RunConflictError';
  }
}

/** Options for conditionally saving a playable `GameState` for an owned run. */
export interface SaveForRunOptions {
  readonly state: GameState;
  readonly expectedRunId: string | null;
  readonly runId?: string;
}

/** Repository contract for managing the active resumable `GameState`. */
export interface GameStateRepository {
  /**
   * Validates that `state` is a playable `PLAYING` state and any provided
   * `runId` is non-empty (throws `RangeError`), returning an opaque handle
   * for single-pass persistence via `savePreparedInTransaction()`.
   */
  preparePlayable(state: GameState, runId?: string): PreparedGameState;
  /**
   * Validates that `state` is a playable `PLAYING` state and any provided
   * `runId` is non-empty (throws `RangeError`).
   */
  assertPlayable(state: GameState, runId?: string): void;
  /** Returns the validated active run, or `null` if absent or corrupt. */
  findActive(): Promise<GameState | null>;
  /** Returns the validated active run and its `runId`, or `null`. */
  findActiveRun(): Promise<SavedGameRun | null>;
  /** Reports whether a valid resumable active run exists (even at score 0). */
  hasActive(): Promise<boolean>;
  /** Reports whether the tutorial dismissal flag is strictly persisted true. */
  isTutorialDismissed(): Promise<boolean>;
  /**
   * Reports in one read-only transaction whether tutorial auto-launch is
   * bypassed by a valid dismissal flag or a valid active saved run.
   */
  hasTutorialBypass(): Promise<boolean>;
  /** Validates and persists or clears the tutorial dismissal flag. */
  setTutorialDismissed(dismissed: boolean): Promise<void>;
  /** Validates and persists a playable `GameState` with optional `runId`. */
  save(state: GameState, runId?: string): Promise<void>;
  /** Saves only if the persisted active run matches `expectedRunId`. */
  saveForRun(options: SaveForRunOptions): Promise<void>;
  /** Deletes any persisted active run. */
  delete(): Promise<void>;
  /** Deletes only if the persisted active run matches `expectedRunId`. */
  deleteForRun(expectedRunId: string | null): Promise<void>;
  /** Reads and validates the active run inside an existing transaction. */
  findActiveInTransaction(
    tx: ReadOnlyDatabaseTransaction,
  ): Promise<GameState | null>;
  /** Reads and validates the active run + `runId` inside an existing tx. */
  findActiveRunInTransaction(
    tx: ReadOnlyDatabaseTransaction,
  ): Promise<SavedGameRun | null>;
  /** Reports inside `tx` whether dismissal or active run bypasses tutorial. */
  hasTutorialBypassInTransaction(
    tx: ReadOnlyDatabaseTransaction,
  ): Promise<boolean>;
  /** Verifies the active run inside `tx` matches `expectedRunId`, or throws. */
  assertActiveRunInTransaction(
    tx: DatabaseTransaction,
    expectedRunId: string | null,
  ): Promise<SavedGameRun>;
  /** Persists `{ version: 1, dismissed: true }` in `tx` unless already set. */
  dismissTutorialInTransaction(tx: DatabaseTransaction): Promise<void>;
  /** Writes a pre-validated `PreparedGameState` inside an existing tx. */
  savePreparedInTransaction(
    tx: DatabaseTransaction,
    prepared: PreparedGameState,
  ): Promise<void>;
  /** Validates and writes a playable `GameState` inside an existing tx. */
  saveInTransaction(
    tx: DatabaseTransaction,
    state: GameState,
    runId?: string,
  ): Promise<void>;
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

  /**
   * Validates that `state` is a playable `PLAYING` state and any provided
   * `runId` is non-empty (throws `RangeError`), returning an opaque handle
   * for single-pass persistence via `savePreparedInTransaction()`.
   */
  preparePlayable(state: GameState, runId?: string): PreparedGameState {
    return createPreparedGameState(toGameStateRecord(state, runId));
  }

  /**
   * Validates that `state` is a playable `PLAYING` state and any provided
   * `runId` is non-empty (throws `RangeError`).
   */
  assertPlayable(state: GameState, runId?: string): void {
    toGameStateRecord(state, runId);
  }

  /** Reads and validates the active run + `runId` inside an existing tx. */
  async findActiveRunInTransaction(
    tx: ReadOnlyDatabaseTransaction,
  ): Promise<SavedGameRun | null> {
    const raw: unknown = await tx
      .store(ObjectStoreName.GAME_STATE)
      .get(GameStateRecordKey.ACTIVE);
    return validateGameStateRun(raw);
  }

  /** Reads and validates the active run inside an existing transaction. */
  async findActiveInTransaction(
    tx: ReadOnlyDatabaseTransaction,
  ): Promise<GameState | null> {
    return (await this.findActiveRunInTransaction(tx))?.state ?? null;
  }

  /** Reports inside `tx` whether dismissal or active run bypasses tutorial. */
  async hasTutorialBypassInTransaction(
    tx: ReadOnlyDatabaseTransaction,
  ): Promise<boolean> {
    if (await this.isTutorialDismissedInTransaction(tx)) {
      return true;
    }
    return (await this.findActiveRunInTransaction(tx)) !== null;
  }

  /** Verifies the active run inside `tx` matches `expectedRunId`, or throws. */
  async assertActiveRunInTransaction(
    tx: DatabaseTransaction,
    expectedRunId: string | null,
  ): Promise<SavedGameRun> {
    const current = await this.findActiveRunInTransaction(tx);
    if (current === null || current.runId !== expectedRunId) {
      throw new RunConflictError();
    }
    return current;
  }

  /** Persists `{ version: 1, dismissed: true }` in `tx` unless already set. */
  async dismissTutorialInTransaction(tx: DatabaseTransaction): Promise<void> {
    if (await this.isTutorialDismissedInTransaction(tx)) {
      return;
    }
    await tx
      .store(ObjectStoreName.GAME_STATE)
      .put(createTutorialDismissalRecord(), GameStateRecordKey.TUTORIAL);
  }

  /** Writes a pre-validated `PreparedGameState` inside an existing tx. */
  async savePreparedInTransaction(
    tx: DatabaseTransaction,
    prepared: PreparedGameState,
  ): Promise<void> {
    const record = unwrapPreparedGameState(prepared);
    await tx
      .store(ObjectStoreName.GAME_STATE)
      .put(record, GameStateRecordKey.ACTIVE);
  }

  /** Validates and writes a playable `GameState` inside an existing tx. */
  async saveInTransaction(
    tx: DatabaseTransaction,
    state: GameState,
    runId?: string,
  ): Promise<void> {
    const prepared = this.preparePlayable(state, runId);
    await this.savePreparedInTransaction(tx, prepared);
  }

  /** Deletes the active run inside an existing transaction. */
  async deleteInTransaction(tx: DatabaseTransaction): Promise<void> {
    await tx
      .store(ObjectStoreName.GAME_STATE)
      .delete(GameStateRecordKey.ACTIVE);
  }

  /** Loads and validates the active run + `runId` in a read-only tx. */
  findActiveRun(): Promise<SavedGameRun | null> {
    return this.db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_ONLY,
      },
      (tx) => this.findActiveRunInTransaction(tx),
    );
  }

  /** Loads and validates the active run in a read-only transaction. */
  async findActive(): Promise<GameState | null> {
    return (await this.findActiveRun())?.state ?? null;
  }

  /** Reports whether a valid resumable active run exists (even at score 0). */
  async hasActive(): Promise<boolean> {
    return (await this.findActiveRun()) !== null;
  }

  /** Reports whether the tutorial dismissal flag is strictly persisted true. */
  isTutorialDismissed(): Promise<boolean> {
    return this.db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_ONLY,
      },
      (tx) => this.isTutorialDismissedInTransaction(tx),
    );
  }

  /**
   * Reports in one read-only transaction whether tutorial auto-launch is
   * bypassed by a valid dismissal flag or a valid active saved run.
   */
  hasTutorialBypass(): Promise<boolean> {
    return this.db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_ONLY,
      },
      (tx) => this.hasTutorialBypassInTransaction(tx),
    );
  }

  /** Validates and persists or clears the tutorial dismissal flag. */
  async setTutorialDismissed(dismissed: boolean): Promise<void> {
    const validFlag = assertTutorialDismissedFlag(dismissed);
    await this.db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        if (validFlag) {
          await this.dismissTutorialInTransaction(tx);
          return;
        }
        await tx
          .store(ObjectStoreName.GAME_STATE)
          .delete(GameStateRecordKey.TUTORIAL);
      },
    );
  }

  /** Validates once upfront and persists a playable `GameState` in a tx. */
  async save(state: GameState, runId?: string): Promise<void> {
    const prepared = this.preparePlayable(state, runId);
    await this.db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) => this.savePreparedInTransaction(tx, prepared),
    );
  }

  /** Saves only if the persisted active run matches `expectedRunId`. */
  async saveForRun(options: SaveForRunOptions): Promise<void> {
    const prepared = this.preparePlayable(options.state, options.runId);
    await this.db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        await this.assertActiveRunInTransaction(tx, options.expectedRunId);
        await this.savePreparedInTransaction(tx, prepared);
      },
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

  /** Deletes only if the persisted active run matches `expectedRunId`. */
  deleteForRun(expectedRunId: string | null): Promise<void> {
    return this.db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        await this.assertActiveRunInTransaction(tx, expectedRunId);
        await this.deleteInTransaction(tx);
      },
    );
  }

  /** Reads and validates tutorial dismissal inside an existing transaction. */
  private async isTutorialDismissedInTransaction(
    tx: ReadOnlyDatabaseTransaction,
  ): Promise<boolean> {
    const raw: unknown = await tx
      .store(ObjectStoreName.GAME_STATE)
      .get(GameStateRecordKey.TUTORIAL);
    return validateTutorialDismissed(raw);
  }
}

/** Creates a `GameStateRepository` over any `Database` implementation. */
export function createGameStateRepository(db: Database): GameStateRepository {
  return new DatabaseGameStateRepository(db);
}
