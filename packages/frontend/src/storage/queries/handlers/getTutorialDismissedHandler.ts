/**
 * Read-only query handler for `GetTutorialDismissedQuery`
 * (`src/storage/queries/handlers/`).
 */
import type { GameStateRepository } from 'src/storage/gameState';

import type { GetTutorialDismissedQuery, QueryHandler } from '../types';

type QueryContract = QueryHandler<GetTutorialDismissedQuery>;

/** Handles `GetTutorialDismissedQuery`: reads the tutorial dismissal flag. */
export class GetTutorialDismissedHandler implements QueryContract {
  private readonly gameStateRepo: GameStateRepository;

  /** Creates a handler bound to GameStateRepository. */
  constructor(gameStateRepo: GameStateRepository) {
    this.gameStateRepo = gameStateRepo;
  }

  /** Returns `true` only when a valid v1 dismissed tutorial record exists. */
  handle(): Promise<boolean> {
    return this.gameStateRepo.isTutorialDismissed();
  }
}
