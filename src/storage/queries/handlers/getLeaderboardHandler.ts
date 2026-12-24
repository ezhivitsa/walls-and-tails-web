/**
 * Read-only query handler for `GetLeaderboardQuery`
 * (`src/storage/queries/handlers/`).
 */
import type { LeaderboardRepository } from 'src/storage/leaderboard';
import type { LeaderboardEntry } from 'src/storage/types';

import type { GetLeaderboardQuery, QueryHandler } from '../types';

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
