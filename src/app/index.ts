/**
 * Public entry point for the Walls and Tails application orchestrator
 * (`src/app/`).
 */
export { createGameApp } from './gameApp';
export {
  DEFAULT_STARTUP_PRELOAD_TIMEOUT_MS,
  loadStartupState,
  type LoadStartupStateOptions,
  type PreloadedStartupState,
} from './startupState';
export type {
  AppInputCallbacks,
  AppLifecycle,
  GameApp,
  GameAppOptions,
  GameClock,
} from './types';
