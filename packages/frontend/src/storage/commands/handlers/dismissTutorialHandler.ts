/**
 * Command handler for `DismissTutorialCommand`
 * (`src/storage/commands/handlers/`).
 */
import type { GameStateRepository } from 'src/storage/gameState';

import type { CommandHandler, DismissTutorialCommand } from '../types';

type DismissTutorialContract = CommandHandler<DismissTutorialCommand>;

/** Handles `DismissTutorialCommand`: marks the tutorial dismissed idempotently. */
export class DismissTutorialHandler implements DismissTutorialContract {
  private readonly gameStateRepo: GameStateRepository;

  /** Creates a handler bound to GameStateRepository. */
  constructor(gameStateRepo: GameStateRepository) {
    this.gameStateRepo = gameStateRepo;
  }

  /** Persists `{ version: 1, dismissed: true }` under `game_state.tutorial`. */
  handle(): Promise<void> {
    return this.gameStateRepo.setTutorialDismissed(/* dismissed= */ true);
  }
}
