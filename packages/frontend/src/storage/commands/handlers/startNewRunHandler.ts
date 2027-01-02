/**
 * Command handler for `StartNewRunCommand` (`src/storage/commands/handlers/`).
 */
import {
  ALL_OBJECT_STORES,
  type DatabaseTransaction,
  DbTransactionMode,
} from 'src/storage/db';
import { RunConflictError } from 'src/storage/gameState';

import type { CommandHandler, StartNewRunCommand } from '../types';
import type { CommandHandlersDeps } from './types';

/** Validates `archiveScoreOverride` preconditions before opening a tx. */
function assertArchiveScoreOverride(command: StartNewRunCommand): void {
  const override = command.archiveScoreOverride;
  if (override === undefined) {
    return;
  }
  if (command.expectedRunId === undefined || command.allowEmptyActiveSlot) {
    throw new RangeError(
      'archiveScoreOverride requires a strict expectedRunId precondition',
    );
  }
  if (!Number.isSafeInteger(override) || override < 0) {
    throw new RangeError(
      'archiveScoreOverride must be a non-negative safe integer',
    );
  }
}

/** Validates mutually exclusive CAS options before opening a transaction. */
function assertStartNewRunOptions(command: StartNewRunCommand): void {
  if (command.requireEmptyActiveSlot && command.expectedRunId !== undefined) {
    throw new RangeError(
      'requireEmptyActiveSlot cannot be combined with expectedRunId',
    );
  }
  if (command.allowEmptyActiveSlot && command.expectedRunId === undefined) {
    throw new RangeError('allowEmptyActiveSlot requires expectedRunId');
  }
  assertArchiveScoreOverride(command);
}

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
   * Validates nextState, runId, and CAS options up front, then atomically
   * verifies any active-slot precondition, archives the outgoing run score,
   * saves nextState, and stamps tutorial dismissed.
   */
  async handle(command: StartNewRunCommand): Promise<void> {
    assertStartNewRunOptions(command);
    const prepared = this.deps.gameStateRepo.preparePlayable(
      command.nextState,
      command.runId,
    );
    await this.deps.db.transaction(
      { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_WRITE },
      async (tx) => {
        const archiveScore = await this.resolveArchiveScoreInTransaction(
          tx,
          command,
        );
        await this.deps.gameStateRepo.savePreparedInTransaction(tx, prepared);
        await this.deps.gameStateRepo.dismissTutorialInTransaction(tx);
        await this.deps.leaderboardRepo.recordScoreInTransaction(
          tx,
          archiveScore,
        );
      },
    );
  }

  /** Enforces active-slot CAS checks and returns the score to archive. */
  private async resolveArchiveScoreInTransaction(
    tx: DatabaseTransaction,
    command: StartNewRunCommand,
  ): Promise<number> {
    if (command.expectedRunId !== undefined) {
      return this.resolveExpectedRunArchiveScore(
        tx,
        command.expectedRunId,
        command,
      );
    }
    const saved = await this.deps.gameStateRepo.findActiveInTransaction(tx);
    if (command.requireEmptyActiveSlot && saved !== null) {
      throw new RunConflictError();
    }
    return saved?.score ?? 0;
  }

  /** Verifies an `expectedRunId` slot precondition and computes its score. */
  private async resolveExpectedRunArchiveScore(
    tx: DatabaseTransaction,
    expectedRunId: string | null,
    command: StartNewRunCommand,
  ): Promise<number> {
    if (command.allowEmptyActiveSlot) {
      const current =
        await this.deps.gameStateRepo.findActiveRunInTransaction(tx);
      if (current !== null && current.runId !== expectedRunId) {
        throw new RunConflictError();
      }
      return current?.state.score ?? 0;
    }
    const current = await this.deps.gameStateRepo.assertActiveRunInTransaction(
      tx,
      expectedRunId,
    );
    return command.archiveScoreOverride !== undefined
      ? Math.max(current.state.score, command.archiveScoreOverride)
      : current.state.score;
  }
}
