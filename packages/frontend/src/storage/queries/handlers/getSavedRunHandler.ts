/**
 * Read-only query handler for `GetSavedRunQuery`
 * (`src/storage/queries/handlers/`).
 */
import type { GameStateRepository, SavedGameRun } from 'src/storage/gameState';

import type { GetSavedRunQuery, QueryHandler } from '../types';

type GetSavedRunContract = QueryHandler<GetSavedRunQuery>;

/** Handles `GetSavedRunQuery`: returns the active run with its runId. */
export class GetSavedRunHandler implements GetSavedRunContract {
  private readonly gameStateRepo: GameStateRepository;

  /** Creates a read-only handler bound to GameStateRepository. */
  constructor(gameStateRepo: GameStateRepository) {
    this.gameStateRepo = gameStateRepo;
  }

  /** Returns the validated active run + runId, or `null`. */
  handle(): Promise<SavedGameRun | null> {
    return this.gameStateRepo.findActiveRun();
  }
}
