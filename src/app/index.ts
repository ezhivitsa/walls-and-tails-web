/**
 * Public entry point for the Walls and Tails application orchestrator
 * (`src/app/`).
 */
export { createGameApp } from './gameApp';
export type {
  AppInputCallbacks,
  AppLifecycle,
  GameApp,
  GameAppOptions,
  GameClock,
} from './types';
