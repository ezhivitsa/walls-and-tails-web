/**
 * Narrow barrel for the Top-10 leaderboard repository and ranking rules
 * (`src/storage/leaderboard/`).
 */
export {
  createLeaderboardRepository,
  DatabaseLeaderboardRepository,
  type LeaderboardRepository,
} from './leaderboardRepository';
export {
  insertLeaderboardScore,
  type LeaderboardRecord,
  toLeaderboardRecords,
  validateLeaderboardRecords,
} from './leaderboardRules';
