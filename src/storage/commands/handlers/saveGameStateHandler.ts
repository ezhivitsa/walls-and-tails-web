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
    if (
      command.state.status === GameStatus.GAME_OVER ||
      isGameOver(command.state)
    ) {
      await this.gameStateRepo.delete();
      return;
    }
    await this.gameStateRepo.save(command.state);
  }
}
