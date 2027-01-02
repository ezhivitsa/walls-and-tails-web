/**
 * Quarantined E2E bridge for deterministic UI screenshot tests (`src/dev/`).
 *
 * Mounted ONLY when `VITE_ENABLE_TEST_HOOK === 'true'` and verified completely
 * tree-shaken from production bundles by `scripts/verifyProdBundle.mjs`.
 */
import type { GameState } from '@walls-and-tails/shared/game';

import {
  createGameStateRepository,
  createLeaderboardRepository,
  type Database,
  type GameStateRepository,
  type LeaderboardEntry,
  type LeaderboardRepository,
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
  SET_TUTORIAL_DISMISSED = 'set_tutorial_dismissed',
  DRAIN_PENDING_WRITES = 'drain_pending_writes',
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

/** Payload seeding or clearing tutorial dismissal state for E2E tests. */
export interface SetTutorialDismissedDetail {
  readonly action: AppTestAction.SET_TUTORIAL_DISMISSED;
  readonly dismissed: boolean;
}

/** Payload awaiting all queued play-session persistence writes. */
export interface DrainPendingWritesDetail {
  readonly action: AppTestAction.DRAIN_PENDING_WRITES;
}

/** Discriminated union of all accepted `app:test` CustomEvent payloads. */
export type AppTestDetail =
  | SeedSavedGameDetail
  | SeedLeaderboardDetail
  | SetTutorialDismissedDetail
  | DrainPendingWritesDetail;

/** Optional runtime hooks wired into `attachAppTestHook`. */
export interface AppTestHookOptions {
  /** Awaits pending play-session persistence writes for `DRAIN_PENDING_WRITES`. */
  readonly drainPendingWrites?: () => Promise<void>;
}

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

interface RawSetTutorialDismissedEnvelope {
  readonly action: AppTestAction.SET_TUTORIAL_DISMISSED;
  readonly dismissed?: unknown;
}

interface RawDrainPendingWritesEnvelope {
  readonly action: AppTestAction.DRAIN_PENDING_WRITES;
}

type RawAppTestEnvelope =
  | RawSeedSavedGameEnvelope
  | RawSeedLeaderboardEnvelope
  | RawSetTutorialDismissedEnvelope
  | RawDrainPendingWritesEnvelope;

/**
 * Reports whether `value` carries a recognized `AppTestAction` envelope.
 * Payload and container validation runs inside `src/storage` so any invalid
 * `state`, `entries`, or `dismissed` reports `{ ok: false, error }` instead
 * of hanging.
 */
function isAppTestEnvelope(value: unknown): value is RawAppTestEnvelope {
  if (!isRecord(value)) {
    return false;
  }
  return (
    value.action === AppTestAction.SEED_SAVED_GAME ||
    value.action === AppTestAction.SEED_LEADERBOARD ||
    value.action === AppTestAction.SET_TUTORIAL_DISMISSED ||
    value.action === AppTestAction.DRAIN_PENDING_WRITES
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

interface AppTestDeps {
  readonly gameStateRepo: GameStateRepository;
  readonly leaderboardRepo: LeaderboardRepository;
  readonly drainPendingWrites?: () => Promise<void>;
}

/** Routes a validated test envelope through storage or runtime boundaries. */
async function applyTestEnvelope(
  envelope: RawAppTestEnvelope,
  deps: AppTestDeps,
): Promise<void> {
  switch (envelope.action) {
    case AppTestAction.SEED_SAVED_GAME:
      // Single trust boundary: toGameStateRecord validates unknown input.
      await deps.gameStateRepo.save(envelope.state as GameState);
      return;
    case AppTestAction.SEED_LEADERBOARD:
      // Single trust boundary: toLeaderboardRecords validates unknown input.
      await deps.leaderboardRepo.replaceAll(
        envelope.entries as readonly LeaderboardEntry[],
      );
      return;
    case AppTestAction.SET_TUTORIAL_DISMISSED:
      // Single trust boundary: assertTutorialDismissedFlag validates boolean.
      await deps.gameStateRepo.setTutorialDismissed(
        envelope.dismissed as boolean,
      );
      return;
    case AppTestAction.DRAIN_PENDING_WRITES:
      if (deps.drainPendingWrites === undefined) {
        throw new Error('App drainPendingWrites hook is not configured.');
      }
      await deps.drainPendingWrites();
      return;
    default: {
      const unexpected: never = envelope;
      throw new RangeError(`Unexpected test action: ${String(unexpected)}`);
    }
  }
}

/**
 * Attaches the quarantined `app:test` listener on `target` so Playwright UI
 * tests and benchmarks can seed deterministic runs, leaderboards, and tutorial
 * state through `src/storage` repositories or await pending persistence writes
 * (reporting ok/error via `app:test:done`).
 */
export function attachAppTestHook(
  target: EventTarget,
  db: Database,
  options?: AppTestHookOptions,
): () => void {
  const deps: AppTestDeps = {
    gameStateRepo: createGameStateRepository(db),
    leaderboardRepo: createLeaderboardRepository(db),
    drainPendingWrites: options?.drainPendingWrites,
  };
  let queue: Promise<void> = Promise.resolve();

  const execute = async (envelope: RawAppTestEnvelope): Promise<void> => {
    try {
      await applyTestEnvelope(envelope, deps);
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
