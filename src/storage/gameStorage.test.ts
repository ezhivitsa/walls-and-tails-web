import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';

import {
  canMove,
  Direction,
  GameStatus,
  isBoardConnected,
  isValidWallGraph,
  move,
} from 'src/game';

import { createGameStorage } from './gameStorage';
import {
  DISCONNECTED_BLOCK_WALLS,
  VALID_GAME_OVER_STATE,
  VALID_MIDGAME_STATE,
  VALID_ZERO_SCORE_STATE,
} from './testing/testData';
import { FakeStorage, StorageFailureMode } from './testing/testUtils';
import { MAX_LEADERBOARD_ENTRIES, StorageKey } from './types';

const BASE_UTC_MS = Date.UTC(
  /* year= */ 2026,
  /* monthIndex= */ 11,
  /* date= */ 22,
  /* hours= */ 12,
  /* minutes= */ 0,
  /* seconds= */ 0,
);

afterEach(() => {
  mock.restore();
});

describe('createGameStorage active run persistence and graph resume', () => {
  it('saves, resumes, and rebuilds torus connectivity across reload', () => {
    const backend = new FakeStorage();
    const sessionA = createGameStorage({ storage: backend });

    expect(sessionA.hasSavedGame()).toBe(false);
    expect(sessionA.loadSavedGame()).toBeNull();

    sessionA.saveGameState(VALID_MIDGAME_STATE);
    expect(sessionA.hasSavedGame()).toBe(true);

    // Simulate a full page reload with a fresh GameStorage over the same store.
    const sessionB = createGameStorage({ storage: backend });
    const restored = sessionB.loadSavedGame();

    expect(restored).toEqual(VALID_MIDGAME_STATE);
    if (!restored) {
      return;
    }

    // Torus connectivity and wall-blocking graph operate on restored state.
    expect(isBoardConnected(restored.activeWalls)).toBe(true);
    expect(isValidWallGraph(restored.activeWalls)).toBe(true);
    // Active head is (5, 0); wrap-wall TOP at (0, 0) blocks stepping DOWN.
    expect(canMove(restored, Direction.DOWN)).toBe(false);
    expect(canMove(restored, Direction.RIGHT)).toBe(true);

    const afterStep = move(restored, Direction.RIGHT);
    expect(afterStep.steps[3]).toEqual({ cell: { row: 5, col: 1 }, number: 1 });
    expect(afterStep.status).toBe(GameStatus.PLAYING);
  });

  it('reports hasSavedGame() true even when active run has score === 0', () => {
    const backend = new FakeStorage();
    const storage = createGameStorage({ storage: backend });

    storage.saveGameState(VALID_ZERO_SCORE_STATE);

    expect(storage.hasSavedGame()).toBe(true);
    expect(storage.loadSavedGame()).toEqual(VALID_ZERO_SCORE_STATE);
  });

  it('clears saved state when saveGameState receives GAME_OVER', () => {
    const backend = new FakeStorage();
    const storage = createGameStorage({ storage: backend });

    storage.saveGameState(VALID_MIDGAME_STATE);
    expect(storage.hasSavedGame()).toBe(true);

    storage.saveGameState(VALID_GAME_OVER_STATE);

    expect(storage.hasSavedGame()).toBe(false);
    expect(backend.peekRaw(StorageKey.GAME_STATE)).toBeNull();
    // saveGameState is idempotent and never double-logs leaderboard scores.
    expect(storage.loadLeaderboard()).toEqual([]);
  });
});

