/**
 * Command handler for `RecordGameOverCommand`
 * (`src/storage/commands/handlers/`).
 */
import { GameStatus, isGameOver } from '@walls-and-tails/shared/game';

import { ALL_OBJECT_STORES, DbTransactionMode } from 'src/storage/db';
import { assertNonNegativeSafeScore } from 'src/storage/guards';

import type { CommandHandler, RecordGameOverCommand } from '../types';
import type { CommandHandlersDeps } from './types';

type RecordGameOverContract = CommandHandler<RecordGameOverCommand>;

/**
 * Handles `RecordGameOverCommand`: clears saved run, stamps tutorial
 * dismissed, and logs final score atomically.
 */
export class RecordGameOverHandler implements RecordGameOverContract {
  private readonly deps: CommandHandlersDeps;

  /** Creates a handler with database and repository dependencies. */
  constructor(deps: CommandHandlersDeps) {
    this.deps = deps;
  }

  /**
   * Validates GAME_OVER state and atomically clears active run, stamps
   * tutorial dismissed, and logs final score in one transaction.
   */
  async handle(command: RecordGameOverCommand): Promise<void> {
    const { state } = command;
    if (state.status !== GameStatus.GAME_OVER && !isGameOver(state)) {
      throw new RangeError('Expected a GAME_OVER state for RecordGameOver');
    }
    assertNonNegativeSafeScore(state.score);
    await this.deps.db.transaction(
      { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_WRITE },
      async (tx) => {
        if (command.expectedRunId !== undefined) {
          await this.deps.gameStateRepo.assertActiveRunInTransaction(
            tx,
            command.expectedRunId,
          );
        }
        await this.deps.gameStateRepo.deleteInTransaction(tx);
        await this.deps.gameStateRepo.dismissTutorialInTransaction(tx);
        await this.deps.leaderboardRepo.recordScoreInTransaction(
          tx,
          state.score,
        );
      },
    );
  }
}
