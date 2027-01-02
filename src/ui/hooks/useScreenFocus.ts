/**
 * Reusable one-shot screen focus hook shared by full-viewport overlay screens
 * (`LeaderboardScreen`, `SettingsScreen`) and `GameUiShell`'s `#stage`
 * (`src/ui/hooks/`).
 */
import { type RefObject, useEffect, useRef } from 'react';

/** Options governing when `useScreenFocus` consumes a focus request token. */
export interface ScreenFocusOptions {
  readonly visible: boolean;
  readonly inert: boolean;
  readonly focusToken: number;
  readonly targetRef: RefObject<HTMLElement | null>;
}

/** Focuses `targetRef` once when `focusToken` advances while visible & idle. */
export function useScreenFocus(options: ScreenFocusOptions): void {
  const { visible, inert, focusToken, targetRef } = options;
  const lastFocusTokenRef = useRef(0);

  useEffect(() => {
    if (focusToken <= lastFocusTokenRef.current || !visible || inert) {
      return;
    }
    lastFocusTokenRef.current = focusToken;
    targetRef.current?.focus();
  }, [focusToken, visible, inert, targetRef]);
}
