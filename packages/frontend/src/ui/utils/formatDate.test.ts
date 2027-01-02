/**
 * Unit tests for locale-aware UTC ISO-8601 date formatting and placeholders
 * (`src/ui/utils/formatDate.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { Locale, SUPPORTED_LOCALES } from 'src/i18n';

import {
  DATE_PLACEHOLDER,
  formatIsoDate,
  formatIsoDateMmDdYyyy,
  getDatePlaceholder,
} from './formatDate';

const INVALID_ISO_TIMESTAMPS = [
  '',
  'not-a-date',
  '12/22/2026',
  '2026-12-22',
  '2026-12-22T10:00:00+02:00',
  '2026-12-22T10:00:00+00:00',
  '2026-12-22t10:00:00Z',
  '2026-12-22T10:00:00z',
  '2026-02-31T10:00:00.000Z',
  '2025-02-29T10:00:00.000Z',
] as const;

const EXPECTED_DATE_LENGTH = 10;
const EXPECTED_DATE_DIGIT_COUNT = 8;
const SAMPLE_ISO_DATE = '2026-12-20T00:00:00.000Z';

describe('getDatePlaceholder', () => {
  it('returns compact locale-specific placeholders matching 10-char dates', () => {
    expect(getDatePlaceholder()).toBe('--/--/----');
    expect(getDatePlaceholder(Locale.EN)).toBe(DATE_PLACEHOLDER);
    expect(getDatePlaceholder(Locale.RU)).toBe('--.--.----');
    expect(getDatePlaceholder(Locale.ES)).toBe('--/--/----');
    expect(getDatePlaceholder(Locale.PT)).toBe('--/--/----');
    expect(getDatePlaceholder(Locale.DE)).toBe('--.--.----');
    expect(getDatePlaceholder(Locale.FR)).toBe('--/--/----');
  });

  for (const locale of SUPPORTED_LOCALES) {
    it(`matches 10-character formatIsoDate separator pattern for ${locale}`, () => {
      const placeholder = getDatePlaceholder(locale);
      const formatted = formatIsoDate(SAMPLE_ISO_DATE, locale);
      expect(placeholder).toHaveLength(EXPECTED_DATE_LENGTH);
      expect(formatted).toHaveLength(EXPECTED_DATE_LENGTH);
      expect(formatted.replace(/\D/g, '')).toHaveLength(
        EXPECTED_DATE_DIGIT_COUNT,
      );
      expect(placeholder).toBe(formatted.replace(/\d/g, '-'));
    });
  }

  it('rejects unsupported locales with RangeError', () => {
    expect(() => getDatePlaceholder('ja' as Locale)).toThrow(RangeError);
    expect(() => getDatePlaceholder('ja' as Locale)).toThrow(
      /Unsupported locale/,
    );
  });
});

describe('formatIsoDate', () => {
  it('formats ISO UTC timestamps as zero-padded MM/dd/yyyy for Locale.EN by default', () => {
    expect(formatIsoDate('2026-01-05T08:30:00.000Z')).toBe('01/05/2026');
    expect(formatIsoDate('2026-12-20T23:59:59Z', Locale.EN)).toBe('12/20/2026');
    expect(formatIsoDate('2026-06-15T00:00:00.000Z', Locale.EN)).toBe(
      '06/15/2026',
    );
    expect(formatIsoDate('2024-02-29T12:00:00.000Z', Locale.EN)).toBe(
      '02/29/2024',
    );
  });

  it('formats ISO UTC timestamps as compact numeric DD.MM.YYYY for Locale.RU', () => {
    expect(formatIsoDate('2026-01-05T08:30:00.000Z', Locale.RU)).toBe(
      '05.01.2026',
    );
    expect(formatIsoDate('2026-12-20T23:59:59Z', Locale.RU)).toBe('20.12.2026');
    expect(formatIsoDate('2026-06-15T00:00:00.000Z', Locale.RU)).toBe(
      '15.06.2026',
    );
    expect(formatIsoDate('2024-02-29T12:00:00.000Z', Locale.RU)).toBe(
      '29.02.2024',
    );
  });

  for (const [locale, formatLabel, jan, dec, leap] of [
    [Locale.ES, 'DD/MM/YYYY', '05/01/2026', '20/12/2026', '29/02/2024'],
    [Locale.PT, 'DD/MM/YYYY', '05/01/2026', '20/12/2026', '29/02/2024'],
    [Locale.FR, 'DD/MM/YYYY', '05/01/2026', '20/12/2026', '29/02/2024'],
    [Locale.DE, 'DD.MM.YYYY', '05.01.2026', '20.12.2026', '29.02.2024'],
  ] as const) {
    it(`formats ISO UTC timestamps as compact numeric ${formatLabel} for ${locale}`, () => {
      expect(formatIsoDate('2026-01-05T08:30:00.000Z', locale)).toBe(jan);
      expect(formatIsoDate('2026-12-20T23:59:59Z', locale)).toBe(dec);
      expect(formatIsoDate('2024-02-29T12:00:00.000Z', locale)).toBe(leap);
    });
  }

  for (const [locale, expected0042, expected0000, expected9999] of [
    [Locale.EN, '01/05/0042', '01/01/0000', '12/31/9999'],
    [Locale.RU, '05.01.0042', '01.01.0000', '31.12.9999'],
    [Locale.ES, '05/01/0042', '01/01/0000', '31/12/9999'],
    [Locale.PT, '05/01/0042', '01/01/0000', '31/12/9999'],
    [Locale.DE, '05.01.0042', '01.01.0000', '31.12.9999'],
    [Locale.FR, '05/01/0042', '01/01/0000', '31/12/9999'],
  ] as const) {
    it(`keeps fixed 10-character width across year boundaries for ${locale}`, () => {
      expect(formatIsoDate('0042-01-05T00:00:00.000Z', locale)).toBe(
        expected0042,
      );
      expect(formatIsoDate('0000-01-01T00:00:00.000Z', locale)).toBe(
        expected0000,
      );
      expect(formatIsoDate('9999-12-31T23:59:59.999Z', locale)).toBe(
        expected9999,
      );
    });
  }

  it('keeps fixed 10-character width across leap-year and century boundaries for EN and RU', () => {
    expect(formatIsoDate('0000-02-29T00:00:00.000Z', Locale.EN)).toBe(
      '02/29/0000',
    );
    expect(formatIsoDate('0000-02-29T00:00:00.000Z', Locale.RU)).toBe(
      '29.02.0000',
    );
    expect(formatIsoDate('0999-12-31T23:59:59.9Z', Locale.EN)).toBe(
      '12/31/0999',
    );
    expect(formatIsoDate('0999-12-31T23:59:59.9Z', Locale.RU)).toBe(
      '31.12.0999',
    );
    expect(formatIsoDate('1000-01-01T00:00:00.01Z', Locale.EN)).toBe(
      '01/01/1000',
    );
    expect(formatIsoDate('1000-01-01T00:00:00.01Z', Locale.RU)).toBe(
      '01.01.1000',
    );
  });

  for (const invalidTimestamp of INVALID_ISO_TIMESTAMPS) {
    it(`falls back to --/--/---- for default locale on ${JSON.stringify(invalidTimestamp)}`, () => {
      expect(formatIsoDate(invalidTimestamp)).toBe('--/--/----');
    });

    for (const locale of SUPPORTED_LOCALES) {
      it(`falls back to localized date placeholder for ${locale} on ${JSON.stringify(invalidTimestamp)}`, () => {
        expect(formatIsoDate(invalidTimestamp, locale)).toBe(
          getDatePlaceholder(locale),
        );
      });
    }
  }

  it('rejects unsupported locales with RangeError for valid and invalid dates', () => {
    expect(() =>
      formatIsoDate('2026-12-20T00:00:00.000Z', 'ja' as Locale),
    ).toThrow(RangeError);
    expect(() =>
      formatIsoDate('2026-12-20T00:00:00.000Z', 'ja' as Locale),
    ).toThrow(/Unsupported locale/);
    expect(() => formatIsoDate('not-a-date', 'ja' as Locale)).toThrow(
      RangeError,
    );
    expect(() => formatIsoDate('not-a-date', 'ja' as Locale)).toThrow(
      /Unsupported locale/,
    );
  });

  it('reuses cached Intl.DateTimeFormat instances without constructing on cache hits or invalid locales', () => {
    expect(formatIsoDate('2026-01-05T08:30:00.000Z', Locale.EN)).toBe(
      '01/05/2026',
    );
    expect(formatIsoDate('2026-01-05T08:30:00.000Z', Locale.RU)).toBe(
      '05.01.2026',
    );

    const originalDateTimeFormat = Intl.DateTimeFormat;
    const blockingDateTimeFormat = new Proxy(originalDateTimeFormat, {
      apply(): never {
        throw new Error('Unexpected Intl.DateTimeFormat call');
      },
      construct(): never {
        throw new Error('Unexpected Intl.DateTimeFormat construction');
      },
    });
    Intl.DateTimeFormat = blockingDateTimeFormat;
    try {
      expect(formatIsoDate('2026-12-20T23:59:59Z', Locale.EN)).toBe(
        '12/20/2026',
      );
      expect(formatIsoDate('2026-12-20T23:59:59Z', Locale.RU)).toBe(
        '20.12.2026',
      );
      expect(formatIsoDate('0042-01-05T00:00:00.000Z', Locale.RU)).toBe(
        '05.01.0042',
      );
      expect(() =>
        formatIsoDate('2026-12-20T23:59:59Z', 'ja' as Locale),
      ).toThrow(/Unsupported locale/);
    } finally {
      Intl.DateTimeFormat = originalDateTimeFormat;
    }
  });
});

describe('formatIsoDateMmDdYyyy', () => {
  it('formats ISO UTC timestamps as zero-padded MM/dd/yyyy in UTC', () => {
    expect(formatIsoDateMmDdYyyy('2026-01-05T08:30:00.000Z')).toBe(
      '01/05/2026',
    );
    expect(formatIsoDateMmDdYyyy('2026-12-22T23:59:59Z')).toBe('12/22/2026');
    expect(formatIsoDateMmDdYyyy('2026-06-15T00:00:00.000Z')).toBe(
      '06/15/2026',
    );
    expect(formatIsoDateMmDdYyyy('2024-02-29T12:00:00.000Z')).toBe(
      '02/29/2024',
    );
  });

  for (const invalidTimestamp of INVALID_ISO_TIMESTAMPS) {
    it(`returns --/--/---- placeholder for ${JSON.stringify(invalidTimestamp)}`, () => {
      expect(formatIsoDateMmDdYyyy(invalidTimestamp)).toBe(DATE_PLACEHOLDER);
    });
  }
});
