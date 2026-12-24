/**
 * Unit tests for UTC ISO-8601 to `MM/dd/yyyy` date formatting
 * (`src/ui/formatting/formatDate.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { DATE_PLACEHOLDER, formatIsoDateMmDdYyyy } from './formatDate';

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
    expect(formatIsoDateMmDdYyyy('')).toBe(DATE_PLACEHOLDER);
    expect(formatIsoDateMmDdYyyy('not-a-date')).toBe(DATE_PLACEHOLDER);
    expect(formatIsoDateMmDdYyyy('12/22/2026')).toBe(DATE_PLACEHOLDER);
    expect(formatIsoDateMmDdYyyy('2026-12-22T10:00:00+02:00')).toBe(
      DATE_PLACEHOLDER,
    );
    expect(formatIsoDateMmDdYyyy('2026-02-31T10:00:00.000Z')).toBe(
      DATE_PLACEHOLDER,
    );
    expect(formatIsoDateMmDdYyyy('2025-02-29T10:00:00.000Z')).toBe(
      DATE_PLACEHOLDER,
    );
  });
});
