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
  /** Passes `{ preventScroll: true }` to `.focus()` when `true`. */
  readonly preventScroll?: boolean;
}

/**
 * Focuses `targetRef` once when `focusToken` advances while visible & idle.
 *
 * Defers focus while `visible && inert` (e.g. during a busy transition), and
 * discards tokens emitted while `!visible` so an off-screen or modal-covered
 * request cannot replay on a later screen transition.
 */
export function useScreenFocus(options: ScreenFocusOptions): void {
  const { visible, inert, focusToken, targetRef } = options;
  const { preventScroll = false } = options;
  const lastFocusTokenRef = useRef(0);

  useEffect(() => {
    if (focusToken <= lastFocusTokenRef.current) {
      return;
    }
    if (!visible) {
      lastFocusTokenRef.current = focusToken;
      return;
    }
    if (inert) {
      return;
    }
    lastFocusTokenRef.current = focusToken;
    targetRef.current?.focus(
      preventScroll ? { preventScroll: true } : undefined,
    );
  }, [focusToken, visible, inert, targetRef, preventScroll]);
}
