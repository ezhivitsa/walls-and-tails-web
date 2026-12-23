/**
 * Shared dependency contract for read-only persistence query handlers
 * (`src/storage/queries/handlers/`).
 */
import type { GameStateRepository } from 'src/storage/gameState';
import type { LeaderboardRepository } from 'src/storage/leaderboard';

/** Dependencies required to wire all read-only persistence query handlers. */
export interface QueryHandlersDeps {
  readonly gameStateRepo: GameStateRepository;
  readonly leaderboardRepo: LeaderboardRepository;
}
