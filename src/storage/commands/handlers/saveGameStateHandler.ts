/**
 * Command handler for `SaveGameStateCommand`
 * (`src/storage/commands/handlers/`).
 */
import { GameStatus, isGameOver } from 'src/game';
import { DbTransactionMode, ObjectStoreName } from 'src/storage/db';

import type { CommandHandler, SaveGameStateCommand } from '../types';
import type { CommandHandlersDeps } from './types';

type SaveGameStateContract = CommandHandler<SaveGameStateCommand>;
type SaveGameStateDeps = Pick<CommandHandlersDeps, 'db' | 'gameStateRepo'>;

/** Resolves the persisted runId token for a non-terminal save command. */
function resolveNextRunId(command: SaveGameStateCommand): string | undefined {
  if (command.expectedRunId !== undefined) {
    return command.runId ?? command.expectedRunId ?? undefined;
  }
  return command.runId;
}

/** Handles `SaveGameStateCommand`: saves PLAYING or clears GAME_OVER. */
export class SaveGameStateHandler implements SaveGameStateContract {
  private readonly deps: SaveGameStateDeps;

  /** Creates a handler bound to Database and GameStateRepository. */
  constructor(deps: SaveGameStateDeps) {
    this.deps = deps;
  }

  /** Persists a PLAYING state or clears GAME_OVER, stamping tutorial dismissed. */
  async handle(command: SaveGameStateCommand): Promise<void> {
    const isTerminal =
      command.state.status === GameStatus.GAME_OVER ||
      isGameOver(command.state);
    const nextRunId = resolveNextRunId(command);
    if (!isTerminal) {
      this.deps.gameStateRepo.assertPlayable(command.state, nextRunId);
    }

    await this.deps.db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        if (command.expectedRunId !== undefined) {
          await this.deps.gameStateRepo.assertActiveRunInTransaction(
            tx,
            command.expectedRunId,
          );
        }
        if (isTerminal) {
          await this.deps.gameStateRepo.deleteInTransaction(tx);
        } else {
          await this.deps.gameStateRepo.saveInTransaction(
            tx,
            command.state,
            nextRunId,
          );
        }
        await this.deps.gameStateRepo.dismissTutorialInTransaction(tx);
      },
    );
  }
}
