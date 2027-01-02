/**
 * Public contracts for the Walls and Tails application orchestrator
 * (`src/app/`).
 */
import type { GameState } from '@walls-and-tails/shared/game';

import type { SoundPlayer } from '../audio';
import type { Locale } from '../i18n';
import type { InputController, InputControllerOptions } from '../input';
import type { BoardCanvas } from '../renderer';
import type { GameStorage } from '../storage';
import type { ActiveModal, BaseScreen, GameUi, GameUiCallbacks } from '../ui';

/** Input capability predicates and callbacks wired into `InputController`. */
export type AppInputCallbacks = Pick<
  InputControllerOptions,
  | 'isMoveEnabled'
  | 'isEscapeEnabled'
  | 'onMove'
  | 'onPointerStart'
  | 'onTap'
  | 'onEscape'
  | 'onToggleSound'
>;

/** Monotonic millisecond clock injected into `GameApp` for round par timing. */
export interface GameClock {
  /** Returns the current timestamp in milliseconds. */
  readonly now: () => number;
}

/** Browser visibility lifecycle hooks injected into `GameApp`. */
export interface AppLifecycle {
  /** Returns `true` when the page is currently hidden (backgrounded tab). */
  readonly isHidden: () => boolean;
  /**
   * Subscribes to tab-hidden transitions (e.g. `visibilitychange` when
   * `document.visibilityState === 'hidden'`), returning an unsubscribe handle.
   */
  readonly subscribeVisibilityHidden: (onHidden: () => void) => () => void;
}

/** Dependencies injected into `createGameApp`. */
export interface GameAppOptions {
  readonly board: BoardCanvas;
  readonly storage: GameStorage;
  readonly soundPlayer: SoundPlayer;
  /** Monotonic millisecond clock for ephemeral in-memory round par timing. */
  readonly clock: GameClock;
  /** Visibility lifecycle adapter forfeiting speed bonus when hidden. */
  readonly lifecycle: AppLifecycle;
  /**
   * Optional initial canonical `Locale` pre-resolved by bootstrap (defaults to
   * `DEFAULT_LOCALE` when omitted; validated via `assertSupportedLocale`).
   */
  readonly initialLocale?: Locale;
  /**
   * Optional document-level locale sync hook (e.g. syncing
   * `document.documentElement.lang` and `document.title`) invoked on live
   * locale changes so `src/app/` stays free of direct DOM globals.
   */
  readonly applyDocumentLocale?: (locale: Locale) => void;
  /**
   * Initial sound-effects preference pre-loaded once by bootstrap from
   * `GameStorage` (`QueryType.GET_STARTUP_STATE`) so UI, `soundPlayer`, and
   * `GameApp` stay aligned on frame 1 without a duplicate read.
   */
  readonly initialSoundEnabled: boolean;
  /**
   * Optional Continue-button eligibility pre-loaded alongside sound during
   * bootstrap (`QueryType.GET_STARTUP_STATE`). When provided, `init()` applies
   * it immediately without issuing a second `GET_SAVED_GAME` read; when
   * omitted (e.g. preload failed/timed out or standalone caller), `init()`
   * queries `GET_SAVED_GAME`.
   */
  readonly initialCanContinue?: boolean;
  /**
   * Binds `GameUi` callbacks to the mounted UI host. Callers must pre-seed the
   * mounted UI with the same `initialSoundEnabled` state so the first toggle
   * stays aligned.
   */
  readonly createUi: (callbacks: GameUiCallbacks) => GameUi;
  readonly createInput: (callbacks: AppInputCallbacks) => InputController;
  /** Optional sink receiving unexpected storage, transition, & listener errors. */
  readonly onError?: (error: unknown) => void;
}

/** Mounted Walls and Tails game flow controller. */
export interface GameApp {
  /** Attaches input, shows Main Menu immediately, and refreshes Continue. */
  init(): Promise<void>;
  /** Returns the currently active full-viewport `BaseScreen`. */
  getBaseScreen(): BaseScreen;
  /** Returns the currently open top-layer `ActiveModal`, or `null`. */
  getActiveModal(): ActiveModal | null;
  /** Returns the active `GameState` when playing/game-over, or `null`. */
  getActiveState(): GameState | null;
  /** Resolves once all previously queued play-session writes finish. */
  drainPendingWrites(): Promise<void>;
  /** Detaches listeners, destroys UI & board, and closes storage. */
  destroy(): void;
}
