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
    'es',
    'es-ES',
    'es-MX',
    'es-419',
    'es_AR.UTF-8',
    'ES-es',
  ]) {
    it(`normalizes Spanish tag ${JSON.stringify(tag)} to Locale.ES`, () => {
      expect(matchLocaleTag(tag)).toBe(Locale.ES);
    });
  }

  for (const tag of ['pt', 'pt-BR', 'pt-PT', 'pt_BR.UTF-8', 'PT-br']) {
    it(`normalizes Portuguese tag ${JSON.stringify(tag)} to Locale.PT`, () => {
      expect(matchLocaleTag(tag)).toBe(Locale.PT);
    });
  }

  for (const tag of ['de', 'de-DE', 'de-AT', 'de-CH', 'de_DE.UTF-8@euro']) {
    it(`normalizes German tag ${JSON.stringify(tag)} to Locale.DE`, () => {
      expect(matchLocaleTag(tag)).toBe(Locale.DE);
    });
  }

  for (const tag of ['fr', 'fr-FR', 'fr-CA', 'fr_CA.UTF-8', 'FR-fr']) {
    it(`normalizes French tag ${JSON.stringify(tag)} to Locale.FR`, () => {
      expect(matchLocaleTag(tag)).toBe(Locale.FR);
    });
  }

  for (const tag of [
    '',
    '   ',
    'ja',
    'ja-JP',
    'ja_JP',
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
    expect(
      resolveInitialLocale({
        savedLocale: 'es-419',
        navigatorLanguages: ['en-US'],
      }),
    ).toBe(Locale.ES);
    expect(
      resolveInitialLocale({
        savedLocale: 'fr-CA',
        navigatorLanguages: ['en-US'],
      }),
    ).toBe(Locale.FR);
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
        savedLocale: 'ja-JP',
        navigatorLanguages: ['ru-Cyrl-RU'],
      }),
    ).toBe(Locale.RU);
  });

  it('selects the first supported locale in navigatorLanguages order', () => {
    expect(
      resolveInitialLocale({
        navigatorLanguages: ['ja-JP', 'ja', 'ru-RU', 'en-US'],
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
    expect(
      resolveInitialLocale({
        navigatorLanguages: ['ja-JP', 'pt-BR', 'en-US'],
      }),
    ).toBe(Locale.PT);
    expect(
      resolveInitialLocale({
        navigatorLanguages: ['ja-JP', 'de-AT', 'fr-CA'],
      }),
    ).toBe(Locale.DE);
    expect(
      resolveInitialLocale({
        navigatorLanguages: ['es-MX', 'en-US'],
      }),
    ).toBe(Locale.ES);
    expect(
      resolveInitialLocale({
        navigatorLanguages: ['fr-CA', 'en-US'],
      }),
    ).toBe(Locale.FR);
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
        savedLocale: 'ja',
        navigatorLanguages: ['', '  ', 'ja-JP', 'ja_JP', 'ja'],
      }),
    ).toBe(Locale.EN);
  });
});
