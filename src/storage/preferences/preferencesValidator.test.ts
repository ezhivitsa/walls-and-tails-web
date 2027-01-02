/**
 * Unit tests for user preference validators and record builders
 * (`src/storage/preferences/preferencesValidator.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { Locale } from 'src/i18n';
import {
  ANALYTICS_CONSENT_RECORD_VERSION,
  LOCALE_PREFERENCE_RECORD_VERSION,
  SOUND_PREFERENCE_RECORD_VERSION,
} from 'src/storage/types';

import {
  assertAnalyticsConsentFlag,
  assertSoundEnabledFlag,
  createAnalyticsConsentRecord,
  createLocalePreferenceRecord,
  createSoundPreferenceRecord,
  DEFAULT_SOUND_ENABLED,
  readExactAnalyticsConsent,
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

const MALFORMED_CONSENT_RECORDS: readonly unknown[] = [
  undefined,
  null,
  true,
  false,
  'true',
  0,
  [],
  {},
  { version: 1 },
  { version: 1, granted: 'true' },
  { version: 1, granted: 1 },
  { version: 1, granted: null },
  { version: 2, granted: true },
  { version: '1', granted: true },
];

describe('preferencesValidator', () => {
  describe('locale preference validation', () => {
    for (const locale of Object.values(Locale)) {
      it(`builds and accepts a valid v1 canonical locale record for ${locale}`, () => {
        const record = createLocalePreferenceRecord(locale);
        expect(record).toEqual({
          version: LOCALE_PREFERENCE_RECORD_VERSION,
          locale,
        });
        expect(validateSavedLocale(record)).toBe(locale);
      });
    }

    for (const raw of MALFORMED_LOCALE_RECORDS) {
      it(`returns null for malformed locale record ${formatValueLabel(raw)}`, () => {
        expect(validateSavedLocale(raw)).toBeNull();
      });
    }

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

  describe('analytics consent preference validation', () => {
    it('accepts valid v1 boolean analytics consent records', () => {
      expect(
        readExactAnalyticsConsent({
          version: ANALYTICS_CONSENT_RECORD_VERSION,
          granted: true,
        }),
      ).toBe(true);
      expect(
        readExactAnalyticsConsent({
          version: ANALYTICS_CONSENT_RECORD_VERSION,
          granted: false,
        }),
      ).toBe(false);
    });

    for (const raw of MALFORMED_CONSENT_RECORDS) {
      it(`returns null for malformed analytics consent record ${formatValueLabel(raw)}`, () => {
        expect(readExactAnalyticsConsent(raw)).toBeNull();
      });
    }

    it('builds validated v1 analytics consent records', () => {
      expect(createAnalyticsConsentRecord(true)).toEqual({
        version: ANALYTICS_CONSENT_RECORD_VERSION,
        granted: true,
      });
      expect(createAnalyticsConsentRecord(false)).toEqual({
        version: ANALYTICS_CONSENT_RECORD_VERSION,
        granted: false,
      });
      expect(assertAnalyticsConsentFlag(false)).toBe(false);
    });

    for (const invalid of INVALID_SOUND_INPUTS) {
      it(`rejects non-boolean analytics consent flag ${formatValueLabel(invalid)}`, () => {
        expect(() => assertAnalyticsConsentFlag(invalid)).toThrow(RangeError);
        expect(() =>
          createAnalyticsConsentRecord(invalid as unknown as boolean),
        ).toThrow(RangeError);
      });
    }
  });
});
