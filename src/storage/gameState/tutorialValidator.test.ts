/**
 * Unit tests for tutorial dismissal record validation and mapping
 * (`src/storage/gameState/tutorialValidator.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { NON_RECORD_VALUES } from '../testing/testData';
import { TUTORIAL_RECORD_VERSION } from '../types';
import {
  assertTutorialDismissedFlag,
  createTutorialDismissalRecord,
  validateTutorialDismissed,
} from './tutorialValidator';

describe('tutorialValidator', () => {
  it('builds a valid v1 dismissal record that passes validation', () => {
    const record = createTutorialDismissalRecord();
    expect(record).toEqual({
      version: TUTORIAL_RECORD_VERSION,
      dismissed: true,
    });
    expect(validateTutorialDismissed(record)).toBe(true);
    expect(validateTutorialDismissed({ ...record, extra: 'ignored' })).toBe(
      true,
    );
  });

  it('returns false for missing, non-record, wrong-version, or non-true raw values', () => {
    for (const raw of NON_RECORD_VALUES) {
      expect(validateTutorialDismissed(raw)).toBe(false);
    }

    const malformedRecords: readonly unknown[] = [
      {},
      { version: 0, dismissed: true },
      { version: 2, dismissed: true },
      { version: '1', dismissed: true },
      { version: undefined, dismissed: true },
      { version: TUTORIAL_RECORD_VERSION, dismissed: false },
      { version: TUTORIAL_RECORD_VERSION, dismissed: 'true' },
      { version: TUTORIAL_RECORD_VERSION, dismissed: 1 },
      { version: TUTORIAL_RECORD_VERSION, dismissed: null },
      { version: TUTORIAL_RECORD_VERSION },
    ];
    for (const raw of malformedRecords) {
      expect(validateTutorialDismissed(raw)).toBe(false);
    }
  });

  it('validates strict booleans and rejects non-booleans with RangeError', () => {
    expect(assertTutorialDismissedFlag(true)).toBe(true);
    expect(assertTutorialDismissedFlag(false)).toBe(false);

    const invalidFlags: readonly unknown[] = [
      undefined,
      null,
      'true',
      'false',
      1,
      0,
      {},
      [],
    ];
    for (const bad of invalidFlags) {
      expect(() => assertTutorialDismissedFlag(bad)).toThrow(
        /boolean dismissed flag/,
      );
      expect(() => assertTutorialDismissedFlag(bad)).toThrow(RangeError);
    }
  });
});
