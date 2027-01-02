/**
 * Mock BoardCanvas, GameUi, and InputController harness for testing `GameApp`
 * in pure Bun without DOM or canvas dependencies (`src/app/testing/`).
 */
import type { SoundEvent, SoundPlayer } from 'src/audio';
import type { CellCoord, Direction, MoveOutcome, Target } from 'src/game';
import { DEFAULT_LOCALE, type Locale } from 'src/i18n';
import {
  type InputController,
  MoveInputSource,
  type PointerPoint,
} from 'src/input';
import type { BoardCanvas, BoardOverlay, BoardRenderState } from 'src/renderer';
import type { CommandType, GameStorage, QueryType } from 'src/storage';
import {
  ActiveModal,
  BaseScreen,
  type BoardHintContext,
  type CaptureNotice,
  type ConfirmResetContext,
  type GameOverStats,
  type GameUi,
  type GameUiCallbacks,
  type LeaderboardEntryDto,
  type TutorialViewState,
} from 'src/ui';

import type { AppInputCallbacks, AppLifecycle, GameClock } from '../types';

/** Controllable fake millisecond clock for deterministic round-timing tests. */
export interface FakeClockHarness {
  readonly clock: GameClock;
  advance(deltaMs: number): void;
  setNow(nextMs: number): void;
}

/** Controllable fake visibility lifecycle tracking subscriptions & cleanup. */
export interface FakeLifecycleHarness {
  readonly lifecycle: AppLifecycle;
  setHidden(hidden: boolean): void;
  triggerHidden(): void;
  getListenerCount(): number;
  getSubscribeCount(): number;
  getUnsubscribeCount(): number;
}

/** Captured state of the mock GameUi and trigger helpers for tests. */
export interface MockUiHarness {
  readonly ui: GameUi;
  readonly callbacks: GameUiCallbacks;
  readonly state: {
    baseScreen: BaseScreen;
    activeModal: ActiveModal | null;
    busy: boolean;
    busyHistory: boolean[];
    locale: Locale;
    localeHistory: Locale[];
    analyticsConsent: boolean | null;
    analyticsConsentHistory: Array<boolean | null>;
    soundEnabled: boolean;
    soundHistory: boolean[];
    hudScore: number;
    hudStreak: number;
    captureNotice: CaptureNotice | null;
    captureNoticeToken: number;
    canContinue: boolean;
    menuFocusCount: number;
    hintContext: BoardHintContext | null;
    hintSetContextCount: number;
    confirmResetContext: ConfirmResetContext | null;
    confirmResetSetContextCount: number;
    tutorialState: TutorialViewState | null;
    tutorialSetStateCount: number;
    tutorialFocusCount: number;
    gameOverScore: number;
    gameOverStats: GameOverStats;
    leaderboardEntries: readonly LeaderboardEntryDto[];
    leaderboardFocusCount: number;
    settingsFocusCount: number;
    stageFocusCount: number;
    destroyed: boolean;
  };
}

/** Hit-test callback signature matching `BoardCanvas.hitTestCell`. */
type HitTestCellFn = (clientX: number, clientY: number) => CellCoord | null;

/** Captured state of the mock BoardCanvas. */
export interface MockBoardHarness {
  readonly board: BoardCanvas;
  readonly renders: BoardRenderState[];
  readonly animatedOutcomes: MoveOutcome<Target | null>[];
  readonly animatedOverlays: Array<readonly BoardOverlay[] | undefined>;
  readonly hitTestCalls: PointerPoint[];
  setHitTestCell(resolver: HitTestCellFn): void;
  isDestroyed(): boolean;
}

/** Captured state of the mock SoundPlayer for verifying audio calls & order. */
export interface MockSoundPlayerHarness {
  readonly player: SoundPlayer;
  readonly playedEvents: SoundEvent[];
  readonly setEnabledHistory: boolean[];
  readonly callLog: string[];
  isEnabled(): boolean;
  isDestroyed(): boolean;
}

/** Captured state of the mock InputController with synthetic triggers. */
export interface MockInputHarness {
  readonly controller: InputController;
  readonly isMoveEnabled: () => boolean;
  readonly isEscapeEnabled: () => boolean;
  readonly getResetCount: () => number;
  readonly isAttached: () => boolean;
  triggerMove(direction: Direction, source?: MoveInputSource): void;
  triggerPointerStart(start: PointerPoint): void;
  triggerTapRelease(
    start: PointerPoint,
    end?: PointerPoint,
    source?: MoveInputSource,
  ): void;
  triggerTap(
    start: PointerPoint,
    end?: PointerPoint,
    source?: MoveInputSource,
  ): void;
  triggerEscape(): void;
  triggerToggleSound(): void;
}

