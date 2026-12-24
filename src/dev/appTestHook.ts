/**
 * Quarantined E2E bridge for deterministic UI screenshot tests (`src/dev/`).
 *
 * Mounted ONLY when `VITE_ENABLE_TEST_HOOK === 'true'` and verified completely
 * tree-shaken from production bundles by `scripts/verify-prod-bundle.mjs`.
 */
import { type GameState, GameStatus, isGameOver, type TailStep } from '../game';
import {
  createGameStateRepository,
  createLeaderboardRepository,
  type Database,
  type LeaderboardEntry,
} from '../storage';
import { isBoardRenderState, isRecord } from './boardTestHook';

/** Query parameter enabling bare canvas-only mode for board entity tests. */
export const BOARD_ONLY_QUERY_PARAM = 'e2e=board';

/** Window CustomEvent name used by Playwright UI visual tests. */
export const APP_TEST_EVENT = 'app:test';

/** Window CustomEvent dispatched after an `app:test` async action completes. */
export const APP_TEST_DONE_EVENT = 'app:test:done';

/** Supported actions accepted by the quarantined `app:test` event bridge. */
export enum AppTestAction {
  SEED_SAVED_GAME = 'seed_saved_game',
  SEED_LEADERBOARD = 'seed_leaderboard',
}

/** Payload seeding a validated playable run into storage for E2E tests. */
export interface SeedSavedGameDetail {
  readonly action: AppTestAction.SEED_SAVED_GAME;
  readonly state: GameState;
}

/** Payload replacing Top-10 leaderboard entries for E2E tests. */
export interface SeedLeaderboardDetail {
  readonly action: AppTestAction.SEED_LEADERBOARD;
  readonly entries: readonly LeaderboardEntry[];
}

/** Discriminated union of all accepted `app:test` CustomEvent payloads. */
export type AppTestDetail = SeedSavedGameDetail | SeedLeaderboardDetail;

/** Result detail emitted on `APP_TEST_DONE_EVENT` after handling a payload. */
export interface AppTestDoneDetail {
  readonly ok: boolean;
  readonly error?: string;
}

/** Reports whether the current page URL requested bare canvas-only E2E mode. */
export function isBoardOnlyTestMode(search: string): boolean {
  const [key, value] = BOARD_ONLY_QUERY_PARAM.split('=');
  return key !== undefined && new URLSearchParams(search).get(key) === value;
}

/** Validates scalar counters and non-terminal status of a GameState payload. */
function hasValidPlayableScalars(value: Record<string, unknown>): boolean {
  return (
    value.status === GameStatus.PLAYING &&
    Number.isInteger(value.score) &&
    Number.isInteger(value.round) &&
    Number.isInteger(value.startSteps)
  );
}

/** Reports whether every trail step has a non-negative integer number. */
function hasValidPlayableSteps(steps: readonly TailStep[]): boolean {
  return (
    steps.length > 0 &&
    steps.every((step) => Number.isInteger(step.number) && step.number >= 0)
  );
}

/** Reports whether `value` is a valid non-terminal playable `GameState`. */
function isPlayableGameState(value: unknown): value is GameState {
  if (
    !isRecord(value) ||
    !isBoardRenderState(value) ||
    value.target === null ||
    !hasValidPlayableScalars(value) ||
    !hasValidPlayableSteps(value.steps)
  ) {
    return false;
  }
  const state: GameState = {
    status: GameStatus.PLAYING,
    score: Number(value.score),
    round: Number(value.round),
    startSteps: Number(value.startSteps),
    steps: value.steps,
    target: value.target,
    activeWalls: value.activeWalls,
  };
  return !isGameOver(state);
}

/** Reports whether `value` has the runtime shape of a LeaderboardEntry. */
function isLeaderboardEntry(value: unknown): value is LeaderboardEntry {
  return (
    isRecord(value) &&
    typeof value.score === 'number' &&
    typeof value.endedAt === 'string'
  );
}

/** Reports whether `value` is a recognized `AppTestDetail` payload. */
function isAppTestDetail(value: unknown): value is AppTestDetail {
  if (!isRecord(value)) {
    return false;
  }
  if (value.action === AppTestAction.SEED_SAVED_GAME) {
    return isPlayableGameState(value.state);
  }
  if (value.action === AppTestAction.SEED_LEADERBOARD) {
    return (
      Array.isArray(value.entries) && value.entries.every(isLeaderboardEntry)
    );
  }
  return false;
}

/** Formats an unknown failure into a concise message for Playwright waits. */
function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Dispatches `APP_TEST_DONE_EVENT` with a structured ok/error detail. */
function dispatchDone(target: EventTarget, detail: AppTestDoneDetail): void {
  target.dispatchEvent(new CustomEvent(APP_TEST_DONE_EVENT, { detail }));
}

/**
 * Attaches the quarantined `app:test` listener on `target` so Playwright UI
 * tests can seed deterministic playable runs and leaderboard fixtures directly
 * through `src/storage` repositories (reporting ok/error via `app:test:done`).
 */
export function attachAppTestHook(
  target: EventTarget,
  db: Database,
): () => void {
  const gameStateRepo = createGameStateRepository(db);
  const leaderboardRepo = createLeaderboardRepository(db);
  let queue: Promise<void> = Promise.resolve();

  const execute = async (detail: AppTestDetail): Promise<void> => {
    try {
      if (detail.action === AppTestAction.SEED_SAVED_GAME) {
        await gameStateRepo.save(detail.state);
      } else {
        await leaderboardRepo.replaceAll(detail.entries);
      }
      dispatchDone(target, { ok: true });
    } catch (error) {
      dispatchDone(target, { ok: false, error: toErrorMessage(error) });
    }
  };

  const handleEvent = (event: Event): void => {
    if (!(event instanceof CustomEvent) || !isAppTestDetail(event.detail)) {
      return;
    }
    const detail = event.detail;
    queue = queue.then(() => execute(detail));
  };

  target.addEventListener(APP_TEST_EVENT, handleEvent);
  return () => {
    target.removeEventListener(APP_TEST_EVENT, handleEvent);
  };
}
