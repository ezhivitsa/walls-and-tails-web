import { describe, expect, it } from 'bun:test';

import { TARGET_TYPES, TargetType } from '@walls-and-tails/shared/game';

import {
  createTestLayout,
  RecordingSketchPen,
  requireItem,
} from 'src/renderer/testing/testUtils';
import { BOARD_THEME } from 'src/renderer/theme';
import { cellToCanvas } from 'src/renderer/viewport';

import {
  drawCapturedTargetPop,
  drawTarget,
  drawTargetBlockerAccent,
  drawTargetBlockerHalo,
  TargetVisualState,
  TEST_ONLY,
} from './targetRenderer';

const {
  buildTargetCircle,
  buildTargetGlyphStrokes,
  GlyphTone,
  TARGET_RADIUS_RATIO,
  targetCircleSeed,
  targetGlyphSeed,
} = TEST_ONLY;

const TEST_LAYOUT = createTestLayout();

const GLYPH_CONTAINMENT_INSET_RATIO = 0.85;

const EXPECTED_GLYPH_COLORS: Readonly<Record<TargetType, readonly string[]>> = {
  [TargetType.ADD_WALL]: [BOARD_THEME.wallInk, BOARD_THEME.wallInk],
  [TargetType.REMOVE_WALL]: [BOARD_THEME.wallInk],
  [TargetType.REMOVE_TAIL_ADD_WALL]: [
    BOARD_THEME.headInk,
    BOARD_THEME.wallInk,
    BOARD_THEME.wallInk,
  ],
  [TargetType.ADD_TAIL_REMOVE_TWO_WALL]: [
    BOARD_THEME.headInk,
    BOARD_THEME.headInk,
    BOARD_THEME.wallInk,
    BOARD_THEME.wallInk,
  ],
};

describe('target seeds and buildTargetCircle', () => {
  it('produces identical seeds for canonical coordinate aliases', () => {
    expect(targetCircleSeed({ row: 6, col: -1 }, TargetType.ADD_WALL)).toBe(
      targetCircleSeed({ row: 0, col: 5 }, TargetType.ADD_WALL),
    );
  });

  it('assigns distinct seeds across target types and glyph indices', () => {
    const cell = { row: 2, col: 3 };
    const type = TargetType.ADD_TAIL_REMOVE_TWO_WALL;
    const typeSeeds = new Set(
      TARGET_TYPES.map((targetType) => targetCircleSeed(cell, targetType)),
    );
    const glyphSeeds = new Set([
      targetGlyphSeed(cell, type, /* glyphIndex= */ 0),
      targetGlyphSeed(cell, type, /* glyphIndex= */ 1),
      targetGlyphSeed(cell, type, /* glyphIndex= */ 2),
      targetGlyphSeed(cell, type, /* glyphIndex= */ 3),
    ]);

    expect(typeSeeds.size).toBe(TARGET_TYPES.length);
    expect(glyphSeeds.size).toBe(4);
  });

  it('centers the circle in the cell and scales radius by ratio', () => {
    const rect = cellToCanvas(TEST_LAYOUT, /* row= */ 2, /* col= */ 2);

    expect(buildTargetCircle(rect)).toEqual({
      cx: rect.cx,
      cy: rect.cy,
      radius: rect.size * TARGET_RADIUS_RATIO,
    });
  });
});

