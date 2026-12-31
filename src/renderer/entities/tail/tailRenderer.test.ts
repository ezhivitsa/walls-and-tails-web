import { describe, expect, it } from 'bun:test';

import { LATE_ROUND_BOARD_STATE } from 'src/renderer/testing/testData';
import {
  createTestLayout,
  RecordingSketchPen,
} from 'src/renderer/testing/testUtils';
import { BOARD_THEME } from 'src/renderer/theme';

import { drawTail, drawTailGhostLayer, TEST_ONLY } from './tailRenderer';

const { tailCircleSeed } = TEST_ONLY;
const TEST_LAYOUT = createTestLayout();

describe('tailCircleSeed and drawTail', () => {
  it('produces identical seeds for canonical coordinate aliases', () => {
    expect(tailCircleSeed({ row: -1, col: 6 })).toBe(
      tailCircleSeed({ row: 5, col: 0 }),
    );
  });

  it('draws nothing when steps are empty', () => {
    const pen = new RecordingSketchPen();

    drawTail(pen, TEST_LAYOUT, []);

    expect(pen.circleCalls).toHaveLength(0);
    expect(pen.tintCalls).toHaveLength(0);
    expect(pen.textCalls).toHaveLength(0);
  });

  it('emphasizes a single 0-step head', () => {
    const pen = new RecordingSketchPen();

    drawTail(pen, TEST_LAYOUT, [{ cell: { row: 2, col: 2 }, number: 0 }]);

    expect(pen.tintCalls).toHaveLength(1);
    expect(pen.circleCalls).toHaveLength(1);
    expect(pen.circleCalls[0]?.color).toBe(BOARD_THEME.headInk);
    expect(pen.textCalls.map((call) => [call.text, call.bold])).toEqual([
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

  it('suppresses gliding head numeral at opacity 0 and fades it smoothly when partial', () => {
    const frameZeroPen = new RecordingSketchPen();
    const partialPen = new RecordingSketchPen();
    const steps = [
      { cell: { row: 2, col: 2 }, number: 2 },
      { cell: { row: 2, col: 3 }, number: 1 },
    ];

    drawTail(frameZeroPen, TEST_LAYOUT, steps, {
      headPositions: [{ row: 2, col: 2 }],
      headNumeralAlpha: 0,
    });
    drawTail(partialPen, TEST_LAYOUT, steps, {
      headPositions: [{ row: 2, col: 2.4 }],
      headNumeralAlpha: 0.5,
    });

    expect(frameZeroPen.textCalls.map((call) => call.text)).toEqual(['2']);
    expect(partialPen.textCalls.map((call) => call.text)).toEqual(['2', '1']);
    expect(partialPen.alphaCalls).toContain(0.5);
  });

  it('opens no alpha or clip scopes at rest and matches explicit no-op animation options', () => {
    const omittedPen = new RecordingSketchPen();
    const explicitNoOpPen = new RecordingSketchPen();

    drawTail(omittedPen, TEST_LAYOUT, LATE_ROUND_BOARD_STATE.steps);
    drawTail(explicitNoOpPen, TEST_LAYOUT, LATE_ROUND_BOARD_STATE.steps, {
      headPositions: [],
      clipHeadToField: false,
    });

    expect(omittedPen.clipRectCalls).toEqual([]);
    expect(omittedPen.alphaCalls).toEqual([]);
    expect(explicitNoOpPen.drawOrder).toEqual(omittedPen.drawOrder);
    expect(explicitNoOpPen.tintCalls).toEqual(omittedPen.tintCalls);
    expect(explicitNoOpPen.circleCalls).toEqual(omittedPen.circleCalls);
    expect(explicitNoOpPen.textCalls).toEqual(omittedPen.textCalls);
    expect(explicitNoOpPen.clipRectCalls).toEqual([]);
    expect(explicitNoOpPen.alphaCalls).toEqual([]);
  });

  it('draws nothing and opens no clip scope for empty steps even when clipHeadToField is true', () => {
    const pen = new RecordingSketchPen();

    drawTail(pen, TEST_LAYOUT, [], { clipHeadToField: true });

    expect(pen.drawOrder).toEqual([]);
    expect(pen.clipRectCalls).toEqual([]);
    expect(pen.alphaCalls).toEqual([]);
  });

  it('clips the resting head when clipHeadToField is set without headPositions', () => {
    const pen = new RecordingSketchPen();
    const restingPen = new RecordingSketchPen();
    const canonicalSteps = [{ cell: { row: 2, col: 2 }, number: 1 }];
    const aliasedSteps = [{ cell: { row: 8, col: -4 }, number: 1 }];
    drawTail(restingPen, TEST_LAYOUT, canonicalSteps);

    drawTail(pen, TEST_LAYOUT, aliasedSteps, { clipHeadToField: true });

    expect(pen.clipRectCalls).toEqual([
      {
        x: TEST_LAYOUT.fieldX,
        y: TEST_LAYOUT.fieldY,
        width: TEST_LAYOUT.fieldSize,
        height: TEST_LAYOUT.fieldSize,
      },
    ]);
    expect(pen.circleCalls).toEqual(restingPen.circleCalls);
    expect(pen.textCalls).toEqual(restingPen.textCalls);
  });

  it('suppresses cleared-tail ghost numerals at occupied cells while keeping other numerals', () => {
    const pen = new RecordingSketchPen();

    drawTailGhostLayer(pen, TEST_LAYOUT, {
      steps: [
        { cell: { row: 2, col: 2 }, number: 1 },
        { cell: { row: 2, col: 3 }, number: 0 },
      ],
      alpha: 0.7,
      // Canonical torus alias of (2, 2).
      suppressNumeralCells: [{ row: 8, col: -4 }],
    });

    expect(pen.circleCalls).toHaveLength(2);
    expect(pen.textCalls.map((call) => call.text)).toEqual(['0']);
  });
});