/** Creates a mock BoardCanvas recording every rendered BoardRenderState. */
export function createMockBoard(): MockBoardHarness {
  const renders: BoardRenderState[] = [];
  const animatedOutcomes: MoveOutcome<Target | null>[] = [];
  const animatedOverlays: Array<readonly BoardOverlay[] | undefined> = [];
  const hitTestCalls: PointerPoint[] = [];
  let hitTestResolver: HitTestCellFn = () => null;
  let destroyed = false;
  return {
    renders,
    animatedOutcomes,
    animatedOverlays,
    hitTestCalls,
    setHitTestCell: (resolver) => {
      hitTestResolver = resolver;
    },
    isDestroyed: () => destroyed,
    board: {
      render(state) {
        renders.push(state);
      },
      animateMove(outcome, options) {
        animatedOutcomes.push(outcome);
        animatedOverlays.push(options?.overlays);
      },
      hitTestCell(clientX, clientY) {
        hitTestCalls.push({ x: clientX, y: clientY });
        return hitTestResolver(clientX, clientY);
      },
      destroy() {
        destroyed = true;
      },
    },
  };
}

/** Creates a mock SoundPlayer recording unlock, enable, play, and destroy. */
export function createMockSoundPlayer(
  initialEnabled = true,
): MockSoundPlayerHarness {
  let enabled = initialEnabled;
  let destroyed = false;
  const playedEvents: SoundEvent[] = [];
  const setEnabledHistory: boolean[] = [];
  const callLog: string[] = [];

  return {
    playedEvents,
    setEnabledHistory,
    callLog,
    isEnabled: () => enabled,
    isDestroyed: () => destroyed,
    player: {
      unlock: () => {
        callLog.push('unlock');
        return Promise.resolve();
      },
      setEnabled: (next) => {
        enabled = next;
        setEnabledHistory.push(next);
        callLog.push(`setEnabled:${String(next)}`);
      },
      isEnabled: () => enabled,
      play: (event) => {
        playedEvents.push(event);
        callLog.push(`play:${event.type}`);
      },
      destroy: () => {
        destroyed = true;
        callLog.push('destroy');
      },
    },
  };
}

/** Builds initial default state for a mock GameUi harness. */
function createInitialMockUiState(
  initialSoundEnabled: boolean,
  initialLocale: Locale,
): MockUiHarness['state'] {
  return {
    baseScreen: BaseScreen.MAIN_MENU,
    activeModal: null,
    busy: false,
    busyHistory: [],
    locale: initialLocale,
    localeHistory: [],
    analyticsConsent: null,
    analyticsConsentHistory: [],
    soundEnabled: initialSoundEnabled,
    soundHistory: [],
    hudScore: 0,
    hudStreak: 0,
    captureNotice: null,
    captureNoticeToken: 0,
    canContinue: false,
    menuFocusCount: 0,
    hintContext: null,
    hintSetContextCount: 0,
    confirmResetContext: null,
    confirmResetSetContextCount: 0,
    tutorialState: null,
    tutorialSetStateCount: 0,
    tutorialFocusCount: 0,
    gameOverScore: 0,
    gameOverStats: { captures: 0, bestStreak: 0 },
    leaderboardEntries: [],
    leaderboardFocusCount: 0,
    settingsFocusCount: 0,
    stageFocusCount: 0,
    destroyed: false,
  };
}

/** Builds mock HUD view wired to `state`, mirroring Redux projection rules. */
function createMockHudView(state: MockUiHarness['state']): GameUi['hud'] {
  return {
    setScore: (score) => {
      state.hudScore = score;
    },
    setStreak: (streak) => {
      state.hudStreak = streak;
    },
    setCaptureNotice: (notice) => {
      const { total, base, streakBonus, timeBonus, streak } = notice;
      state.captureNoticeToken += 1;
      state.captureNotice = {
        token: state.captureNoticeToken,
        total,
        base,
        streakBonus,
        timeBonus,
        streak,
      };
    },
    clearCaptureNotice: () => {
      state.captureNotice = null;
    },
  };
}

