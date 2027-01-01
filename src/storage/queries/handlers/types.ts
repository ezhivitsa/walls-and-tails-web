/**
 * Shared dependency contract for read-only persistence query handlers
 * (`src/storage/queries/handlers/`).
 */
import type { GameStateRepository } from 'src/storage/gameState';
import type { LeaderboardRepository } from 'src/storage/leaderboard';
import type { ReadOnlyDatabase } from 'src/storage/types';

/** Dependencies required by multi-repository game/leaderboard query handlers. */
export interface QueryHandlersDeps {
  readonly readOnlyDb: ReadOnlyDatabase;
  readonly gameStateRepo: GameStateRepository;
  readonly leaderboardRepo: LeaderboardRepository;
}
