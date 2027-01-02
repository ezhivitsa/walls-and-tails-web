/**
 * Pure React-free callback spy recorder shared by UI context tests and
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
  overrides: Partial<GameUiCallbacks> = {},
): {
  readonly callbacks: GameUiCallbacks;
  readonly calls: string[];
} {
  const calls: string[] = [];
  const bind = (label: string, override?: () => void) =>
    bindCallback(calls, label, override);
  const callbacks: GameUiCallbacks = {
    onNewGame: bind('new', overrides.onNewGame),
    onContinueGame: bind('continue', overrides.onContinueGame),
    onOpenLeaderboard: bind('leaderboard', overrides.onOpenLeaderboard),
    onOpenSettings: bind('open-settings', overrides.onOpenSettings),
    onCloseSettings: bind('close-settings', overrides.onCloseSettings),
    onOpenTutorial: bind('open-tutorial', overrides.onOpenTutorial),
    onTutorialProceed: bind('tutorial-proceed', overrides.onTutorialProceed),
    onTutorialSkip: bind('tutorial-skip', overrides.onTutorialSkip),
    onOpenHint: bind('open-hint', overrides.onOpenHint),
    onCloseHint: bind('close-hint', overrides.onCloseHint),
    onReloadGame: bind('reload', overrides.onReloadGame),
    onConfirmReset: bind('confirm-reset', overrides.onConfirmReset),
    onCancelConfirmReset: bind(
      'cancel-confirm-reset',
      overrides.onCancelConfirmReset,
    ),
    onOpenMenu: bind('open-menu', overrides.onOpenMenu),
    onTryAgain: bind('try-again', overrides.onTryAgain),
    onBackToMenu: bind('back-to-menu', overrides.onBackToMenu),
    onToggleSound: bind('toggle-sound', overrides.onToggleSound),
    onChangeLocale: (locale) => {
      calls.push(`change-locale:${locale}`);
      overrides.onChangeLocale?.(locale);
    },
    onSetAnalyticsConsent: (granted) => {
      calls.push(`set-analytics-consent:${String(granted)}`);
      overrides.onSetAnalyticsConsent?.(granted);
    },
  };
  return { callbacks, calls };
}
