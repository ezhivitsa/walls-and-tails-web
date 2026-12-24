/**
 * Unit tests for Main Menu `Continue Game` enablement rules
 * (`src/ui/formatting/menuState.ts`).
 */
import { describe, expect, it } from 'bun:test';

import {
  UI_GAME_OVER_STATE,
  UI_MIDGAME_STATE,
  UI_ZERO_SCORE_STATE,
} from '../testing/testData';
import { canContinueSavedGame } from './menuState';

describe('canContinueSavedGame', () => {
  it('enables Continue when a PLAYING run has active steps (even score 0)', () => {
    expect(canContinueSavedGame(UI_ZERO_SCORE_STATE)).toBe(true);
    expect(canContinueSavedGame(UI_MIDGAME_STATE)).toBe(true);
  });

  it('disables Continue when null, steps empty, or GAME_OVER', () => {
    const emptySteps = { ...UI_ZERO_SCORE_STATE, steps: [] };
    expect(canContinueSavedGame(null)).toBe(false);
    expect(canContinueSavedGame(emptySteps)).toBe(false);
    expect(canContinueSavedGame(UI_GAME_OVER_STATE)).toBe(false);
  });
});
