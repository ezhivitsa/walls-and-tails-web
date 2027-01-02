/**
 * Command handler for `ClearSavedGameCommand`
 * (`src/storage/commands/handlers/`).
 */
import type { GameStateRepository } from 'src/storage/gameState';

import type { ClearSavedGameCommand, CommandHandler } from '../types';

type ClearSavedGameContract = CommandHandler<ClearSavedGameCommand>;

/** Handles `ClearSavedGameCommand`: removes the active saved run. */
export class ClearSavedGameHandler implements ClearSavedGameContract {
  private readonly gameStateRepo: GameStateRepository;

  /** Creates a handler bound to GameStateRepository. */
  constructor(gameStateRepo: GameStateRepository) {
    this.gameStateRepo = gameStateRepo;
  }

  /** Deletes any stored active game state without modifying leaderboard. */
  handle(): Promise<void> {
    return this.gameStateRepo.delete();
  }
}
