/**
 * Read-only query handler for `HasSavedGameQuery`
 * (`src/storage/queries/handlers/`).
 */
import type { GameStateRepository } from 'src/storage/gameState';

import type { HasSavedGameQuery, QueryHandler } from '../types';

/** Handles `HasSavedGameQuery`: reports whether a valid saved run exists. */
export class HasSavedGameHandler implements QueryHandler<HasSavedGameQuery> {
  private readonly gameStateRepo: GameStateRepository;

  /** Creates a handler bound to GameStateRepository. */
  constructor(gameStateRepo: GameStateRepository) {
    this.gameStateRepo = gameStateRepo;
  }

  /** Checks whether a resumable saved game state exists (even at score 0). */
  handle(): Promise<boolean> {
    return this.gameStateRepo.hasActive();
  }
}
