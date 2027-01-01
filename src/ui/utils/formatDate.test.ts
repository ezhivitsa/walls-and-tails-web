/**
 * Unit tests for locale-aware UTC ISO-8601 date formatting and placeholders
 * (`src/ui/utils/formatDate.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { Locale } from 'src/i18n';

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
  '2026-12-22T10:00:00+02:00',
  '2026-02-31T10:00:00.000Z',
  '2025-02-29T10:00:00.000Z',
] as const;

describe('getDatePlaceholder', () => {
  it('returns compact locale-specific placeholders matching 10-char dates', () => {
    expect(getDatePlaceholder()).toBe('--/--/----');
    expect(getDatePlaceholder(Locale.EN)).toBe(DATE_PLACEHOLDER);
    expect(getDatePlaceholder(Locale.RU)).toBe('--.--.----');
  });

  it('rejects unsupported locales with RangeError', () => {
    expect(() => getDatePlaceholder('fr' as Locale)).toThrow(RangeError);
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

  it('keeps fixed 10-character width for sub-1000 and 0000 UTC years', () => {
    expect(formatIsoDate('0042-01-05T00:00:00.000Z', Locale.EN)).toBe(
      '01/05/0042',
    );
    expect(formatIsoDate('0042-01-05T00:00:00.000Z', Locale.RU)).toBe(
      '05.01.0042',
    );
    expect(formatIsoDate('0000-01-01T00:00:00.000Z', Locale.EN)).toBe(
      '01/01/0000',
    );
    expect(formatIsoDate('0000-01-01T00:00:00.000Z', Locale.RU)).toBe(
      '01.01.0000',
    );
  });

  it('falls back to the localized date placeholder for invalid timestamps', () => {
    for (const invalidTimestamp of INVALID_ISO_TIMESTAMPS) {
      expect(formatIsoDate(invalidTimestamp)).toBe('--/--/----');
      expect(formatIsoDate(invalidTimestamp, Locale.EN)).toBe('--/--/----');
      expect(formatIsoDate(invalidTimestamp, Locale.RU)).toBe('--.--.----');
    }
  });

  it('rejects unsupported locales with RangeError for valid and invalid dates', () => {
    expect(() =>
      formatIsoDate('2026-12-20T00:00:00.000Z', 'fr' as Locale),
    ).toThrow(RangeError);
    expect(() => formatIsoDate('not-a-date', 'fr' as Locale)).toThrow(
      RangeError,
    );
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

  it('returns --/--/---- placeholder for malformed or rolled-over dates', () => {
    for (const invalidTimestamp of INVALID_ISO_TIMESTAMPS) {
      expect(formatIsoDateMmDdYyyy(invalidTimestamp)).toBe(DATE_PLACEHOLDER);
    }
  });
});
