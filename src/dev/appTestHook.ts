/**
 * Quarantined E2E bridge for deterministic UI screenshot tests (`src/dev/`).
 *
 * Mounted ONLY when `VITE_ENABLE_TEST_HOOK === 'true'` and verified completely
 * tree-shaken from production bundles by `scripts/verify-prod-bundle.mjs`.
 */
import type { GameApp } from '../app';
import { type GameState } from '../game';
import {
  createLeaderboardRepository,
  type Database,
  type LeaderboardEntry,
} from '../storage';

/** Query parameter enabling bare canvas-only mode for board entity tests. */
export const BOARD_ONLY_QUERY_PARAM = 'e2e=board';

/** Window CustomEvent name used by Playwright UI visual tests. */
export const APP_TEST_EVENT = 'app:test';

/** Window CustomEvent dispatched after an `app:test` async action completes. */
export const APP_TEST_DONE_EVENT = 'app:test:done';

/** Supported actions accepted by the quarantined `app:test` event bridge. */
export enum AppTestAction {
  APPLY_STATE = 'apply_state',
  SEED_LEADERBOARD = 'seed_leaderboard',
}

interface ApplyStateDetail {
  readonly action: AppTestAction.APPLY_STATE;
  readonly state: GameState;
}

interface SeedLeaderboardDetail {
  readonly action: AppTestAction.SEED_LEADERBOARD;
  readonly entries: readonly LeaderboardEntry[];
}

type AppTestDetail = ApplyStateDetail | SeedLeaderboardDetail;

/** Reports whether the current page URL requested bare canvas-only E2E mode. */
export function isBoardOnlyTestMode(search: string): boolean {
  return search.includes(BOARD_ONLY_QUERY_PARAM);
}

/** Narrow check that `value` is a recognized `AppTestDetail` payload. */
function isAppTestDetail(value: unknown): value is AppTestDetail {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const record = value as Record<string, unknown>;
  return (
    record.action === AppTestAction.APPLY_STATE ||
    record.action === AppTestAction.SEED_LEADERBOARD
  );
}

/**
 * Attaches the quarantined `app:test` listener on `target` so Playwright UI
 * tests can inject deterministic game states and leaderboard fixtures.
 */
export function attachAppTestHook(
  target: EventTarget,
  app: Pick<GameApp, 'applyExternalState'>,
  db: Database,
): () => void {
  const leaderboardRepo = createLeaderboardRepository(db);
  const handleEvent = (event: Event): void => {
    if (!(event instanceof CustomEvent) || !isAppTestDetail(event.detail)) {
      return;
    }
    const detail = event.detail;
    const run = async (): Promise<void> => {
      if (detail.action === AppTestAction.APPLY_STATE) {
        await app.applyExternalState(detail.state);
      } else {
        await leaderboardRepo.replaceAll(detail.entries);
      }
      target.dispatchEvent(new CustomEvent(APP_TEST_DONE_EVENT));
    };
    void run();
  };

  target.addEventListener(APP_TEST_EVENT, handleEvent);
  return () => {
    target.removeEventListener(APP_TEST_EVENT, handleEvent);
  };
}
