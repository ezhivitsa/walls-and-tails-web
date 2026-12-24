/**
 * Pure Main Menu state projection helpers (`src/ui/formatting/`).
 *
 * Matches Unity's `LoadGameButtonComponent.cs`: `Continue Game` is enabled
 * whenever a saved `PLAYING` run has active steps (`steps.length > 0`), even
 * when `score === 0`, and disabled otherwise.
 */
import { type GameState, GameStatus } from 'src/game';

/** Reports whether the Main Menu `Continue Game` action should be enabled. */
export function canContinueSavedGame(savedGame: GameState | null): boolean {
  return (
    savedGame !== null &&
    savedGame.status === GameStatus.PLAYING &&
    savedGame.steps.length > 0
  );
}
