/**
 * Shared dependency contract for read-only persistence query handlers
 * (`src/storage/queries/handlers/`).
 */
import type { GameStateRepository } from 'src/storage/gameState';
import type { LeaderboardRepository } from 'src/storage/leaderboard';
import type { PreferencesRepository } from 'src/storage/preferences';
import type { ReadOnlyDatabase } from 'src/storage/types';

/** Dependencies required to wire all read-only persistence query handlers. */
export interface QueryHandlersDeps {
  readonly readOnlyDb: ReadOnlyDatabase;
  readonly gameStateRepo: GameStateRepository;
  readonly leaderboardRepo: LeaderboardRepository;
  readonly preferencesRepo: PreferencesRepository;
}