/** Builds mock HUD, Stage, and Main Menu views wired to `state`. */
function createMockPrimaryViews(
  state: MockUiHarness['state'],
): Pick<GameUi, 'hud' | 'stage' | 'menu'> {
  return {
    hud: createMockHudView(state),
    stage: {
      focus: () => {
        if (!state.busy) {
          state.stageFocusCount += 1;
        }
      },
    },
    menu: {
      setCanContinue: (canContinue) => {
        state.canContinue = canContinue;
      },
      focusPrimary: () => {
        if (!state.busy) {
          state.menuFocusCount += 1;
        }
      },
    },
  };
}

/** Builds mock Board Guide, Confirm Reset, and Tutorial views wired to `state`. */
function createMockGuideViews(
  state: MockUiHarness['state'],
): Pick<GameUi, 'hint' | 'confirmReset' | 'tutorial'> {
  return {
    hint: {
      setContext: (context) => {
        state.hintContext = context;
        state.hintSetContextCount += 1;
      },
    },
    confirmReset: {
      setContext: (context) => {
        state.confirmResetContext = context;
        state.confirmResetSetContextCount += 1;
      },
    },
    tutorial: {
      setState: (tutorialState) => {
        state.tutorialState = tutorialState;
        state.tutorialSetStateCount += 1;
      },
      focusProceed: () => {
        if (!state.busy) {
          state.tutorialFocusCount += 1;
        }
      },
    },
  };
}

/** Builds mock Game Over, Leaderboard, and Settings views wired to `state`. */
function createMockOutcomeViews(
  state: MockUiHarness['state'],
): Pick<GameUi, 'gameOver' | 'leaderboard' | 'settings'> {
  return {
    gameOver: {
      setFinalScore: (score) => {
        state.gameOverScore = score;
      },
      setStats: (stats) => {
        const { captures, bestStreak } = stats;
        if (
          state.gameOverStats.captures === captures &&
          state.gameOverStats.bestStreak === bestStreak
        ) {
          return;
        }
        state.gameOverStats = { captures, bestStreak };
      },
    },
    leaderboard: {
      setEntries: (entries) => {
        state.leaderboardEntries = entries;
      },
      focusBack: () => {
        if (!state.busy) {
          state.leaderboardFocusCount += 1;
        }
      },
    },
    settings: {
      focusPrimary: () => {
        if (!state.busy) {
          state.settingsFocusCount += 1;
        }
      },
    },
  };
}

/** Creates a mock GameUi capturing all view state updates and callbacks. */
export function createMockUi(
  callbacks: GameUiCallbacks,
  initialSoundEnabled = true,
  initialLocale: Locale = DEFAULT_LOCALE,
): MockUiHarness {
  const state = createInitialMockUiState(initialSoundEnabled, initialLocale);
  const ui: GameUi = {
    ...createMockPrimaryViews(state),
    ...createMockGuideViews(state),
    ...createMockOutcomeViews(state),
    setView: (baseScreen, activeModal = null) => {
      state.baseScreen = baseScreen;
      state.activeModal = activeModal;
      // Mirrors uiSlice.setView clearing verified in uiStore.test.ts.
      if (activeModal !== ActiveModal.BOARD_GUIDE) {
        state.hintContext = null;
      }
      if (activeModal !== ActiveModal.CONFIRM_RESET) {
        state.confirmResetContext = null;
      }
      if (baseScreen !== BaseScreen.TUTORIAL) {
        state.tutorialState = null;
      }
      state.captureNotice = null;
    },
    setBusy: (busy) => {
      state.busy = busy;
      state.busyHistory.push(busy);
    },
    setSoundEnabled: (enabled) => {
      state.soundEnabled = enabled;
      state.soundHistory.push(enabled);
    },
    setLocale: (locale) => {
      state.locale = locale;
      state.localeHistory.push(locale);
    },
    setAnalyticsConsent: (consent) => {
      state.analyticsConsent = consent;
      state.analyticsConsentHistory.push(consent);
    },
    destroy: () => {
      state.destroyed = true;
    },
  };

  return { ui, callbacks, state };
}

