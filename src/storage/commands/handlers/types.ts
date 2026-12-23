/**
 * Shared dependency contract for multi-repository command handlers
 * (`src/storage/commands/handlers/`).
 */
import type { Database } from 'src/storage/db';
import type { GameStateRepository } from 'src/storage/gameState';
import type { LeaderboardRepository } from 'src/storage/leaderboard';

/** Dependencies required to wire all persistence command handlers. */
export interface CommandHandlersDeps {
  readonly db: Database;
  readonly gameStateRepo: GameStateRepository;
  readonly leaderboardRepo: LeaderboardRepository;
}
