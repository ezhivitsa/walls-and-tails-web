/**
 * Bounded startup-state preloader shared by browser bootstrap (`src/main.ts`)
 * and unit tests (`src/app/startupState.ts`).
 */
import { canContinueSavedGame } from '@walls-and-tails/shared/game';

import type { Locale } from '../i18n';
import { DEFAULT_SOUND_ENABLED, type GameStorage, QueryType } from '../storage';

/**
 * Default preload deadline in milliseconds. Must exceed `IndexedDbDatabase`'s
 * combined open (`3_000` ms) and read-only snapshot (`3_000` ms) timeouts so
 * stalled IndexedDB sessions still fall back to `localStorage` before startup
 * gives up.
 */
export const DEFAULT_STARTUP_PRELOAD_TIMEOUT_MS = 7_000;

/** Preloaded startup preferences and optional Continue eligibility. */
export interface PreloadedStartupState {
  readonly savedLocale: Locale | null;
  readonly soundEnabled: boolean;
  readonly initialCanContinue?: boolean;
}

/** Optional configuration for `loadStartupState`. */
export interface LoadStartupStateOptions {
  readonly timeoutMs?: number;
  readonly onError?: (error: unknown) => void;
}

/**
 * Loads locale, sound preference, and Continue eligibility once before
 * mounting React in a single bounded read transaction. Falls back safely on
 * error or timeout (`savedLocale: null` so browser language matching still
 * runs, and omitting `initialCanContinue` so `GameApp.init()` retries on
 * mount).
 */
export async function loadStartupState(
  storage: GameStorage,
  options: LoadStartupStateOptions = {},
): Promise<PreloadedStartupState> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_STARTUP_PRELOAD_TIMEOUT_MS;
  let timerId: ReturnType<typeof setTimeout> | null = null;
  const queryPromise = storage.queryBus.execute({
    type: QueryType.GET_STARTUP_STATE,
  });
  const racedPromise =
    Number.isFinite(timeoutMs) && timeoutMs > 0
      ? Promise.race([
          queryPromise,
          new Promise<never>((_, reject) => {
            timerId = setTimeout(() => {
              reject(
                new Error(
                  `Startup state preload timed out after ${timeoutMs}ms`,
                ),
              );
            }, timeoutMs);
          }),
        ])
      : queryPromise;
  try {
    const startup = await racedPromise;
    return {
      savedLocale: startup.locale,
      soundEnabled: startup.soundEnabled,
      initialCanContinue: canContinueSavedGame(startup.savedGame),
    };
  } catch (error) {
    options.onError?.(error);
    return { savedLocale: null, soundEnabled: DEFAULT_SOUND_ENABLED };
  } finally {
    if (timerId !== null) {
      clearTimeout(timerId);
    }
  }
}
