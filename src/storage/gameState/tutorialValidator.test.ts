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

const MALFORMED_TUTORIAL_RECORDS: readonly unknown[] = [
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

const INVALID_TUTORIAL_FLAGS: readonly unknown[] = [
  undefined,
  null,
  'true',
  'false',
  1,
  0,
  {},
  [],
];

/** Formats an arbitrary test input for readable parameterized test titles. */
function formatCase(value: unknown): string {
  return JSON.stringify(value) ?? 'undefined';
}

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

  for (const raw of NON_RECORD_VALUES) {
    it(`returns false for non-record ${formatCase(raw)}`, () => {
      expect(validateTutorialDismissed(raw)).toBe(false);
    });
  }

  for (const raw of MALFORMED_TUTORIAL_RECORDS) {
    it(`returns false for malformed record ${formatCase(raw)}`, () => {
      expect(validateTutorialDismissed(raw)).toBe(false);
    });
  }

  it('returns strict boolean flags unchanged', () => {
    expect(assertTutorialDismissedFlag(true)).toBe(true);
    expect(assertTutorialDismissedFlag(false)).toBe(false);
  });

  for (const bad of INVALID_TUTORIAL_FLAGS) {
    it(`rejects non-boolean flag ${formatCase(bad)} with RangeError`, () => {
      expect(() => assertTutorialDismissedFlag(bad)).toThrow(
        /boolean dismissed flag/,
      );
      expect(() => assertTutorialDismissedFlag(bad)).toThrow(RangeError);
    });
  }
});
