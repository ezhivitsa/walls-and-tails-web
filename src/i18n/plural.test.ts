/**
 * Unit tests for cached `Intl.PluralRules` plural selection and Slavic/English
 * plural boundaries (`src/i18n/plural.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { getPluralCategory, selectPluralForm } from './plural';
import { Locale, PluralCategory, type PluralForms } from './types';

const EN_WALL_FORMS: PluralForms = {
  [PluralCategory.ONE]: 'wall',
  [PluralCategory.OTHER]: 'walls',
};

const RU_WALL_FORMS: PluralForms = {
  [PluralCategory.ONE]: 'стена',
  [PluralCategory.FEW]: 'стены',
  [PluralCategory.MANY]: 'стен',
  [PluralCategory.OTHER]: 'стен',
};

describe('getPluralCategory & selectPluralForm', () => {
  for (const [count, category, expected] of [
    [0, PluralCategory.OTHER, 'walls'],
    [1, PluralCategory.ONE, 'wall'],
    [2, PluralCategory.OTHER, 'walls'],
    [5, PluralCategory.OTHER, 'walls'],
    [21, PluralCategory.OTHER, 'walls'],
  ] as const) {
    it(`resolves English plural boundary ${count} -> ${category} (${expected})`, () => {
      expect(getPluralCategory(Locale.EN, count)).toBe(category);
      expect(selectPluralForm(Locale.EN, count, EN_WALL_FORMS)).toBe(expected);
    });
  }

  for (const [count, category, expected] of [
    [0, PluralCategory.MANY, 'стен'],
    [1, PluralCategory.ONE, 'стена'],
    [2, PluralCategory.FEW, 'стены'],
    [3, PluralCategory.FEW, 'стены'],
    [4, PluralCategory.FEW, 'стены'],
    [5, PluralCategory.MANY, 'стен'],
    [11, PluralCategory.MANY, 'стен'],
    [12, PluralCategory.MANY, 'стен'],
    [14, PluralCategory.MANY, 'стен'],
    [21, PluralCategory.ONE, 'стена'],
    [22, PluralCategory.FEW, 'стены'],
    [24, PluralCategory.FEW, 'стены'],
    [25, PluralCategory.MANY, 'стен'],
    [101, PluralCategory.ONE, 'стена'],
    [111, PluralCategory.MANY, 'стен'],
  ] as const) {
    it(`resolves Russian Slavic plural boundary ${count} -> ${category} (${expected})`, () => {
      expect(getPluralCategory(Locale.RU, count)).toBe(category);
      expect(selectPluralForm(Locale.RU, count, RU_WALL_FORMS)).toBe(expected);
    });
  }

  it('normalizes negative deltas via Math.abs(count)', () => {
    expect(selectPluralForm(Locale.EN, /* count= */ -1, EN_WALL_FORMS)).toBe(
      'wall',
    );
    expect(selectPluralForm(Locale.EN, /* count= */ -2, EN_WALL_FORMS)).toBe(
      'walls',
    );
    expect(selectPluralForm(Locale.EN, /* count= */ -0, EN_WALL_FORMS)).toBe(
      'walls',
    );

    expect(selectPluralForm(Locale.RU, /* count= */ -1, RU_WALL_FORMS)).toBe(
      'стена',
    );
    expect(selectPluralForm(Locale.RU, /* count= */ -2, RU_WALL_FORMS)).toBe(
      'стены',
    );
    expect(selectPluralForm(Locale.RU, /* count= */ -4, RU_WALL_FORMS)).toBe(
      'стены',
    );
    expect(selectPluralForm(Locale.RU, /* count= */ -5, RU_WALL_FORMS)).toBe(
      'стен',
    );
    expect(selectPluralForm(Locale.RU, /* count= */ -11, RU_WALL_FORMS)).toBe(
      'стен',
    );
    expect(selectPluralForm(Locale.RU, /* count= */ -21, RU_WALL_FORMS)).toBe(
      'стена',
    );
    expect(selectPluralForm(Locale.RU, /* count= */ -22, RU_WALL_FORMS)).toBe(
      'стены',
    );
  });

  it('falls back to mandatory forms.other when optional categories are omitted or fractional', () => {
    const partialForms: PluralForms = { [PluralCategory.OTHER]: 'fallback' };
    expect(selectPluralForm(Locale.EN, /* count= */ 1, partialForms)).toBe(
      'fallback',
    );
    expect(selectPluralForm(Locale.RU, /* count= */ 1, partialForms)).toBe(
      'fallback',
    );
    expect(selectPluralForm(Locale.RU, /* count= */ 2, partialForms)).toBe(
      'fallback',
    );
    expect(selectPluralForm(Locale.RU, /* count= */ 5, partialForms)).toBe(
      'fallback',
    );
    expect(selectPluralForm(Locale.RU, /* count= */ 1.5, RU_WALL_FORMS)).toBe(
      'стен',
    );
  });

  for (const badCount of [
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
  ]) {
    it(`rejects non-finite count ${badCount} with RangeError`, () => {
      expect(() => getPluralCategory(Locale.EN, badCount)).toThrow(RangeError);
      expect(() =>
        selectPluralForm(Locale.RU, badCount, RU_WALL_FORMS),
      ).toThrow(RangeError);
    });
  }

  for (const badLocale of ['ja', 'toString', '']) {
    it(`rejects unsupported locale ${JSON.stringify(badLocale)} with RangeError`, () => {
      expect(() =>
        getPluralCategory(badLocale as Locale, /* count= */ 1),
      ).toThrow(RangeError);
      expect(() =>
        selectPluralForm(badLocale as Locale, /* count= */ 1, EN_WALL_FORMS),
      ).toThrow(RangeError);
    });
  }
});
