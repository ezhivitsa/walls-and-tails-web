/**
 * Unit tests for user preference validators and record builders
 * (`src/storage/preferences/preferencesValidator.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { Locale } from 'src/i18n';
import {
  LOCALE_PREFERENCE_RECORD_VERSION,
  SOUND_PREFERENCE_RECORD_VERSION,
} from 'src/storage/types';

import {
  assertSoundEnabledFlag,
  createLocalePreferenceRecord,
  createSoundPreferenceRecord,
  DEFAULT_SOUND_ENABLED,
  readExactSoundPreference,
  validateSavedLocale,
  validateSoundEnabled,
} from './preferencesValidator';

/** Formats an arbitrary test input into a stable, readable case label. */
function formatValueLabel(value: unknown): string {
  return value === undefined ? 'undefined' : JSON.stringify(value);
}

const MALFORMED_LOCALE_RECORDS: readonly unknown[] = [
  undefined,
  null,
  'en',
  42,
  [],
  {},
  { version: 1 },
  { version: 1, locale: 'EN' },
  { version: 1, locale: 'en-US' },
  { version: 1, locale: ' ru ' },
  { version: 1, locale: 'ja' },
  { version: 1, locale: 123 },
  { version: 2, locale: Locale.RU },
  { version: '1', locale: Locale.EN },
];

const INVALID_LOCALE_INPUTS: readonly unknown[] = [
  undefined,
  null,
  '',
  'EN',
  'ru-RU',
  'ja',
  1,
  {},
];

const MALFORMED_SOUND_RECORDS: readonly unknown[] = [
  undefined,
  null,
  false,
  'false',
  0,
  [],
  {},
  { version: 1 },
  { version: 1, enabled: 'false' },
  { version: 1, enabled: 0 },
  { version: 1, enabled: null },
  { version: 2, enabled: false },
  { version: '1', enabled: false },
];

const INVALID_SOUND_INPUTS: readonly unknown[] = [
  undefined,
  null,
  'true',
  'false',
  0,
  1,
  {},
];

describe('preferencesValidator', () => {
  describe('locale preference validation', () => {
    it('accepts valid v1 canonical locale records', () => {
      expect(
        validateSavedLocale({
          version: LOCALE_PREFERENCE_RECORD_VERSION,
          locale: Locale.EN,
        }),
      ).toBe(Locale.EN);
      expect(
        validateSavedLocale({
          version: LOCALE_PREFERENCE_RECORD_VERSION,
          locale: Locale.RU,
        }),
      ).toBe(Locale.RU);
    });

    for (const raw of MALFORMED_LOCALE_RECORDS) {
      it(`returns null for malformed locale record ${formatValueLabel(raw)}`, () => {
        expect(validateSavedLocale(raw)).toBeNull();
      });
    }

    it('builds validated v1 locale records', () => {
      expect(createLocalePreferenceRecord(Locale.RU)).toEqual({
        version: LOCALE_PREFERENCE_RECORD_VERSION,
        locale: Locale.RU,
      });
    });

    for (const invalid of INVALID_LOCALE_INPUTS) {
      it(`rejects invalid locale input ${formatValueLabel(invalid)}`, () => {
        expect(() => createLocalePreferenceRecord(invalid as Locale)).toThrow(
          RangeError,
        );
      });
    }
  });

  describe('sound preference validation', () => {
    it('accepts valid v1 boolean sound records', () => {
      expect(
        readExactSoundPreference({
          version: SOUND_PREFERENCE_RECORD_VERSION,
          enabled: false,
        }),
      ).toBe(false);
      expect(
        readExactSoundPreference({
          version: SOUND_PREFERENCE_RECORD_VERSION,
          enabled: true,
        }),
      ).toBe(true);
      expect(
        validateSoundEnabled({
          version: SOUND_PREFERENCE_RECORD_VERSION,
          enabled: false,
        }),
      ).toBe(false);
      expect(
        validateSoundEnabled({
          version: SOUND_PREFERENCE_RECORD_VERSION,
          enabled: true,
        }),
      ).toBe(true);
    });

    it('defaults DEFAULT_SOUND_ENABLED to true', () => {
      expect(DEFAULT_SOUND_ENABLED).toBe(true);
    });

    for (const raw of MALFORMED_SOUND_RECORDS) {
      it(`falls back for malformed sound record ${formatValueLabel(raw)}`, () => {
        expect(readExactSoundPreference(raw)).toBeNull();
        expect(validateSoundEnabled(raw)).toBe(DEFAULT_SOUND_ENABLED);
      });
    }

    it('builds validated v1 sound records', () => {
      expect(createSoundPreferenceRecord(false)).toEqual({
        version: SOUND_PREFERENCE_RECORD_VERSION,
        enabled: false,
      });
      expect(assertSoundEnabledFlag(true)).toBe(true);
    });

    for (const invalid of INVALID_SOUND_INPUTS) {
      it(`rejects non-boolean sound flag ${formatValueLabel(invalid)}`, () => {
        expect(() => assertSoundEnabledFlag(invalid)).toThrow(RangeError);
        expect(() =>
          createSoundPreferenceRecord(invalid as unknown as boolean),
        ).toThrow(RangeError);
      });
    }
  });
});