describe('createGameStorage leaderboard and atomic lifecycle archiving', () => {
  it('clears run and logs > 0 score on recordGameOver, skipping 0', () => {
    const dateSpy = spyOn(Date, 'now').mockReturnValue(BASE_UTC_MS);
    const backend = new FakeStorage();
    const storage = createGameStorage({ storage: backend });

    storage.saveGameState(VALID_MIDGAME_STATE);
    const result = storage.recordGameOver(VALID_GAME_OVER_STATE);

    expect(storage.hasSavedGame()).toBe(false);
    expect(result).toEqual({
      archivedScore: VALID_GAME_OVER_STATE.score,
      leaderboard: [
        {
          score: VALID_GAME_OVER_STATE.score,
          endedAt: new Date(BASE_UTC_MS).toISOString(),
        },
      ],
    });

    // Zero-score Game Over clears saved run without appending to leaderboard.
    storage.saveGameState(VALID_ZERO_SCORE_STATE);
    const zeroOver = { ...VALID_GAME_OVER_STATE, score: 0 };
    const zeroResult = storage.recordGameOver(zeroOver);

    expect(storage.hasSavedGame()).toBe(false);
    expect(zeroResult.archivedScore).toBeNull();
    expect(zeroResult.leaderboard).toHaveLength(1);
    expect(dateSpy).toHaveBeenCalledTimes(1);
  });

  it('throws RangeError if recordGameOver gets a PLAYING state', () => {
    const storage = createGameStorage({ storage: new FakeStorage() });

    expect(() => storage.recordGameOver(VALID_MIDGAME_STATE)).toThrow(
      RangeError,
    );
  });

  it('atomically archives unfinished score on Reload / New Game', () => {
    let nowMs = BASE_UTC_MS;
    spyOn(Date, 'now').mockImplementation(() => {
      nowMs += 60_000;
      return nowMs;
    });
    const backend = new FakeStorage();
    const storage = createGameStorage({ storage: backend });

    storage.saveGameState(VALID_MIDGAME_STATE);
    const firstReset = storage.startNewRun(VALID_ZERO_SCORE_STATE);

    expect(firstReset.archivedScore).toBe(VALID_MIDGAME_STATE.score);
    expect(firstReset.leaderboard).toHaveLength(1);
    expect(storage.loadSavedGame()).toEqual(VALID_ZERO_SCORE_STATE);

    // Simulated browser refresh + repeated New Game/Reload must not double-log.
    const reloadedStorage = createGameStorage({ storage: backend });
    const secondReset = reloadedStorage.startNewRun(VALID_ZERO_SCORE_STATE);

    expect(secondReset.archivedScore).toBeNull();
    expect(secondReset.leaderboard).toHaveLength(1);
    expect(reloadedStorage.loadLeaderboard()).toEqual(firstReset.leaderboard);
  });

  it('atomically archives and clears saved run via abandonSavedGame()', () => {
    spyOn(Date, 'now').mockReturnValue(BASE_UTC_MS);
    const backend = new FakeStorage();
    const storage = createGameStorage({ storage: backend });

    storage.saveGameState(VALID_MIDGAME_STATE);
    const first = storage.abandonSavedGame();
    const second = storage.abandonSavedGame();

    expect(first.archivedScore).toBe(VALID_MIDGAME_STATE.score);
    expect(second.archivedScore).toBeNull();
    expect(storage.hasSavedGame()).toBe(false);
    expect(storage.loadLeaderboard()).toHaveLength(1);
  });

  it('does not double-log on Try Again after recordGameOver', () => {
    spyOn(Date, 'now').mockReturnValue(BASE_UTC_MS);
    const backend = new FakeStorage();
    const storage = createGameStorage({ storage: backend });

    storage.saveGameState(VALID_MIDGAME_STATE);
    storage.recordGameOver(VALID_GAME_OVER_STATE);
    const tryAgain = storage.startNewRun(VALID_ZERO_SCORE_STATE);

    expect(tryAgain.archivedScore).toBeNull();
    expect(storage.loadLeaderboard()).toHaveLength(1);
    expect(storage.loadSavedGame()).toEqual(VALID_ZERO_SCORE_STATE);
  });

  it('validates nextState in startNewRun before mutating storage', () => {
    const backend = new FakeStorage();
    const storage = createGameStorage({ storage: backend });
    const invalidNext = {
      ...VALID_ZERO_SCORE_STATE,
      activeWalls: DISCONNECTED_BLOCK_WALLS,
    };

    storage.saveGameState(VALID_MIDGAME_STATE);

    expect(() => storage.startNewRun(invalidNext)).toThrow(RangeError);
    expect(storage.loadSavedGame()).toEqual(VALID_MIDGAME_STATE);
    expect(storage.loadLeaderboard()).toEqual([]);
  });

  it('keeps Top 10 stable descending scores and skips score === 0', () => {
    let tick = 0;
    spyOn(Date, 'now').mockImplementation(() => {
      tick += 1;
      return BASE_UTC_MS + tick * 1_000;
    });
    const storage = createGameStorage({ storage: new FakeStorage() });

    expect(storage.recordScore(/* score= */ 0)).toEqual([]);

    const scores = [5, 10, 5, 30, 20, 15, 25, 40, 35, 50, 45, 5];
    for (const score of scores) {
      storage.recordScore(score);
    }

    const board = storage.loadLeaderboard();
    expect(board).toHaveLength(MAX_LEADERBOARD_ENTRIES);
    expect(board.map((entry) => entry.score)).toEqual([
      50, 45, 40, 35, 30, 25, 20, 15, 10, 5,
    ]);
    // The 10th-place score 5 must be the earliest one recorded (tick 1).
    expect(board[9]?.endedAt).toBe(new Date(BASE_UTC_MS + 1_000).toISOString());
  });
});

