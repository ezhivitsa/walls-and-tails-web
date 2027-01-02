/**
 * CQRS persistence composition root for Walls and Tails (`src/storage/`).
 *
 * Wires the unified `Database` (`IndexedDB -> localStorage -> Memory`),
 * domain Repositories (`GameStateRepository`, `LeaderboardRepository`,
 * `PreferencesRepository`), write-side `CommandBus`, and read-side `QueryBus`
 * into one `GameStorage` handle. Callers trigger state mutations via
 * `commandBus.dispatch(...)` and read state via `queryBus.execute(...)`.
 */
import { type CommandBus, createStorageCommandBus } from './commands';
import { createDatabase, DbTransactionMode } from './db';
import { createGameStateRepository } from './gameState';
import { createLeaderboardRepository } from './leaderboard';
import { createPreferencesRepository } from './preferences';
import { createStorageQueryBus, type QueryBus } from './queries';
import type { GameStorageOptions, ReadOnlyDatabase } from './types';

/** CQRS storage container exposing separate write and read buses. */
export interface GameStorage {
  /** Write-side bus handling state-mutating commands (`Promise<void>`). */
  readonly commandBus: CommandBus;
  /** Read-side bus executing side-effect-free queries. */
  readonly queryBus: QueryBus;
  /** Releases any open underlying database connection handle. */
  close(): void;
}

/**
 * Creates a CQRS `GameStorage` exposing `commandBus` (writes) and `queryBus`
 * (reads) backed by the unified `Database` (`IndexedDB -> localStorage ->
 * Memory`) and domain Repositories.
 */
export function createGameStorage(
  options: GameStorageOptions = {},
): GameStorage {
  const db = options.database ?? createDatabase(options);
  const gameStateRepo = createGameStateRepository(db);
  const leaderboardRepo = createLeaderboardRepository(db);
  const preferencesRepo = createPreferencesRepository(db);

  const readOnlyDb: ReadOnlyDatabase = {
    readTransaction: (stores, work) =>
      db.transaction({ stores, mode: DbTransactionMode.READ_ONLY }, work),
  };

  const commandBus = createStorageCommandBus({
    db,
    gameStateRepo,
    leaderboardRepo,
    preferencesRepo,
  });
  const queryBus = createStorageQueryBus({
    readOnlyDb,
    gameStateRepo,
    leaderboardRepo,
    preferencesRepo,
  });

  return {
    commandBus,
    queryBus,
    close: () => {
      db.close();
    },
  };
}
