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
  type SavedGameRun,
  toGameStateRecord,
  validateGameStateRun,
} from './gameStateValidator';
import {
  assertTutorialDismissedFlag,
  createTutorialDismissalRecord,
  validateTutorialDismissed,
} from './tutorialValidator';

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

/** Atomic snapshot of tutorial dismissal and active-run presence. */
export interface GameStateTutorialSnapshot {
  readonly tutorialDismissed: boolean;
  readonly hasActiveRun: boolean;
}

/** Repository contract for managing the active resumable `GameState`. */
export interface GameStateRepository {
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
  /** Reads tutorial dismissal and active-run presence in one read-only tx. */
  getTutorialSnapshot(): Promise<GameStateTutorialSnapshot>;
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
  findActiveInTransaction(tx: DatabaseTransaction): Promise<GameState | null>;
  /** Reads and validates the active run + `runId` inside an existing tx. */
  findActiveRunInTransaction(
    tx: DatabaseTransaction,
  ): Promise<SavedGameRun | null>;
  /** Verifies the active run inside `tx` matches `expectedRunId`, or throws. */
  assertActiveRunInTransaction(
    tx: DatabaseTransaction,
    expectedRunId: string | null,
  ): Promise<SavedGameRun>;
  /** Reads and validates tutorial dismissal inside an existing transaction. */
  isTutorialDismissedInTransaction(tx: DatabaseTransaction): Promise<boolean>;
  /** Persists `{ version: 1, dismissed: true }` at `tutorial` inside `tx`. */
  dismissTutorialInTransaction(tx: DatabaseTransaction): Promise<void>;
  /** Persists or clears the tutorial dismissal flag inside `tx`. */
  setTutorialDismissedInTransaction(
    tx: DatabaseTransaction,
    dismissed: boolean,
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
   * `runId` is non-empty (throws `RangeError`).
   */
  assertPlayable(state: GameState, runId?: string): void {
    toGameStateRecord(state, runId);
  }

  /** Reads and validates the active run + `runId` inside an existing tx. */
  async findActiveRunInTransaction(
    tx: DatabaseTransaction,
  ): Promise<SavedGameRun | null> {
    const raw: unknown = await tx
      .store(ObjectStoreName.GAME_STATE)
      .get(GameStateRecordKey.ACTIVE);
    return validateGameStateRun(raw);
  }

  /** Reads and validates the active run inside an existing transaction. */
  async findActiveInTransaction(
    tx: DatabaseTransaction,
  ): Promise<GameState | null> {
    return (await this.findActiveRunInTransaction(tx))?.state ?? null;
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

  /** Reads and validates tutorial dismissal inside an existing transaction. */
  async isTutorialDismissedInTransaction(
    tx: DatabaseTransaction,
  ): Promise<boolean> {
    const raw: unknown = await tx
      .store(ObjectStoreName.GAME_STATE)
      .get(GameStateRecordKey.TUTORIAL);
    return validateTutorialDismissed(raw);
  }

  /** Persists `{ version: 1, dismissed: true }` at `tutorial` inside `tx`. */
  async dismissTutorialInTransaction(tx: DatabaseTransaction): Promise<void> {
    await tx
      .store(ObjectStoreName.GAME_STATE)
      .put(createTutorialDismissalRecord(), GameStateRecordKey.TUTORIAL);
  }

  /** Persists or clears the tutorial dismissal flag inside `tx`. */
  async setTutorialDismissedInTransaction(
    tx: DatabaseTransaction,
    dismissed: boolean,
  ): Promise<void> {
    const validFlag = assertTutorialDismissedFlag(dismissed);
    if (validFlag) {
      await this.dismissTutorialInTransaction(tx);
      return;
    }
    await tx
      .store(ObjectStoreName.GAME_STATE)
      .delete(GameStateRecordKey.TUTORIAL);
  }

  /** Validates and writes a playable `GameState` inside an existing tx. */
  async saveInTransaction(
    tx: DatabaseTransaction,
    state: GameState,
    runId?: string,
  ): Promise<void> {
    const record = toGameStateRecord(state, runId);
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

  /** Reads tutorial dismissal and active-run presence in one read-only tx. */
  getTutorialSnapshot(): Promise<GameStateTutorialSnapshot> {
    return this.db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_ONLY,
      },
      async (tx) => {
        const tutorialDismissed =
          await this.isTutorialDismissedInTransaction(tx);
        const activeRun = await this.findActiveRunInTransaction(tx);
        return { tutorialDismissed, hasActiveRun: activeRun !== null };
      },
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
      (tx) => this.setTutorialDismissedInTransaction(tx, validFlag),
    );
  }

  /** Validates and persists a playable `GameState` in a read-write tx. */
  async save(state: GameState, runId?: string): Promise<void> {
    toGameStateRecord(state, runId);
    await this.db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      (tx) => this.saveInTransaction(tx, state, runId),
    );
  }

  /** Saves only if the persisted active run matches `expectedRunId`. */
  async saveForRun(options: SaveForRunOptions): Promise<void> {
    toGameStateRecord(options.state, options.runId);
    await this.db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        await this.assertActiveRunInTransaction(tx, options.expectedRunId);
        await this.saveInTransaction(tx, options.state, options.runId);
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
}

/** Creates a `GameStateRepository` over any `Database` implementation. */
export function createGameStateRepository(db: Database): GameStateRepository {
  return new DatabaseGameStateRepository(db);
}
