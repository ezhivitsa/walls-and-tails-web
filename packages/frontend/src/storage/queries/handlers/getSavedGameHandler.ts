/**
 * Read-only query handler for `GetSavedGameQuery`
 * (`src/storage/queries/handlers/`).
 */
import type { GameState } from '@walls-and-tails/shared/game';

import type { GameStateRepository } from 'src/storage/gameState';

import type { GetSavedGameQuery, QueryHandler } from '../types';

/** Handles `GetSavedGameQuery`: returns the validated active run or `null`. */
export class GetSavedGameHandler implements QueryHandler<GetSavedGameQuery> {
  private readonly gameStateRepo: GameStateRepository;

  /** Creates a handler bound to GameStateRepository. */
  constructor(gameStateRepo: GameStateRepository) {
    this.gameStateRepo = gameStateRepo;
  }

  /** Loads and validates the active saved game state. */
  handle(): Promise<GameState | null> {
    return this.gameStateRepo.findActive();
  }
}
