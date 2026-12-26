/**
 * Pure React-free callback spy recorder shared by Redux UI store tests and
 * React component test harnesses (`src/ui/testing/recordingCallbacks.ts`).
 */
import type { GameUiCallbacks } from '../types';

/** Wraps an optional override so every invocation also records `label`. */
function bindCallback(
  calls: string[],
  label: string,
  override?: () => void,
): () => void {
  return () => {
    calls.push(label);
    override?.();
  };
}

/** Creates a callback spy recorder returning calls in invocation order. */
export function createRecordingCallbacks(
  overrides?: Partial<GameUiCallbacks>,
): {
  readonly callbacks: GameUiCallbacks;
  readonly calls: string[];
} {
  const calls: string[] = [];
  const callbacks: GameUiCallbacks = {
    onNewGame: bindCallback(calls, 'new', overrides?.onNewGame),
    onContinueGame: bindCallback(calls, 'continue', overrides?.onContinueGame),
    onOpenLeaderboard: bindCallback(
      calls,
      'leaderboard',
      overrides?.onOpenLeaderboard,
    ),
    onOpenTutorial: bindCallback(
      calls,
      'open-tutorial',
      overrides?.onOpenTutorial,
    ),
    onTutorialProceed: bindCallback(
      calls,
      'tutorial-proceed',
      overrides?.onTutorialProceed,
    ),
    onTutorialSkip: bindCallback(
      calls,
      'tutorial-skip',
      overrides?.onTutorialSkip,
    ),
    onOpenHint: bindCallback(calls, 'open-hint', overrides?.onOpenHint),
    onCloseHint: bindCallback(calls, 'close-hint', overrides?.onCloseHint),
    onReloadGame: bindCallback(calls, 'reload', overrides?.onReloadGame),
    onOpenMenu: bindCallback(calls, 'open-menu', overrides?.onOpenMenu),
    onTryAgain: bindCallback(calls, 'try-again', overrides?.onTryAgain),
    onBackToMenu: bindCallback(calls, 'back-to-menu', overrides?.onBackToMenu),
  };
  return { callbacks, calls };
}
