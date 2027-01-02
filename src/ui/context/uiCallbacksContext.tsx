/**
 * React Context and mutable callback bridge delivering `GameUiCallbacks`
 * directly to connected screen components without Redux intent middleware
 * (`src/ui/context/`).
 */
import {
  createContext,
  type ReactElement,
  type ReactNode,
  useContext,
} from 'react';

import type { GameUiCallbacks } from '../types';

interface CallbackSlot {
  current: GameUiCallbacks | null;
}

/** Stable callback facade plus bind/clear lifecycle for `mountReactGameUi`. */
export interface UiCallbacksBridge {
  /** Stable proxy delegating each callback to the latest bound handler. */
  readonly callbacks: GameUiCallbacks;
  /** Binds `next` callbacks so subsequent UI interactions invoke them. */
  bind(next: GameUiCallbacks): void;
  /** Detaches any bound callbacks so post-unmount calls are safe no-ops. */
  clear(): void;
}

/** Props accepted by `UiCallbacksProvider`. */
export interface UiCallbacksProviderProps {
  readonly callbacks: GameUiCallbacks;
  readonly children: ReactNode;
}

const UiCallbacksContext = createContext<GameUiCallbacks | null>(null);

/** Builds menu and tutorial forwarding callbacks backed by `slot`. */
function createNavigationForwarders(
  slot: CallbackSlot,
): Pick<
  GameUiCallbacks,
  | 'onNewGame'
  | 'onContinueGame'
  | 'onOpenLeaderboard'
  | 'onOpenSettings'
  | 'onCloseSettings'
  | 'onOpenTutorial'
  | 'onTutorialProceed'
  | 'onTutorialSkip'
> {
  return {
    onNewGame: () => {
      slot.current?.onNewGame();
    },
    onContinueGame: () => {
      slot.current?.onContinueGame();
    },
    onOpenLeaderboard: () => {
      slot.current?.onOpenLeaderboard();
    },
    onOpenSettings: () => {
      slot.current?.onOpenSettings();
    },
    onCloseSettings: () => {
      slot.current?.onCloseSettings();
    },
    onOpenTutorial: () => {
      slot.current?.onOpenTutorial();
    },
    onTutorialProceed: () => {
      slot.current?.onTutorialProceed();
    },
    onTutorialSkip: () => {
      slot.current?.onTutorialSkip();
    },
  };
}

/** Builds live-play, guide, and menu-return forwarding callbacks. */
function createGameplayForwarders(
  slot: CallbackSlot,
): Pick<
  GameUiCallbacks,
  | 'onOpenHint'
  | 'onCloseHint'
  | 'onReloadGame'
  | 'onConfirmReset'
  | 'onCancelConfirmReset'
  | 'onOpenMenu'
  | 'onToggleSound'
  | 'onChangeLocale'
  | 'onSetAnalyticsConsent'
  | 'onTryAgain'
  | 'onBackToMenu'
> {
  return {
    onOpenHint: () => {
      slot.current?.onOpenHint();
    },
    onCloseHint: () => {
      slot.current?.onCloseHint();
    },
    onReloadGame: () => {
      slot.current?.onReloadGame();
    },
    onConfirmReset: () => {
      slot.current?.onConfirmReset();
    },
    onCancelConfirmReset: () => {
      slot.current?.onCancelConfirmReset();
    },
    onOpenMenu: () => {
      slot.current?.onOpenMenu();
    },
    onToggleSound: () => {
      slot.current?.onToggleSound();
    },
    onChangeLocale: (locale) => {
      slot.current?.onChangeLocale(locale);
    },
    onSetAnalyticsConsent: (granted) => {
      slot.current?.onSetAnalyticsConsent(granted);
    },
    onTryAgain: () => {
      slot.current?.onTryAgain();
    },
    onBackToMenu: () => {
      slot.current?.onBackToMenu();
    },
  };
}

/**
 * Creates a referentially stable `GameUiCallbacks` proxy backed by a mutable
 * slot so `mountReactGameUi` can bind/clear handlers without re-rendering.
 */
export function createUiCallbacksBridge(
  initialCallbacks?: GameUiCallbacks,
): UiCallbacksBridge {
  const slot: CallbackSlot = { current: initialCallbacks ?? null };
  const callbacks: GameUiCallbacks = {
    ...createNavigationForwarders(slot),
    ...createGameplayForwarders(slot),
  };
  return {
    callbacks,
    bind: (next) => {
      slot.current = next;
    },
    clear: () => {
      slot.current = null;
    },
  };
}

/** Provides `GameUiCallbacks` to connected screen components via Context. */
export function UiCallbacksProvider({
  callbacks,
  children,
}: UiCallbacksProviderProps): ReactElement {
  return (
    <UiCallbacksContext.Provider value={callbacks}>
      {children}
    </UiCallbacksContext.Provider>
  );
}

/** Returns the active `GameUiCallbacks` from the enclosing provider. */
export function useUiCallbacks(): GameUiCallbacks {
  const callbacks = useContext(UiCallbacksContext);
  if (callbacks === null) {
    throw new Error('useUiCallbacks must be used inside UiCallbacksProvider.');
  }
  return callbacks;
}
