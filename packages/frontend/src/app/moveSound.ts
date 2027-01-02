/**
 * Shared storage-blind mapping from pure `MoveOutcome` values to `SoundPlayer`
 * playback calls (`src/app/moveSound.ts`).
 *
 * Used by both `createPlaySoundListener` and `TutorialSessionController` so
 * tutorial moves emit the exact same synthesized Web Audio cues as live play.
 */
import {
  type MovedMoveOutcome,
  type MoveOutcome,
  MoveOutcomeStatus,
  MoveTransitionKind,
  type Target,
} from '@walls-and-tails/shared/game';

import { type SoundEvent, SoundEventType, type SoundPlayer } from '../audio';

/** Maps an accepted `MovedMoveOutcome` into its primary transition SFX cue. */
function toTransitionSoundEvent(
  outcome: MovedMoveOutcome<Target | null>,
): SoundEvent {
  switch (outcome.kind) {
    case MoveTransitionKind.STEP:
      return { type: SoundEventType.STEP, wrapped: outcome.wrapped };
    case MoveTransitionKind.CAPTURE:
      return {
        type: SoundEventType.CAPTURE,
        addedWallCount: outcome.addedWalls.length,
        removedWallCount: outcome.removedWalls.length,
      };
    case MoveTransitionKind.ZERO_STEP_RESET:
      return { type: SoundEventType.ZERO_STEP_RESET };
    default: {
      const unexpected: never = outcome;
      throw new RangeError(
        `Unexpected move transition kind: ${String(unexpected)}`,
      );
    }
  }
}

/**
 * Plays the synthesized SFX sequence for a single `MoveOutcome`:
 * - `IGNORED`: silent no-op.
 * - `BLOCKED`: muted blocked thud.
 * - `MOVED`: transition cue (`STEP`, `CAPTURE`, or `ZERO_STEP_RESET`),
 *   followed by `GAME_OVER` when `outcome.becameGameOver` is `true`.
 */
export function playMoveOutcomeSounds(
  soundPlayer: SoundPlayer,
  outcome: MoveOutcome<Target | null>,
): void {
  switch (outcome.status) {
    case MoveOutcomeStatus.IGNORED:
      return;
    case MoveOutcomeStatus.BLOCKED:
      soundPlayer.play({ type: SoundEventType.BLOCKED });
      return;
    case MoveOutcomeStatus.MOVED:
      soundPlayer.play(toTransitionSoundEvent(outcome));
      if (outcome.becameGameOver) {
        soundPlayer.play({ type: SoundEventType.GAME_OVER });
      }
      return;
    default: {
      const unexpected: never = outcome;
      throw new RangeError(
        `Unexpected move outcome status: ${String(unexpected)}`,
      );
    }
  }
}

/** Internal helpers exported solely for unit tests. */
export const TEST_ONLY = { toTransitionSoundEvent };
