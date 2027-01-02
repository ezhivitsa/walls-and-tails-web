/**
 * Command handler for `AbandonSavedGameCommand`
 * (`src/storage/commands/handlers/`).
 */
import { ALL_OBJECT_STORES, DbTransactionMode } from 'src/storage/db';

import type { AbandonSavedGameCommand, CommandHandler } from '../types';
import type { CommandHandlersDeps } from './types';

type AbandonSavedGameContract = CommandHandler<AbandonSavedGameCommand>;

/**
 * Handles `AbandonSavedGameCommand`: clears unfinished run, stamps tutorial
 * dismissed when a valid run existed, and logs its score (> 0).
 */
export class AbandonSavedGameHandler implements AbandonSavedGameContract {
  private readonly deps: CommandHandlersDeps;

  /** Creates a handler with database and repository dependencies. */
  constructor(deps: CommandHandlersDeps) {
    this.deps = deps;
  }

  /**
   * Atomically clears any active run, stamps tutorial dismissed when a valid
   * run existed, and logs its score (> 0) if present.
   */
  async handle(): Promise<void> {
    await this.deps.db.transaction(
      { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_WRITE },
      async (tx) => {
        const saved = await this.deps.gameStateRepo.findActiveInTransaction(tx);
        await this.deps.gameStateRepo.deleteInTransaction(tx);
        if (saved !== null) {
          await this.deps.gameStateRepo.dismissTutorialInTransaction(tx);
        }
        await this.deps.leaderboardRepo.recordScoreInTransaction(
          tx,
          saved?.score ?? 0,
        );
      },
    );
  }
}
