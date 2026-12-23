/**
 * Concrete read-only CQRS query handlers (`src/storage/queries/`).
 *
 * Each handler serves one read use case exclusively through repository read
 * methods and never imports commands or write transactions.
 */
import type { GameState } from 'src/game';

import type { GameStateRepository } from '../gameState';
import type { LeaderboardRepository } from '../leaderboard';
import type { LeaderboardEntry } from '../types';
import { StorageQueryBus } from './queryBus';
import {
  type GetLeaderboardQuery,
  type GetSavedGameQuery,
  type HasSavedGameQuery,
  type QueryBus,
  type QueryHandler,
  QueryType,
} from './types';

/** Dependencies required to wire all read-only persistence query handlers. */
export interface QueryHandlersDeps {
  readonly gameStateRepo: GameStateRepository;
  readonly leaderboardRepo: LeaderboardRepository;
}

/** Handles `GetSavedGameQuery`: returns the validated active run or `null`. */
export class GetSavedGameHandler implements QueryHandler<GetSavedGameQuery> {
  private readonly gameStateRepo: GameStateRepository;

  /** Creates a handler bound to GameStateRepository. */
  constructor(gameStateRepo: GameStateRepository) {
    this.gameStateRepo = gameStateRepo;
  }

  /** Loads and validates the active saved game state. */
  handle(): Promise<GameState | null> {
    return this.gameStateRepo.findActive();
  }
}

/** Handles `HasSavedGameQuery`: reports whether a valid saved run exists. */
export class HasSavedGameHandler implements QueryHandler<HasSavedGameQuery> {
  private readonly gameStateRepo: GameStateRepository;

  /** Creates a handler bound to GameStateRepository. */
  constructor(gameStateRepo: GameStateRepository) {
    this.gameStateRepo = gameStateRepo;
  }

  /** Checks whether a resumable saved game state exists (even at score 0). */
  handle(): Promise<boolean> {
    return this.gameStateRepo.hasActive();
  }
}

type GetLeaderboardContract = QueryHandler<GetLeaderboardQuery>;

/** Handles `GetLeaderboardQuery`: returns up to 10 sorted leaderboard rows. */
export class GetLeaderboardHandler implements GetLeaderboardContract {
  private readonly leaderboardRepo: LeaderboardRepository;

  /** Creates a handler bound to LeaderboardRepository. */
  constructor(leaderboardRepo: LeaderboardRepository) {
    this.leaderboardRepo = leaderboardRepo;
  }

  /** Loads up to 10 validated leaderboard entries sorted descending. */
  handle(): Promise<readonly LeaderboardEntry[]> {
    return this.leaderboardRepo.findTop();
  }
}

/** Creates a `QueryBus` wired with all Walls and Tails query handlers. */
export function createStorageQueryBus(deps: QueryHandlersDeps): QueryBus {
  const bus = new StorageQueryBus();
  bus.register(
    QueryType.GET_SAVED_GAME,
    new GetSavedGameHandler(deps.gameStateRepo),
  );
  bus.register(
    QueryType.HAS_SAVED_GAME,
    new HasSavedGameHandler(deps.gameStateRepo),
  );
  bus.register(
    QueryType.GET_LEADERBOARD,
    new GetLeaderboardHandler(deps.leaderboardRepo),
  );
  return bus;
}
