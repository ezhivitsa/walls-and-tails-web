/**
 * Command handler for `SaveGameStateCommand`
 * (`src/storage/commands/handlers/`).
 */
import { GameStatus, isGameOver } from 'src/game';
import type { GameStateRepository } from 'src/storage/gameState';

import type { CommandHandler, SaveGameStateCommand } from '../types';

type SaveGameStateContract = CommandHandler<SaveGameStateCommand>;

/** Handles `SaveGameStateCommand`: saves PLAYING state or clears GAME_OVER. */
export class SaveGameStateHandler implements SaveGameStateContract {
  private readonly gameStateRepo: GameStateRepository;

  /** Creates a handler bound to GameStateRepository. */
  constructor(gameStateRepo: GameStateRepository) {
    this.gameStateRepo = gameStateRepo;
  }

  /** Persists a valid PLAYING state, or clears saved state on GAME_OVER. */
  async handle(command: SaveGameStateCommand): Promise<void> {
    const isTerminal =
      command.state.status === GameStatus.GAME_OVER ||
      isGameOver(command.state);
    if (command.expectedRunId !== undefined) {
      await this.handleGuarded(command, isTerminal);
      return;
    }
    if (isTerminal) {
      await this.gameStateRepo.delete();
      return;
    }
    await this.gameStateRepo.save(command.state, command.runId);
  }

  /** Applies save or delete only if the stored run matches expectedRunId. */
  private async handleGuarded(
    command: SaveGameStateCommand,
    isTerminal: boolean,
  ): Promise<void> {
    const expectedRunId = command.expectedRunId ?? null;
    if (isTerminal) {
      await this.gameStateRepo.deleteForRun(expectedRunId);
      return;
    }
    await this.gameStateRepo.saveForRun({
      state: command.state,
      expectedRunId,
      runId: command.runId ?? expectedRunId ?? undefined,
    });
  }
}
