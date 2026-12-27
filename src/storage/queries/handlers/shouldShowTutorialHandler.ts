/**
 * Read-only query handler for `ShouldShowTutorialQuery`
 * (`src/storage/queries/handlers/`).
 */
import { ALL_OBJECT_STORES } from 'src/storage/types';

import type { QueryHandler, ShouldShowTutorialQuery } from '../types';
import type { QueryHandlersDeps } from './types';

type ShouldShowTutorialContract = QueryHandler<ShouldShowTutorialQuery>;

/** Handles `ShouldShowTutorialQuery`: applies first-run eligibility rules. */
export class ShouldShowTutorialHandler implements ShouldShowTutorialContract {
  private readonly deps: QueryHandlersDeps;

  /** Creates a handler bound to read-only DB and domain repositories. */
  constructor(deps: QueryHandlersDeps) {
    this.deps = deps;
  }

  /**
   * Returns `true` only when the player has not dismissed the tutorial, has no
   * valid active saved run, and has zero leaderboard entries, checked inside
   * one atomic read-only transaction across all object stores.
   */
  handle(): Promise<boolean> {
    return this.deps.readOnlyDb.readTransaction(
      ALL_OBJECT_STORES,
      async (tx) => {
        if (await this.deps.gameStateRepo.hasTutorialBypassInTransaction(tx)) {
          return false;
        }
        const entries =
          await this.deps.leaderboardRepo.findTopInTransaction(tx);
        return entries.length === 0;
      },
    );
  }
}
