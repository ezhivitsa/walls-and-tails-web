/**
 * Command handler for `RecordScoreCommand` (`src/storage/commands/handlers/`).
 */
import type { LeaderboardRepository } from 'src/storage/leaderboard';

import type { CommandHandler, RecordScoreCommand } from '../types';

/** Handles `RecordScoreCommand`: inserts a positive score into Top 10. */
export class RecordScoreHandler implements CommandHandler<RecordScoreCommand> {
  private readonly leaderboardRepo: LeaderboardRepository;

  /** Creates a handler bound to LeaderboardRepository. */
  constructor(leaderboardRepo: LeaderboardRepository) {
    this.leaderboardRepo = leaderboardRepo;
  }

  /** Records a non-negative score (no-op for 0; throws RangeError if bad). */
  handle(command: RecordScoreCommand): Promise<void> {
    return this.leaderboardRepo.recordScore(command.score);
  }
}