describe('createGameStorage corruption and quota-failure resilience', () => {
  it('falls back cleanly on corrupt JSON and version mismatches', () => {
    const backend = new FakeStorage({
      [StorageKey.GAME_STATE]: '{"version":99,"score":5}',
      [StorageKey.LEADERBOARD]: '{corrupt',
    });
    const storage = createGameStorage({ storage: backend });

    expect(storage.hasSavedGame()).toBe(false);
    expect(storage.loadSavedGame()).toBeNull();
    expect(storage.loadLeaderboard()).toEqual([]);

    // Abandoning a corrupt key cleans it up without throwing or logging.
    const abandoned = storage.abandonSavedGame();
    expect(abandoned).toEqual({ archivedScore: null, leaderboard: [] });
    expect(backend.peekRaw(StorageKey.GAME_STATE)).toBeNull();
  });

  it('prevents refresh double-logging even on QuotaExceededError', () => {
    spyOn(Date, 'now').mockReturnValue(BASE_UTC_MS);
    const backend = new FakeStorage();
    const storage = createGameStorage({ storage: backend });

    // Persist an active run before storage fills up.
    storage.saveGameState(VALID_MIDGAME_STATE);
    backend.setFailureMode(StorageFailureMode.QUOTA_EXCEEDED_ON_SET);

    // startNewRun removes GAME_STATE from primary BEFORE writing leaderboard
    // and nextState, so the old run is cleared on primary even on quota error.
    const result = storage.startNewRun(VALID_ZERO_SCORE_STATE);

    expect(result.archivedScore).toBe(VALID_MIDGAME_STATE.score);
    expect(result.leaderboard).toHaveLength(1);
    expect(storage.loadSavedGame()).toEqual(VALID_ZERO_SCORE_STATE);
    expect(backend.peekRaw(StorageKey.GAME_STATE)).toBeNull();

    // After a simulated page reload, the old run cannot be resurrected.
    backend.setFailureMode(StorageFailureMode.NONE);
    const reloaded = createGameStorage({ storage: backend });
    expect(reloaded.loadSavedGame()).toBeNull();
  });

  it('continues operating in memory when storage throws on every call', () => {
    spyOn(Date, 'now').mockReturnValue(BASE_UTC_MS);
    const blocked = new FakeStorage({}, StorageFailureMode.THROW_ON_ALL);
    const storage = createGameStorage({ storage: blocked });

    storage.saveGameState(VALID_MIDGAME_STATE);
    expect(storage.hasSavedGame()).toBe(true);
    expect(storage.loadSavedGame()).toEqual(VALID_MIDGAME_STATE);

    const archived = storage.startNewRun(VALID_ZERO_SCORE_STATE);
    expect(archived.archivedScore).toBe(VALID_MIDGAME_STATE.score);
    expect(storage.loadLeaderboard()).toHaveLength(1);
    expect(storage.loadSavedGame()).toEqual(VALID_ZERO_SCORE_STATE);
  });
});