describe('buildTargetGlyphStrokes', () => {
  const rect = cellToCanvas(TEST_LAYOUT, /* row= */ 2, /* col= */ 2);
  const targetCircle = buildTargetCircle(rect);

  it('builds a centered red plus for AddWall', () => {
    const strokes = buildTargetGlyphStrokes(targetCircle, TargetType.ADD_WALL);

    expect(strokes.map((s) => s.tone)).toEqual([
      GlyphTone.WALL,
      GlyphTone.WALL,
    ]);
    const horizontal = requireItem(strokes, /* index= */ 0).segment;
    const vertical = requireItem(strokes, /* index= */ 1).segment;
    expect(horizontal.from.y).toBe(rect.cy);
    expect(horizontal.to.y).toBe(rect.cy);
    expect(horizontal.from.x).toBeLessThan(rect.cx);
    expect(horizontal.to.x).toBeGreaterThan(rect.cx);
    expect(vertical.from.x).toBe(rect.cx);
    expect(vertical.to.x).toBe(rect.cx);
    expect(vertical.from.y).toBeLessThan(rect.cy);
    expect(vertical.to.y).toBeGreaterThan(rect.cy);
  });

  it('builds a centered red minus for RemoveWall', () => {
    const strokes = buildTargetGlyphStrokes(
      targetCircle,
      TargetType.REMOVE_WALL,
    );

    expect(strokes.map((s) => s.tone)).toEqual([GlyphTone.WALL]);
    expect(strokes[0]?.segment.from.y).toBe(rect.cy);
    expect(strokes[0]?.segment.to.y).toBe(rect.cy);
    expect(strokes[0]?.segment.from.x).toBeLessThan(rect.cx);
    expect(strokes[0]?.segment.to.x).toBeGreaterThan(rect.cx);
  });

  it('builds charcoal minus and red plus for RemoveTailAddWall', () => {
    const strokes = buildTargetGlyphStrokes(
      targetCircle,
      TargetType.REMOVE_TAIL_ADD_WALL,
    );

    expect(strokes.map((s) => s.tone)).toEqual([
      GlyphTone.TAIL,
      GlyphTone.WALL,
      GlyphTone.WALL,
    ]);
    const tailMinus = strokes[0]?.segment;
    const wallPlus = strokes[1]?.segment;
    expect(tailMinus?.to.x).toBeLessThan(rect.cx);
    expect(wallPlus?.from.x).toBeGreaterThan(rect.cx);
  });

  it('builds charcoal plus above two side-by-side red minuses', () => {
    const strokes = buildTargetGlyphStrokes(
      targetCircle,
      TargetType.ADD_TAIL_REMOVE_TWO_WALL,
    );

    expect(strokes.map((s) => s.tone)).toEqual([
      GlyphTone.TAIL,
      GlyphTone.TAIL,
      GlyphTone.WALL,
      GlyphTone.WALL,
    ]);
    const plusHorizontal = requireItem(strokes, /* index= */ 0).segment;
    const plusVertical = requireItem(strokes, /* index= */ 1).segment;
    const leftMinus = requireItem(strokes, /* index= */ 2).segment;
    const rightMinus = requireItem(strokes, /* index= */ 3).segment;
    expect(plusHorizontal.from.x).toBeLessThan(rect.cx);
    expect(plusHorizontal.to.x).toBeGreaterThan(rect.cx);
    expect(plusVertical.to.y).toBeLessThan(rect.cy);
    expect(leftMinus.from.y).toBeGreaterThan(rect.cy);
    expect(rightMinus.from.y).toBeGreaterThan(rect.cy);
    expect(leftMinus.to.x).toBeLessThan(rect.cx);
    expect(rightMinus.from.x).toBeGreaterThan(rect.cx);
  });

  for (const targetType of TARGET_TYPES) {
    it(`keeps ${targetType} glyph endpoints inside the target circle`, () => {
      const maxAllowedRadius =
        targetCircle.radius * GLYPH_CONTAINMENT_INSET_RATIO;
      const strokes = buildTargetGlyphStrokes(targetCircle, targetType);
      const distances = strokes.flatMap(({ segment }) => [
        Math.hypot(
          segment.from.x - targetCircle.cx,
          segment.from.y - targetCircle.cy,
        ),
        Math.hypot(
          segment.to.x - targetCircle.cx,
          segment.to.y - targetCircle.cy,
        ),
      ]);

      expect(distances.length).toBeGreaterThan(0);
      expect(Math.max(...distances)).toBeLessThan(maxAllowedRadius);
    });
  }

  it('rejects unknown runtime TargetType values with RangeError', () => {
    const invalidType = 'Unknown' as unknown as TargetType;

    expect(() => buildTargetGlyphStrokes(targetCircle, invalidType)).toThrow(
      RangeError,
    );
  });
});