/** Creates a mock InputController honoring capability gates for move/Escape. */
export function createMockInput(
  callbacks: AppInputCallbacks,
): MockInputHarness {
  let attached = false;
  let resetCount = 0;

  return {
    isMoveEnabled: callbacks.isMoveEnabled,
    isEscapeEnabled: callbacks.isEscapeEnabled,
    getResetCount: () => resetCount,
    isAttached: () => attached,
    triggerMove: (direction, source = MoveInputSource.KEYBOARD_OR_MOUSE) => {
      if (attached && callbacks.isMoveEnabled()) {
        callbacks.onMove(direction, source);
      }
    },
    triggerPointerStart: (start) => {
      if (attached && callbacks.isMoveEnabled()) {
        callbacks.onPointerStart?.(start);
      }
    },
    triggerTapRelease: (
      start,
      end = start,
      source = MoveInputSource.KEYBOARD_OR_MOUSE,
    ) => {
      if (attached && callbacks.isMoveEnabled()) {
        callbacks.onTap?.(start, end, source);
      }
    },
    triggerTap: (
      start,
      end = start,
      source = MoveInputSource.KEYBOARD_OR_MOUSE,
    ) => {
      if (attached && callbacks.isMoveEnabled()) {
        callbacks.onPointerStart?.(start);
        callbacks.onTap?.(start, end, source);
      }
    },
    triggerEscape: () => {
      if (attached && callbacks.isEscapeEnabled()) {
        callbacks.onEscape();
      }
    },
    triggerToggleSound: () => {
      if (attached) {
        callbacks.onToggleSound();
      }
    },
    controller: {
      attach: () => {
        attached = true;
      },
      detach: () => {
        attached = false;
      },
      reset: () => {
        resetCount += 1;
      },
    },
  };
}

/** Wraps `storage` with spies recording executed queries and commands. */
export function createSpyStorage(storage: GameStorage): {
  readonly storage: GameStorage;
  readonly queries: QueryType[];
  readonly commands: CommandType[];
} {
  const queries: QueryType[] = [];
  const commands: CommandType[] = [];
  return {
    queries,
    commands,
    storage: {
      queryBus: {
        execute(query) {
          queries.push(query.type);
          return storage.queryBus.execute(query);
        },
      },
      commandBus: {
        dispatch(command) {
          commands.push(command.type);
          return storage.commandBus.dispatch(command);
        },
      },
      close: () => storage.close(),
    },
  };
}

/** Creates a deterministic controllable clock starting at `initialMs`. */
export function createFakeClock(initialMs = 0): FakeClockHarness {
  let currentMs = initialMs;
  return {
    clock: {
      now: () => currentMs,
    },
    advance: (deltaMs) => {
      currentMs += deltaMs;
    },
    setNow: (nextMs) => {
      currentMs = nextMs;
    },
  };
}

/** Invokes a snapshot of currently registered visibility listeners. */
function notifyVisibilityListeners(listeners: ReadonlySet<() => void>): void {
  for (const listener of [...listeners]) {
    listener();
  }
}

/** Tracks lifecycle subscriptions and invokes `onUnsubscribe` once per handle. */
function addVisibilityListener(
  listeners: Set<() => void>,
  onHidden: () => void,
  onUnsubscribe: () => void,
): () => void {
  listeners.add(onHidden);
  let active = true;
  return () => {
    if (!active) {
      return;
    }
    active = false;
    listeners.delete(onHidden);
    onUnsubscribe();
  };
}

/** Creates a fake visibility lifecycle tracking listener attach and detach. */
export function createFakeLifecycle(): FakeLifecycleHarness {
  const listeners = new Set<() => void>();
  let hidden = false;
  let subscribeCount = 0;
  let unsubscribeCount = 0;
  return {
    lifecycle: {
      isHidden: () => hidden,
      subscribeVisibilityHidden: (onHidden) => {
        subscribeCount += 1;
        return addVisibilityListener(listeners, onHidden, () => {
          unsubscribeCount += 1;
        });
      },
    },
    setHidden: (nextHidden) => {
      const becameHidden = !hidden && nextHidden;
      hidden = nextHidden;
      if (becameHidden) {
        notifyVisibilityListeners(listeners);
      }
    },
    triggerHidden: () => {
      const previousHidden = hidden;
      hidden = true;
      try {
        notifyVisibilityListeners(listeners);
      } finally {
        hidden = previousHidden;
      }
    },
    getListenerCount: () => listeners.size,
    getSubscribeCount: () => subscribeCount,
    getUnsubscribeCount: () => unsubscribeCount,
  };
}

/** Flushes queued microtasks so async button handlers settle cleanly. */
export async function flushAsyncWork(): Promise<void> {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, /* delayMs= */ 0);
  });
}
