/**
 * Command handler for `StartNewRunCommand` (`src/storage/commands/handlers/`).
 */
import { ALL_OBJECT_STORES, DbTransactionMode } from 'src/storage/db';

import type { CommandHandler, StartNewRunCommand } from '../types';
import type { CommandHandlersDeps } from './types';

/**
 * Handles `StartNewRunCommand`: validates nextState, archives old run, saves
 * the new run, and stamps tutorial dismissed atomically.
 */
export class StartNewRunHandler implements CommandHandler<StartNewRunCommand> {
  private readonly deps: CommandHandlersDeps;

  /** Creates a handler with database and repository dependencies. */
  constructor(deps: CommandHandlersDeps) {
    this.deps = deps;
  }

  /**
   * Validates nextState and runId up front, then atomically archives old run,
   * saves nextState, and stamps tutorial dismissed.
   */
  async handle(command: StartNewRunCommand): Promise<void> {
    this.deps.gameStateRepo.assertPlayable(command.nextState, command.runId);
    await this.deps.db.transaction(
      { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_WRITE },
      async (tx) => {
        const saved = await this.deps.gameStateRepo.findActiveInTransaction(tx);
        await this.deps.gameStateRepo.saveInTransaction(
          tx,
          command.nextState,
          command.runId,
        );
        await this.deps.gameStateRepo.dismissTutorialInTransaction(tx);
        await this.deps.leaderboardRepo.recordScoreInTransaction(
          tx,
          saved?.score ?? 0,
        );
      },
    );
  }
}
