import { describe, expect, it } from 'bun:test';

import { type GameState, GameStatus, TargetType, WallSide } from 'src/game';

import {
  CONNECTED_SAMPLE_WALLS,
  DEGREE_THREE_WALLS,
  DISCONNECTED_BLOCK_WALLS,
  MALFORMED_JSON_PAYLOADS,
  VALID_GAME_OVER_STATE,
  VALID_MIDGAME_STATE,
  VALID_ZERO_SCORE_STATE,
} from '../testing/testData';
import { GAME_STATE_SCHEMA_VERSION } from '../types';
import { deserializeGameState, serializeGameState } from './gameStateCodec';

/** Builds a raw v1 JSON object with optional field overrides for testing. */
function rawV1Payload(
  overrides: Readonly<Record<string, unknown>> = {},
): string {
  return JSON.stringify({
    version: GAME_STATE_SCHEMA_VERSION,
    score: VALID_MIDGAME_STATE.score,
    round: VALID_MIDGAME_STATE.round,
    startSteps: VALID_MIDGAME_STATE.startSteps,
    steps: VALID_MIDGAME_STATE.steps,
    target: VALID_MIDGAME_STATE.target,
    activeWalls: VALID_MIDGAME_STATE.activeWalls,
    ...overrides,
  });
}

