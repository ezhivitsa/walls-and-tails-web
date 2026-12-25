/**
 * Read-only query handler for `ShouldShowTutorialQuery`
 * (`src/storage/queries/handlers/`).
 */
import type { QueryHandler, ShouldShowTutorialQuery } from '../types';
import type { QueryHandlersDeps } from './types';

type ShouldShowTutorialContract = QueryHandler<ShouldShowTutorialQuery>;

/** Handles `ShouldShowTutorialQuery`: applies first-run eligibility rules. */
export class ShouldShowTutorialHandler implements ShouldShowTutorialContract {
  private readonly deps: QueryHandlersDeps;

  /** Creates a handler bound to GameStateRepository and LeaderboardRepository. */
  constructor(deps: QueryHandlersDeps) {
    this.deps = deps;
  }

  /**
   * Returns `true` only when the player has not dismissed the tutorial, has no
   * valid active saved run, and has zero leaderboard entries.
   */
  async handle(): Promise<boolean> {
    const { tutorialDismissed, hasActiveRun } =
      await this.deps.gameStateRepo.getTutorialSnapshot();
    if (tutorialDismissed || hasActiveRun) {
      return false;
    }
    const entries = await this.deps.leaderboardRepo.findTop();
    return entries.length === 0;
  }
}