describe('drawTarget', () => {
  for (const targetType of TARGET_TYPES) {
    it(`draws capturable ring, glyph colors, and seeds for ${targetType}`, () => {
      const cell = { row: 1, col: 4 };
      const pen = new RecordingSketchPen();
      drawTarget(pen, TEST_LAYOUT, { target: { cell, type: targetType } });

      expect(pen.circleCalls).toHaveLength(1);
      expect(pen.dashedCircleCalls).toHaveLength(0);
      expect(pen.circleCalls[0]?.color).toBe(BOARD_THEME.targetInk);
      expect(pen.circleCalls[0]?.options.retraceCount).toBe(2);
      expect(pen.circleCalls[0]?.options.seed).toBe(
        targetCircleSeed(cell, targetType),
      );
      expect(pen.lineCalls.map((c) => c.color)).toEqual([
        ...EXPECTED_GLYPH_COLORS[targetType],
      ]);
      expect(pen.lineCalls.map((c) => c.options.seed)).toEqual(
        EXPECTED_GLYPH_COLORS[targetType].map((_, i) =>
          targetGlyphSeed(cell, targetType, i),
        ),
      );
    });
  }

  it('draws a dashed green ring for locked targets while preserving readable glyphs', () => {
    const cell = { row: 1, col: 4 };
    const type = TargetType.ADD_TAIL_REMOVE_TWO_WALL;
    const capturablePen = new RecordingSketchPen();
    const lockedPen = new RecordingSketchPen();

    drawTarget(capturablePen, TEST_LAYOUT, {
      target: { cell, type },
      visualState: TargetVisualState.CAPTURABLE,
    });
    drawTarget(lockedPen, TEST_LAYOUT, {
      target: { cell, type },
      visualState: TargetVisualState.LOCKED,
    });

    expect(lockedPen.circleCalls).toHaveLength(0);
    expect(lockedPen.dashedCircleCalls).toHaveLength(1);
    const lockedRing = requireItem(lockedPen.dashedCircleCalls, /* index= */ 0);
    const capturableRing = requireItem(
      capturablePen.circleCalls,
      /* index= */ 0,
    );
    expect(lockedRing.color).toBe(BOARD_THEME.targetInk);
    expect(lockedRing.options.seed).toBe(targetCircleSeed(cell, type));
    expect(lockedRing.options.dashCount).toBe(8);
    expect(lockedRing.options.dashDuty).toBe(0.56);
    expect(lockedRing.options.overtraceCount).toBe(1);
    expect(lockedRing.options.baseWidth).toBeCloseTo(
      capturableRing.options.baseWidth * 0.86,
    );
    expect(lockedRing.options.wobble).toBeCloseTo(
      capturableRing.options.wobble * 0.45,
    );
    // Interior glyph colors, geometry, and seeds stay unchanged for legibility.
    expect(lockedPen.lineCalls).toEqual(capturablePen.lineCalls);
  });

  it('draws a softer solid ring for passive 0-step targets while keeping glyphs readable', () => {
    const cell = { row: 1, col: 4 };
    const type = TargetType.ADD_WALL;
    const capturablePen = new RecordingSketchPen();
    const passivePen = new RecordingSketchPen();

    drawTarget(capturablePen, TEST_LAYOUT, {
      target: { cell, type },
      visualState: TargetVisualState.CAPTURABLE,
    });
    drawTarget(passivePen, TEST_LAYOUT, {
      target: { cell, type },
      visualState: TargetVisualState.PASSIVE,
    });

    expect(passivePen.dashedCircleCalls).toHaveLength(0);
    expect(passivePen.circleCalls).toHaveLength(1);
    const passiveRing = requireItem(passivePen.circleCalls, /* index= */ 0);
    const capturableRing = requireItem(
      capturablePen.circleCalls,
      /* index= */ 0,
    );
    expect(passiveRing.color).toBe(BOARD_THEME.targetPassiveInk);
    expect(passiveRing.options.seed).toBe(targetCircleSeed(cell, type));
    expect(passiveRing.options.retraceCount).toBe(0);
    expect(passiveRing.options.baseWidth).toBeCloseTo(
      capturableRing.options.baseWidth * 0.86,
    );
    expect(passiveRing.options.wobble).toBe(capturableRing.options.wobble);
    expect(passivePen.lineCalls).toEqual(capturablePen.lineCalls);
  });

  it('rejects unknown runtime TargetVisualState values with RangeError', () => {
    const pen = new RecordingSketchPen();
    const invalidState = 'unknown' as unknown as TargetVisualState;

    expect(() =>
      drawTarget(pen, TEST_LAYOUT, {
        target: { cell: { row: 1, col: 4 }, type: TargetType.ADD_WALL },
        visualState: invalidState,
      }),
    ).toThrow(RangeError);
  });

  for (const visualState of Object.values(TargetVisualState)) {
    it(`normalizes aliased target coordinates for ${visualState} state`, () => {
      const canonicalPen = new RecordingSketchPen();
      const aliasedPen = new RecordingSketchPen();

      drawTarget(canonicalPen, TEST_LAYOUT, {
        target: { cell: { row: 1, col: 4 }, type: TargetType.ADD_WALL },
        visualState,
      });
      drawTarget(aliasedPen, TEST_LAYOUT, {
        target: { cell: { row: 7, col: -2 }, type: TargetType.ADD_WALL },
        visualState,
      });

      expect(aliasedPen.circleCalls).toEqual(canonicalPen.circleCalls);
      expect(aliasedPen.dashedCircleCalls).toEqual(
        canonicalPen.dashedCircleCalls,
      );
      expect(aliasedPen.lineCalls).toEqual(canonicalPen.lineCalls);
    });
  }
});