describe('gameStateCodec', () => {
  it('round-trips valid PLAYING states and omits status in v1 JSON', () => {
    const rawMid = serializeGameState(VALID_MIDGAME_STATE);
    const parsedJson = JSON.parse(rawMid) as Record<string, unknown>;

    expect(parsedJson.version).toBe(GAME_STATE_SCHEMA_VERSION);
    expect('status' in parsedJson).toBe(false);
    expect(deserializeGameState(rawMid)).toEqual(VALID_MIDGAME_STATE);

    const rawZero = serializeGameState(VALID_ZERO_SCORE_STATE);
    expect(deserializeGameState(rawZero)).toEqual(VALID_ZERO_SCORE_STATE);
  });

  it('strips unexpected extra fields when reconstructing GameState', () => {
    const rawWithExtras = rawV1Payload({
      extraField: 'ignored',
      steps: [{ cell: { row: 2, col: 2, bonus: 1 }, number: 2, stray: true }],
      startSteps: 2,
    });

    const restored = deserializeGameState(rawWithExtras);

    expect(restored).toEqual({
      status: GameStatus.PLAYING,
      score: VALID_MIDGAME_STATE.score,
      round: VALID_MIDGAME_STATE.round,
      startSteps: 2,
      steps: [{ cell: { row: 2, col: 2 }, number: 2 }],
      target: VALID_MIDGAME_STATE.target,
      activeWalls: CONNECTED_SAMPLE_WALLS,
    });
  });

  for (const payload of MALFORMED_JSON_PAYLOADS) {
    it(`rejects malformed JSON ${JSON.stringify(payload)}`, () => {
      expect(deserializeGameState(payload)).toBeNull();
    });
  }

  it('returns null for null input', () => {
    expect(deserializeGameState(/* rawJson= */ null)).toBeNull();
  });

  it('rejects invalid score, round, and startSteps counters', () => {
    expect(deserializeGameState(rawV1Payload({ score: -1 }))).toBeNull();
    expect(deserializeGameState(rawV1Payload({ score: 1.5 }))).toBeNull();
    expect(deserializeGameState(rawV1Payload({ score: '7' }))).toBeNull();
    expect(deserializeGameState(rawV1Payload({ round: 0 }))).toBeNull();
    expect(deserializeGameState(rawV1Payload({ startSteps: 0 }))).toBeNull();
    expect(
      deserializeGameState(rawV1Payload({ version: undefined })),
    ).toBeNull();
  });

  it('rejects out-of-bounds or fractional coordinates across fields', () => {
    expect(
      deserializeGameState(
        rawV1Payload({
          startSteps: 2,
          steps: [{ cell: { row: -1, col: 0 }, number: 2 }],
        }),
      ),
    ).toBeNull();
    expect(
      deserializeGameState(
        rawV1Payload({
          startSteps: 2,
          steps: [{ cell: { row: 0, col: 6 }, number: 2 }],
        }),
      ),
    ).toBeNull();
    expect(
      deserializeGameState(
        rawV1Payload({
          target: { cell: { row: 6, col: 0 }, type: TargetType.ADD_WALL },
        }),
      ),
    ).toBeNull();
    expect(
      deserializeGameState(
        rawV1Payload({
          activeWalls: [{ row: 0, col: 1.5, side: WallSide.TOP }],
        }),
      ),
    ).toBeNull();
  });

  it('rejects bad wall sides, duplicates, degree > 2, and splits', () => {
    expect(
      deserializeGameState(
        rawV1Payload({ activeWalls: [{ row: 0, col: 0, side: 'bottom' }] }),
      ),
    ).toBeNull();
    expect(
      deserializeGameState(
        rawV1Payload({
          activeWalls: [
            { row: 0, col: 0, side: WallSide.TOP },
            { row: 0, col: 0, side: WallSide.TOP },
          ],
        }),
      ),
    ).toBeNull();
    expect(
      deserializeGameState(rawV1Payload({ activeWalls: DEGREE_THREE_WALLS })),
    ).toBeNull();
    expect(
      deserializeGameState(
        rawV1Payload({ activeWalls: DISCONNECTED_BLOCK_WALLS }),
      ),
    ).toBeNull();
  });

  it('rejects bad trails, wall-crossing steps, and target overlaps', () => {
    // Empty steps
    expect(deserializeGameState(rawV1Payload({ steps: [] }))).toBeNull();

    // Non-monotonic step numbers
    expect(
      deserializeGameState(
        rawV1Payload({
          startSteps: 3,
          steps: [
            { cell: { row: 2, col: 2 }, number: 3 },
            { cell: { row: 2, col: 3 }, number: 1 },
          ],
        }),
      ),
    ).toBeNull();

    // Duplicate step cells
    expect(
      deserializeGameState(
        rawV1Payload({
          startSteps: 3,
          steps: [
            { cell: { row: 2, col: 2 }, number: 3 },
            { cell: { row: 2, col: 3 }, number: 2 },
            { cell: { row: 2, col: 2 }, number: 1 },
          ],
        }),
      ),
    ).toBeNull();

    // Non-adjacent jump between consecutive steps
    expect(
      deserializeGameState(
        rawV1Payload({
          startSteps: 3,
          steps: [
            { cell: { row: 0, col: 0 }, number: 3 },
            { cell: { row: 3, col: 3 }, number: 2 },
          ],
        }),
      ),
    ).toBeNull();

    // Step crossing an active wall
    expect(
      deserializeGameState(
        rawV1Payload({
          startSteps: 3,
          steps: [
            { cell: { row: 2, col: 3 }, number: 3 },
            { cell: { row: 1, col: 3 }, number: 2 },
          ],
          activeWalls: [{ row: 2, col: 3, side: WallSide.TOP }],
        }),
      ),
    ).toBeNull();

    // Invalid target type or target overlapping trail
    expect(
      deserializeGameState(
        rawV1Payload({
          target: { cell: { row: 3, col: 3 }, type: 'UnknownTarget' },
        }),
      ),
    ).toBeNull();
    expect(
      deserializeGameState(
        rawV1Payload({
          target: { cell: { row: 0, col: 0 }, type: TargetType.ADD_WALL },
        }),
      ),
    ).toBeNull();
  });

  it('rejects snapshots that derive to GAME_OVER via isGameOver()', () => {
    const rawTrapped = JSON.stringify({
      version: GAME_STATE_SCHEMA_VERSION,
      score: VALID_GAME_OVER_STATE.score,
      round: VALID_GAME_OVER_STATE.round,
      startSteps: VALID_GAME_OVER_STATE.startSteps,
      steps: VALID_GAME_OVER_STATE.steps,
      target: VALID_GAME_OVER_STATE.target,
      activeWalls: VALID_GAME_OVER_STATE.activeWalls,
    });

    expect(deserializeGameState(rawTrapped)).toBeNull();
  });

  it('throws RangeError when serializing invalid or terminal states', () => {
    const emptySteps: GameState = { ...VALID_ZERO_SCORE_STATE, steps: [] };
    const disconnected: GameState = {
      ...VALID_ZERO_SCORE_STATE,
      activeWalls: DISCONNECTED_BLOCK_WALLS,
    };

    expect(() => serializeGameState(emptySteps)).toThrow(RangeError);
    expect(() => serializeGameState(disconnected)).toThrow(RangeError);
    expect(() => serializeGameState(VALID_GAME_OVER_STATE)).toThrow(RangeError);
  });
});
