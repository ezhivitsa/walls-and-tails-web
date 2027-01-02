/**
 * Unit tests for `createUiCallbacksBridge`, `UiCallbacksProvider`, and
 * `useUiCallbacks` (`src/ui/context/uiCallbacksContext.tsx`).
 */
import { describe, expect, it } from 'bun:test';
import { fireEvent, render, screen } from '@testing-library/react';

import { Locale } from 'src/i18n';

import { createRecordingCallbacks } from '../testing/recordingCallbacks';
import {
  createUiCallbacksBridge,
  UiCallbacksProvider,
  useUiCallbacks,
} from './uiCallbacksContext';

/** Test consumer invoking three navigation callbacks on click. */
function CallbackConsumer() {
  const callbacks = useUiCallbacks();
  return (
    <button
      type="button"
      onClick={() => {
        callbacks.onNewGame();
        callbacks.onOpenLeaderboard();
        callbacks.onBackToMenu();
      }}
    >
      Trigger
    </button>
  );
}

describe('UiCallbacksContext', () => {
  it('forwards all 19 callbacks, supports rebinding and clearing, and keeps reference stable', () => {
    const first = createRecordingCallbacks();
    const second = createRecordingCallbacks();
    const bridge = createUiCallbacksBridge();
    const stableRef = bridge.callbacks;

    // Unbound bridge safely no-ops before bind().
    bridge.callbacks.onNewGame();
    bridge.callbacks.onOpenSettings();
    bridge.callbacks.onCloseSettings();
    bridge.callbacks.onCloseHint();
    bridge.callbacks.onToggleSound();
    bridge.callbacks.onChangeLocale(Locale.RU);
    bridge.callbacks.onSetAnalyticsConsent(/* granted= */ true);
    expect(first.calls).toEqual([]);

    bridge.bind(first.callbacks);
    expect(bridge.callbacks).toBe(stableRef);

    bridge.callbacks.onNewGame();
    bridge.callbacks.onContinueGame();
    bridge.callbacks.onOpenLeaderboard();
    bridge.callbacks.onOpenSettings();
    bridge.callbacks.onCloseSettings();
    bridge.callbacks.onOpenTutorial();
    bridge.callbacks.onTutorialProceed();
    bridge.callbacks.onTutorialSkip();
    bridge.callbacks.onOpenHint();
    bridge.callbacks.onCloseHint();
    bridge.callbacks.onReloadGame();
    bridge.callbacks.onConfirmReset();
    bridge.callbacks.onCancelConfirmReset();
    bridge.callbacks.onOpenMenu();
    bridge.callbacks.onTryAgain();
    bridge.callbacks.onBackToMenu();
    bridge.callbacks.onToggleSound();
    bridge.callbacks.onChangeLocale(Locale.RU);
    bridge.callbacks.onSetAnalyticsConsent(/* granted= */ true);
    bridge.callbacks.onSetAnalyticsConsent(/* granted= */ false);

    expect(first.calls).toEqual([
      'new',
      'continue',
      'leaderboard',
      'open-settings',
      'close-settings',
      'open-tutorial',
      'tutorial-proceed',
      'tutorial-skip',
      'open-hint',
      'close-hint',
      'reload',
      'confirm-reset',
      'cancel-confirm-reset',
      'open-menu',
      'try-again',
      'back-to-menu',
      'toggle-sound',
      'change-locale:ru',
      'set-analytics-consent:true',
      'set-analytics-consent:false',
    ]);

    bridge.bind(second.callbacks);
    expect(bridge.callbacks).toBe(stableRef);
    bridge.callbacks.onNewGame();
    expect(first.calls).toHaveLength(20);
    expect(second.calls).toEqual(['new']);

    bridge.clear();
    bridge.callbacks.onOpenMenu();
    expect(second.calls).toEqual(['new']);
  });

  it('delivers bound callbacks through UiCallbacksProvider and updates live on rebind', () => {
    const first = createRecordingCallbacks();
    const second = createRecordingCallbacks();
    const bridge = createUiCallbacksBridge(first.callbacks);

    render(
      <UiCallbacksProvider callbacks={bridge.callbacks}>
        <CallbackConsumer />
      </UiCallbacksProvider>,
    );

    const trigger = screen.getByRole('button', { name: 'Trigger' });
    fireEvent.click(trigger);
    expect(first.calls).toEqual(['new', 'leaderboard', 'back-to-menu']);

    bridge.bind(second.callbacks);
    fireEvent.click(trigger);
    expect(first.calls).toHaveLength(3);
    expect(second.calls).toEqual(['new', 'leaderboard', 'back-to-menu']);
  });

  it('throws a descriptive error when useUiCallbacks is called without a provider', () => {
    const originalError = console.error;
    console.error = () => {};
    try {
      expect(() => render(<CallbackConsumer />)).toThrow(
        'useUiCallbacks must be used inside UiCallbacksProvider.',
      );
    } finally {
      console.error = originalError;
    }
  });
});
