import { describe, expect, it } from 'bun:test';
import { LATE_ROUND_BOARD_STATE } from '../testing/testData';
import { RecordingSketchPen } from '../testing/testUtils';
import { BOARD_THEME } from '../theme';
import { calculateViewportLayout } from '../viewport';
import { drawTail, tailCircleSeed } from './tailRenderer';

const TEST_LAYOUT = calculateViewportLayout(
  /* rawWidth= */ 800,
  /* rawHeight= */ 800,
  /* rawDpr= */ 2,
);

describe('tailCircleSeed and drawTail', () => {
  it('produces identical seeds for canonical coordinate aliases', () => {
    expect(tailCircleSeed({ row: -1, col: 6 })).toBe(
      tailCircleSeed({ row: 5, col: 0 }),
    );
  });

  it('handles empty steps and emphasizes a single 0-step head', () => {
    const emptyPen = new RecordingSketchPen();
    drawTail(emptyPen, TEST_LAYOUT, []);
    expect(emptyPen.circleCalls).toHaveLength(0);
    expect(emptyPen.tintCalls).toHaveLength(0);
    expect(emptyPen.textCalls).toHaveLength(0);

    const singlePen = new RecordingSketchPen();
    drawTail(singlePen, TEST_LAYOUT, [{ cell: { row: 2, col: 2 }, number: 0 }]);
    expect(singlePen.tintCalls).toHaveLength(1);
    expect(singlePen.circleCalls).toHaveLength(1);
    expect(singlePen.circleCalls[0]?.color).toBe(BOARD_THEME.headInk);
    expect(singlePen.textCalls.map((call) => [call.text, call.bold])).toEqual([
      ['0', true],
    ]);
  });

  it('scales two-digit step numerals smaller than single-digit steps', () => {
    const pen = new RecordingSketchPen();
    drawTail(pen, TEST_LAYOUT, LATE_ROUND_BOARD_STATE.steps);

    expect(pen.circleCalls).toHaveLength(4);
    expect(pen.tintCalls).toHaveLength(1);

    const twoDigitFont = pen.textCalls[0]?.fontSize ?? 0;
    const singleDigitFont = pen.textCalls[2]?.fontSize ?? 0;
    expect(twoDigitFont).toBeGreaterThan(0);
    expect(twoDigitFont).toBeLessThan(singleDigitFont);
    expect(pen.textCalls[3]?.text).toBe('0');
    expect(pen.textCalls[3]?.bold).toBe(true);
  });

  it('normalizes aliased tail coordinates identically', () => {
    const canonicalPen = new RecordingSketchPen();
    const aliasedPen = new RecordingSketchPen();

    drawTail(canonicalPen, TEST_LAYOUT, [
      { cell: { row: 1, col: 2 }, number: 3 },
    ]);
    drawTail(aliasedPen, TEST_LAYOUT, [
      { cell: { row: -5, col: 8 }, number: 3 },
    ]);

    expect(aliasedPen.tintCalls).toEqual(canonicalPen.tintCalls);
    expect(aliasedPen.circleCalls).toEqual(canonicalPen.circleCalls);
    expect(aliasedPen.textCalls).toEqual(canonicalPen.textCalls);
  });
});
