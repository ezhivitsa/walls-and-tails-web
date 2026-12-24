/**
 * Quarantined E2E bridge for deterministic UI screenshot tests (`src/dev/`).
 *
 * Mounted ONLY when `VITE_ENABLE_TEST_HOOK === 'true'` and verified completely
 * tree-shaken from production bundles by `scripts/verify-prod-bundle.mjs`.
 */
import type { GameState } from '../game';
import {
  createGameStateRepository,
  createLeaderboardRepository,
  type Database,
  type LeaderboardEntry,
} from '../storage';
import { isRecord } from './boardTestHook';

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

interface RawSeedSavedGameEnvelope {
  readonly action: AppTestAction.SEED_SAVED_GAME;
  readonly state?: unknown;
}

interface RawSeedLeaderboardEnvelope {
  readonly action: AppTestAction.SEED_LEADERBOARD;
  readonly entries?: unknown;
}

type RawAppTestEnvelope = RawSeedSavedGameEnvelope | RawSeedLeaderboardEnvelope;

/**
 * Reports whether `value` carries a recognized `AppTestAction` envelope.
 * Payload and container validation runs inside `src/storage` so any invalid
 * `state` or `entries` reports `{ ok: false, error }` instead of hanging.
 */
function isAppTestEnvelope(value: unknown): value is RawAppTestEnvelope {
  if (!isRecord(value)) {
    return false;
  }
  return (
    value.action === AppTestAction.SEED_SAVED_GAME ||
    value.action === AppTestAction.SEED_LEADERBOARD
  );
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

  const execute = async (envelope: RawAppTestEnvelope): Promise<void> => {
    try {
      if (envelope.action === AppTestAction.SEED_SAVED_GAME) {
        // Single trust boundary: toGameStateRecord validates unknown input.
        await gameStateRepo.save(envelope.state as GameState);
      } else {
        // Single trust boundary: toLeaderboardRecords validates unknown input.
        await leaderboardRepo.replaceAll(
          envelope.entries as readonly LeaderboardEntry[],
        );
      }
      dispatchDone(target, { ok: true });
    } catch (error) {
      dispatchDone(target, { ok: false, error: toErrorMessage(error) });
    }
  };

  const handleEvent = (event: Event): void => {
    if (!(event instanceof CustomEvent) || !isAppTestEnvelope(event.detail)) {
      return;
    }
    const envelope = event.detail;
    queue = queue.then(() => execute(envelope));
  };

  target.addEventListener(APP_TEST_EVENT, handleEvent);
  return () => {
    target.removeEventListener(APP_TEST_EVENT, handleEvent);
  };
}
