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
  assertValidLocale,
  createLocalePreferenceRecord,
  createSoundPreferenceRecord,
  DEFAULT_SOUND_ENABLED,
  validateSavedLocale,
  validateSoundEnabled,
} from './preferencesValidator';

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

    it('returns null for missing, corrupt, non-canonical, or wrong-version locale records', () => {
      for (const raw of [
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
        { version: 1, locale: 'fr' },
        { version: 1, locale: 123 },
        { version: 2, locale: Locale.RU },
        { version: '1', locale: Locale.EN },
      ]) {
        expect(validateSavedLocale(raw)).toBeNull();
      }
    });

    it('builds validated v1 locale records and rejects invalid inputs', () => {
      expect(createLocalePreferenceRecord(Locale.RU)).toEqual({
        version: LOCALE_PREFERENCE_RECORD_VERSION,
        locale: Locale.RU,
      });
      expect(assertValidLocale(Locale.EN)).toBe(Locale.EN);

      for (const invalid of [undefined, null, '', 'EN', 'ru-RU', 'de', 1, {}]) {
        expect(() => assertValidLocale(invalid)).toThrow(RangeError);
        expect(() => createLocalePreferenceRecord(invalid as Locale)).toThrow(
          RangeError,
        );
      }
    });
  });

  describe('sound preference validation', () => {
    it('accepts valid v1 boolean sound records', () => {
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

    it('falls back to DEFAULT_SOUND_ENABLED on missing, corrupt, or wrong-version records', () => {
      expect(DEFAULT_SOUND_ENABLED).toBe(true);
      for (const raw of [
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
      ]) {
        expect(validateSoundEnabled(raw)).toBe(DEFAULT_SOUND_ENABLED);
      }
    });

    it('builds validated v1 sound records and rejects non-boolean flags', () => {
      expect(createSoundPreferenceRecord(false)).toEqual({
        version: SOUND_PREFERENCE_RECORD_VERSION,
        enabled: false,
      });
      expect(assertSoundEnabledFlag(true)).toBe(true);

      for (const invalid of [undefined, null, 'true', 'false', 0, 1, {}]) {
        expect(() => assertSoundEnabledFlag(invalid)).toThrow(RangeError);
        expect(() =>
          createSoundPreferenceRecord(invalid as unknown as boolean),
        ).toThrow(RangeError);
      }
    });
  });
});