describe('drawCapturedTargetPop', () => {
  const target = { cell: { row: 2, col: 3 }, type: TargetType.ADD_WALL };

  it('drops interior glyph lines past the fade cutoff while keeping the expanding ring visible', () => {
    const earlyPen = new RecordingSketchPen();
    const latePen = new RecordingSketchPen();

    drawCapturedTargetPop(earlyPen, TEST_LAYOUT, {
      target,
      progress: 0.2,
      alpha: 0.8,
    });
    drawCapturedTargetPop(latePen, TEST_LAYOUT, {
      target,
      progress: 0.8,
      alpha: 0.3,
    });

    expect(earlyPen.circleCalls).toHaveLength(1);
    expect(earlyPen.lineCalls).toHaveLength(2);
    expect(latePen.circleCalls).toHaveLength(1);
    expect(latePen.lineCalls).toHaveLength(0);
    expect(latePen.circleCalls[0]?.circle.radius ?? 0).toBeGreaterThan(
      earlyPen.circleCalls[0]?.circle.radius ?? 0,
    );
  });

  it('preserves partial spawn reveal during pop without flashing unrevealed glyphs', () => {
    const partialPen = new RecordingSketchPen();
    const zeroRevealPen = new RecordingSketchPen();

    drawCapturedTargetPop(partialPen, TEST_LAYOUT, {
      target,
      progress: 0.2,
      alpha: 0.8,
      revealProgress: 0.3,
    });
    drawCapturedTargetPop(zeroRevealPen, TEST_LAYOUT, {
      target,
      progress: 0.2,
      alpha: 0.8,
      revealProgress: 0,
    });

    expect(partialPen.circleRevealCalls).toHaveLength(1);
    expect(partialPen.circleCalls).toHaveLength(0);
    expect(partialPen.lineCalls).toHaveLength(0);
    expect(partialPen.lineRevealCalls).toHaveLength(0);
    expect(zeroRevealPen.circleCalls).toHaveLength(0);
    expect(zeroRevealPen.circleRevealCalls).toHaveLength(0);
  });
});

describe('drawTargetBlockerHalo and drawTargetBlockerAccent', () => {
  const target = { cell: { row: 2, col: 3 }, type: TargetType.ADD_WALL };

  it('draws underlay halo separately from pulsed/stationary outer ring accent', () => {
    const haloPen = new RecordingSketchPen();
    const fullAccentPen = new RecordingSketchPen();
    const reducedAccentPen = new RecordingSketchPen();

    drawTargetBlockerHalo(haloPen, TEST_LAYOUT, { target, intensity: 0.8 });
    drawTargetBlockerAccent(fullAccentPen, TEST_LAYOUT, {
      target,
      visualState: TargetVisualState.LOCKED,
      intensity: 0.8,
      reducedMotion: false,
    });
    drawTargetBlockerAccent(reducedAccentPen, TEST_LAYOUT, {
      target,
      visualState: TargetVisualState.LOCKED,
      intensity: 0.8,
      reducedMotion: true,
    });

    expect(haloPen.tintCalls).toHaveLength(1);
    expect(haloPen.tintCalls[0]?.color).toBe(BOARD_THEME.blockerHalo);
    expect(haloPen.dashedCircleCalls).toHaveLength(0);
    expect(fullAccentPen.tintCalls).toHaveLength(0);
    expect(fullAccentPen.dashedCircleCalls).toHaveLength(1);
    expect(
      fullAccentPen.dashedCircleCalls[0]?.circle.radius ?? 0,
    ).toBeGreaterThan(
      reducedAccentPen.dashedCircleCalls[0]?.circle.radius ?? 0,
    );
  });
});
