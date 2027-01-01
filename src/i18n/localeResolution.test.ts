/**
 * Unit tests for BCP-47 locale tag normalization and startup locale resolution
 * (`src/i18n/localeResolution.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { DEFAULT_LOCALE } from './localeMetadata';
import { matchLocaleTag, resolveInitialLocale } from './localeResolution';
import { Locale } from './types';

describe('matchLocaleTag', () => {
  for (const tag of [
    'ru',
    'ru-RU',
    'ru_RU',
    'ru.UTF-8',
    'ru_RU.UTF-8',
    'ru_RU.UTF-8@euro',
    'ru-Cyrl-RU',
    'RU-ru',
    '  ru-RU  ',
    'ru_BY',
  ]) {
    it(`normalizes Russian tag ${JSON.stringify(tag)} to Locale.RU`, () => {
      expect(matchLocaleTag(tag)).toBe(Locale.RU);
    });
  }

  for (const tag of [
    'en',
    'en-US',
    'en-GB',
    'EN_US',
    'en_US.UTF-8',
    'en@boldquot',
    'en-Latn-US',
    'en-US-x-twain',
    ' en ',
  ]) {
    it(`normalizes English tag ${JSON.stringify(tag)} to Locale.EN`, () => {
      expect(matchLocaleTag(tag)).toBe(Locale.EN);
    });
  }

  for (const tag of [
    '',
    '   ',
    'fr',
    'fr-FR',
    'de-DE',
    'uk-UA',
    'russian',
    'eng',
    '-ru',
    '_en',
    'ru-',
    'ru--RU',
    'ru___',
    'ru-!!!',
    'ru..UTF-8',
    'ru.',
    'ru@',
    'ru.UTF-8@',
    'ru-1',
    'x-ru',
    'C',
    'POSIX',
    'toString',
  ]) {
    it(`returns null for blank, malformed, or unsupported tag ${JSON.stringify(tag)}`, () => {
      expect(matchLocaleTag(tag)).toBeNull();
    });
  }
});

describe('resolveInitialLocale', () => {
  it('prioritizes valid savedLocale over navigatorLanguages', () => {
    expect(
      resolveInitialLocale({
        savedLocale: Locale.EN,
        navigatorLanguages: ['ru-RU', 'ru'],
      }),
    ).toBe(Locale.EN);
    expect(
      resolveInitialLocale({
        savedLocale: Locale.RU,
        navigatorLanguages: ['en-US', 'en-GB'],
      }),
    ).toBe(Locale.RU);
    expect(
      resolveInitialLocale({
        savedLocale: 'ru-RU',
        navigatorLanguages: ['en-US'],
      }),
    ).toBe(Locale.RU);
    expect(
      resolveInitialLocale({
        savedLocale: ' RU_ru.UTF-8 ',
        navigatorLanguages: ['en-US'],
      }),
    ).toBe(Locale.RU);
  });

  it('falls through to navigatorLanguages when savedLocale is null, blank, malformed, or unsupported', () => {
    expect(
      resolveInitialLocale({
        savedLocale: null,
        navigatorLanguages: ['ru-RU'],
      }),
    ).toBe(Locale.RU);
    expect(
      resolveInitialLocale({
        savedLocale: '   ',
        navigatorLanguages: ['ru_RU'],
      }),
    ).toBe(Locale.RU);
    expect(
      resolveInitialLocale({
        savedLocale: 'ru--RU',
        navigatorLanguages: ['en-US'],
      }),
    ).toBe(Locale.EN);
    expect(
      resolveInitialLocale({
        savedLocale: 'fr-FR',
        navigatorLanguages: ['ru-Cyrl-RU'],
      }),
    ).toBe(Locale.RU);
  });

  it('selects the first supported locale in navigatorLanguages order', () => {
    expect(
      resolveInitialLocale({
        navigatorLanguages: ['fr-FR', 'de-DE', 'ru-RU', 'en-US'],
      }),
    ).toBe(Locale.RU);
    expect(
      resolveInitialLocale({
        navigatorLanguages: ['ru.UTF-8', 'en-US'],
      }),
    ).toBe(Locale.RU);
    expect(
      resolveInitialLocale({
        navigatorLanguages: ['en@boldquot', 'ru-RU'],
      }),
    ).toBe(Locale.EN);
    expect(
      resolveInitialLocale({
        navigatorLanguages: ['ru--RU', 'ru-!!!', 'ru-', 'en-US'],
      }),
    ).toBe(Locale.EN);
    expect(
      resolveInitialLocale({
        navigatorLanguages: ['', '  ', 'en-GB', 'ru-RU'],
      }),
    ).toBe(Locale.EN);
    expect(
      resolveInitialLocale({
        navigatorLanguages: ['RU-ru'],
      }),
    ).toBe(Locale.RU);
  });

  it('falls back to DEFAULT_LOCALE (Locale.EN) for empty, null, or unsupported inputs', () => {
    expect(resolveInitialLocale()).toBe(DEFAULT_LOCALE);
    expect(resolveInitialLocale({})).toBe(Locale.EN);
    expect(
      resolveInitialLocale({ savedLocale: null, navigatorLanguages: [] }),
    ).toBe(Locale.EN);
    expect(
      resolveInitialLocale({ savedLocale: null, navigatorLanguages: null }),
    ).toBe(Locale.EN);
    expect(
      resolveInitialLocale({
        savedLocale: 'es',
        navigatorLanguages: ['', '  ', 'fr-FR', 'ja-JP', 'de'],
      }),
    ).toBe(Locale.EN);
  });
});
