/**
 * Unit tests for `SketchPen` canvas state restoration, paper grain capping,
 * stroke ribbon/dot rendering, tint circles, and centered typography
 * (`src/renderer/sketch/pen/sketchPen.ts`).
 */
import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';

import { createMockCanvasContext } from 'src/renderer/testing/testUtils';

import {
  type ClipRect,
  SketchPen,
  STROKE_CACHE_MAX_ENTRIES,
} from './sketchPen';

const TEST_INK_COLOR = '#2f323b';
const TEST_GRAIN_COLOR = 'rgb(130 122 106 / 6%)';
const TEST_TINT_COLOR = 'rgba(0, 0, 0, 0.1)';

describe('SketchPen', () => {
  afterEach(() => {
    mock.restore();
  });

  describe('withFrame', () => {
    it('sets HiDPI transform, clears logical rect, and restores state', () => {
      const mockCtx = createMockCanvasContext();
      const saveSpy = spyOn(mockCtx.ctx, 'save');
      const restoreSpy = spyOn(mockCtx.ctx, 'restore');
      const transformSpy = spyOn(mockCtx.ctx, 'setTransform');
      const clearRectSpy = spyOn(mockCtx.ctx, 'clearRect');
      const draw = mock(() => undefined);
      const pen = new SketchPen(mockCtx.ctx);

      pen.withFrame({ dpr: 2, width: 400, height: 300 }, draw);

      expect(draw).toHaveBeenCalledTimes(1);
      expect(saveSpy).toHaveBeenCalledTimes(1);
      expect(transformSpy).toHaveBeenCalledWith(2, 0, 0, 2, 0, 0);
      expect(clearRectSpy).toHaveBeenCalledTimes(1);
      expect(clearRectSpy).toHaveBeenCalledWith(0, 0, 400, 300);
      expect(restoreSpy).toHaveBeenCalledTimes(1);
    });

    it('restores canvas state even when the draw callback throws', () => {
      const mockCtx = createMockCanvasContext();
      const restoreSpy = spyOn(mockCtx.ctx, 'restore');
      const pen = new SketchPen(mockCtx.ctx);

      expect(() =>
        pen.withFrame({ dpr: 1, width: 200, height: 200 }, () => {
          throw new Error('frame failed');
        }),
      ).toThrow('frame failed');
      expect(restoreSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe('withAlpha', () => {
    it('composes multiplicatively across drawStroke, fillTintCircle, and drawCenteredText', () => {
      const mockCtx = createMockCanvasContext();
      const fillAlphas: number[] = [];
      const textAlphas: number[] = [];
      spyOn(mockCtx.ctx, 'fill').mockImplementation(() => {
        fillAlphas.push(mockCtx.ctx.globalAlpha);
      });
      spyOn(mockCtx.ctx, 'fillText').mockImplementation(() => {
        textAlphas.push(mockCtx.ctx.globalAlpha);
      });
      const pen = new SketchPen(mockCtx.ctx);

      pen.withAlpha(/* alpha= */ 0.5, () => {
        pen.drawStroke(
          {
            points: [
              { x: 0, y: 0, width: 2 },
              { x: 10, y: 0, width: 2 },
            ],
            alpha: 0.8,
          },
          TEST_INK_COLOR,
        );
        pen.fillTintCircle({ cx: 20, cy: 20, radius: 10 }, TEST_TINT_COLOR);
        pen.drawCenteredText({
          text: '2',
          x: 20,
          y: 20,
          fontSize: 16,
          color: TEST_INK_COLOR,
        });
      });

      expect(fillAlphas).toHaveLength(2);
      expect(fillAlphas[0]).toBeCloseTo(0.4, /* numDigits= */ 6);
      expect(fillAlphas[1]).toBeCloseTo(0.5, /* numDigits= */ 6);
      expect(textAlphas).toHaveLength(1);
      expect(textAlphas[0]).toBeCloseTo(0.5, /* numDigits= */ 6);
      expect(mockCtx.ctx.globalAlpha).toBe(1);
    });

    it('nests multiplicative alpha scopes and clamps values above 1', () => {
      const mockCtx = createMockCanvasContext();
      const observedAlphas: number[] = [];
      const pen = new SketchPen(mockCtx.ctx);

      pen.withAlpha(/* alpha= */ 0.5, () => {
        observedAlphas.push(mockCtx.ctx.globalAlpha);
        pen.withAlpha(/* alpha= */ 0.4, () => {
          observedAlphas.push(mockCtx.ctx.globalAlpha);
        });
        pen.withAlpha(/* alpha= */ 1.5, () => {
          observedAlphas.push(mockCtx.ctx.globalAlpha);
        });
        observedAlphas.push(mockCtx.ctx.globalAlpha);
      });

      expect(observedAlphas).toHaveLength(4);
      expect(observedAlphas[0]).toBeCloseTo(0.5, /* numDigits= */ 6);
      expect(observedAlphas[1]).toBeCloseTo(0.2, /* numDigits= */ 6);
      expect(observedAlphas[2]).toBeCloseTo(0.5, /* numDigits= */ 6);
      expect(observedAlphas[3]).toBeCloseTo(0.5, /* numDigits= */ 6);
      expect(mockCtx.ctx.globalAlpha).toBe(1);
    });

    for (const alpha of [
      0,
      -0.25,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
    ]) {
      it(`skips draw callback without mutating canvas for alpha ${alpha}`, () => {
        const mockCtx = createMockCanvasContext();
        const saveSpy = spyOn(mockCtx.ctx, 'save');
        const draw = mock(() => undefined);
        const pen = new SketchPen(mockCtx.ctx);

        pen.withAlpha(alpha, draw);

        expect(draw).not.toHaveBeenCalled();
        expect(saveSpy).not.toHaveBeenCalled();
        expect(mockCtx.ctx.globalAlpha).toBe(1);
      });
    }

    it('restores globalAlpha even when the draw callback throws', () => {
      const mockCtx = createMockCanvasContext();
      mockCtx.ctx.globalAlpha = 0.75;
      const restoreSpy = spyOn(mockCtx.ctx, 'restore');
      const pen = new SketchPen(mockCtx.ctx);

      expect(() =>
        pen.withAlpha(/* alpha= */ 0.5, () => {
          throw new Error('alpha failed');
        }),
      ).toThrow('alpha failed');
      expect(restoreSpy).toHaveBeenCalledTimes(1);
      expect(mockCtx.ctx.globalAlpha).toBe(0.75);
    });
  });

  describe('withClipRect', () => {
    it('saves, defines rect clip path, draws, and restores canvas state', () => {
      const mockCtx = createMockCanvasContext();
      const events: string[] = [];
      spyOn(mockCtx.ctx, 'save').mockImplementation(() => {
        events.push('save');
      });
      spyOn(mockCtx.ctx, 'beginPath').mockImplementation(() => {
        events.push('beginPath');
      });
      const rectSpy = spyOn(mockCtx.ctx, 'rect').mockImplementation(() => {
        events.push('rect');
      });
      spyOn(mockCtx.ctx, 'clip').mockImplementation(() => {
        events.push('clip');
      });
      spyOn(mockCtx.ctx, 'restore').mockImplementation(() => {
        events.push('restore');
      });
      const pen = new SketchPen(mockCtx.ctx);

      pen.withClipRect({ x: 20, y: 30, width: 360, height: 360 }, () => {
        events.push('draw');
      });

      expect(rectSpy).toHaveBeenCalledWith(20, 30, 360, 360);
      expect(events).toEqual([
        'save',
        'beginPath',
        'rect',
        'clip',
        'draw',
        'restore',
      ]);
    });

    it('restores canvas state even when the clipped draw callback throws', () => {
      const mockCtx = createMockCanvasContext();
      const restoreSpy = spyOn(mockCtx.ctx, 'restore');
      const pen = new SketchPen(mockCtx.ctx);

      expect(() =>
        pen.withClipRect({ x: 10, y: 10, width: 100, height: 100 }, () => {
          throw new Error('clip failed');
        }),
      ).toThrow('clip failed');
      expect(restoreSpy).toHaveBeenCalledTimes(1);
    });

    const invalidRects: readonly {
      readonly label: string;
      readonly rect: ClipRect;
    }[] = [
      { label: 'zero width', rect: { x: 0, y: 0, width: 0, height: 100 } },
      { label: 'zero height', rect: { x: 0, y: 0, width: 100, height: 0 } },
      { label: 'negative width', rect: { x: 0, y: 0, width: -5, height: 100 } },
      {
        label: 'negative height',
        rect: { x: 0, y: 0, width: 100, height: -5 },
      },
      {
        label: 'NaN x',
        rect: { x: Number.NaN, y: 0, width: 100, height: 100 },
      },
      {
        label: 'infinite height',
        rect: { x: 0, y: 0, width: 100, height: Number.POSITIVE_INFINITY },
      },
    ];

    for (const { label, rect } of invalidRects) {
      it(`skips drawing for ${label} without touching canvas state`, () => {
        const mockCtx = createMockCanvasContext();
        const saveSpy = spyOn(mockCtx.ctx, 'save');
        const draw = mock(() => undefined);
        const pen = new SketchPen(mockCtx.ctx);

        pen.withClipRect(rect, draw);

        expect(draw).not.toHaveBeenCalled();
        expect(saveSpy).not.toHaveBeenCalled();
        expect(mockCtx.getClipCalls()).toBe(0);
      });
    }
  });

  describe('blitImage', () => {
    it('sets identity transform, draws source at (0, 0), and restores state', () => {
      const mockCtx = createMockCanvasContext();
      const events: string[] = [];
      spyOn(mockCtx.ctx, 'save').mockImplementation(() => {
        events.push('save');
      });
      const transformSpy = spyOn(
        mockCtx.ctx,
        'setTransform',
      ).mockImplementation(() => {
        events.push('setTransform');
      });
      const drawImageSpy = spyOn(mockCtx.ctx, 'drawImage').mockImplementation(
        () => {
          events.push('drawImage');
        },
      );
      spyOn(mockCtx.ctx, 'restore').mockImplementation(() => {
        events.push('restore');
      });
      const fakeSource = {} as CanvasImageSource;
      const pen = new SketchPen(mockCtx.ctx);

      pen.blitImage(fakeSource);

      expect(transformSpy).toHaveBeenCalledWith(1, 0, 0, 1, 0, 0);
      expect(drawImageSpy).toHaveBeenCalledWith(fakeSource, 0, 0);
      expect(events).toEqual(['save', 'setTransform', 'drawImage', 'restore']);
    });

    it('restores canvas state even when drawImage throws', () => {
      const mockCtx = createMockCanvasContext();
      const restoreSpy = spyOn(mockCtx.ctx, 'restore');
      spyOn(mockCtx.ctx, 'drawImage').mockImplementation(() => {
        throw new Error('blit failed');
      });
      const pen = new SketchPen(mockCtx.ctx);

      expect(() => pen.blitImage({} as CanvasImageSource)).toThrow(
        'blit failed',
      );
      expect(restoreSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe('drawPaperGrain', () => {
    it('caps speckle count at 260 for large viewports', () => {
      const mockCtx = createMockCanvasContext();
      const pen = new SketchPen(mockCtx.ctx);

      pen.drawPaperGrain({
        width: 2000,
        height: 2000,
        seed: 7,
        color: TEST_GRAIN_COLOR,
      });

      expect(mockCtx.getArcCalls()).toBe(260);
      expect(mockCtx.getFillCalls()).toBe(260);
    });

    it('restores canvas state even when drawing throws mid-loop', () => {
      const mockCtx = createMockCanvasContext();
      const restoreSpy = spyOn(mockCtx.ctx, 'restore');
      spyOn(mockCtx.ctx, 'fill').mockImplementation(() => {
        throw new Error('fill failed');
      });
      const pen = new SketchPen(mockCtx.ctx);

      expect(() =>
        pen.drawPaperGrain({
          width: 200,
          height: 200,
          seed: 7,
          color: TEST_GRAIN_COLOR,
        }),
      ).toThrow('fill failed');
      expect(restoreSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe('drawStroke', () => {
    it('skips empty strokes without touching canvas state', () => {
      const mockCtx = createMockCanvasContext();
      const saveSpy = spyOn(mockCtx.ctx, 'save');
      const pen = new SketchPen(mockCtx.ctx);

      pen.drawStroke({ points: [], alpha: 0.8 }, TEST_INK_COLOR);

      expect(saveSpy).toHaveBeenCalledTimes(0);
      expect(mockCtx.getFillCalls()).toBe(0);
    });

    it('multiplies stroke alpha into active globalAlpha instead of overwriting it', () => {
      const mockCtx = createMockCanvasContext();
      mockCtx.ctx.globalAlpha = 0.5;
      let capturedAlpha = -1;
      spyOn(mockCtx.ctx, 'fill').mockImplementation(() => {
        capturedAlpha = mockCtx.ctx.globalAlpha;
      });
      const pen = new SketchPen(mockCtx.ctx);

      pen.drawStroke(
        {
          points: [
            { x: 0, y: 0, width: 2 },
            { x: 10, y: 0, width: 2 },
          ],
          alpha: 0.8,
        },
        TEST_INK_COLOR,
      );

      expect(capturedAlpha).toBeCloseTo(0.4, /* numDigits= */ 6);
      expect(mockCtx.ctx.globalAlpha).toBe(0.5);
    });

    it('clamps stroke alpha above 1 when multiplying into active globalAlpha', () => {
      const mockCtx = createMockCanvasContext();
      mockCtx.ctx.globalAlpha = 0.5;
      let capturedAlpha = -1;
      spyOn(mockCtx.ctx, 'fill').mockImplementation(() => {
        capturedAlpha = mockCtx.ctx.globalAlpha;
      });
      const pen = new SketchPen(mockCtx.ctx);

      pen.drawStroke(
        {
          points: [
            { x: 0, y: 0, width: 2 },
            { x: 10, y: 0, width: 2 },
          ],
          alpha: 1.5,
        },
        TEST_INK_COLOR,
      );

      expect(capturedAlpha).toBeCloseTo(0.5, /* numDigits= */ 6);
      expect(mockCtx.ctx.globalAlpha).toBe(0.5);
    });

    for (const alpha of [0, -0.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      it(`skips drawing when stroke alpha is invalid (${alpha})`, () => {
        const mockCtx = createMockCanvasContext();
        const saveSpy = spyOn(mockCtx.ctx, 'save');
        const pen = new SketchPen(mockCtx.ctx);

        pen.drawStroke({ points: [{ x: 10, y: 20, width: 4 }], alpha }, '#000');

        expect(saveSpy).not.toHaveBeenCalled();
        expect(mockCtx.getFillCalls()).toBe(0);
      });
    }

    it('draws a circular dot for a single-point stroke', () => {
      const mockCtx = createMockCanvasContext();
      const pen = new SketchPen(mockCtx.ctx);

      pen.drawStroke(
        { points: [{ x: 10, y: 20, width: 4 }], alpha: 0.7 },
        TEST_INK_COLOR,
      );

      expect(mockCtx.getArcCalls()).toBe(1);
      expect(mockCtx.getFillCalls()).toBe(1);
    });

    it('traces and fills a closed ribbon for multi-point strokes', () => {
      const mockCtx = createMockCanvasContext();
      const curveSpy = spyOn(mockCtx.ctx, 'quadraticCurveTo');
      const closePathSpy = spyOn(mockCtx.ctx, 'closePath');
      const restoreSpy = spyOn(mockCtx.ctx, 'restore');
      const pen = new SketchPen(mockCtx.ctx);

      pen.drawStroke(
        {
          points: [
            { x: 0, y: 0, width: 2 },
            { x: 10, y: 5, width: 3 },
            { x: 20, y: 0, width: 2 },
          ],
          alpha: 0.85,
        },
        TEST_INK_COLOR,
      );

      expect(curveSpy).toHaveBeenCalled();
      expect(closePathSpy).toHaveBeenCalledTimes(1);
      expect(mockCtx.getFillCalls()).toBe(1);
      expect(restoreSpy).toHaveBeenCalledTimes(1);
    });

    it('uses a finite fallback normal for coincident vertices', () => {
      const mockCtx = createMockCanvasContext();
      const moveToSpy = spyOn(mockCtx.ctx, 'moveTo');
      const lineToSpy = spyOn(mockCtx.ctx, 'lineTo');
      const closePathSpy = spyOn(mockCtx.ctx, 'closePath');
      const pen = new SketchPen(mockCtx.ctx);

      pen.drawStroke(
        {
          points: [
            { x: 10, y: 20, width: 4 },
            { x: 10, y: 20, width: 4 },
          ],
          alpha: 0.8,
        },
        TEST_INK_COLOR,
      );

      expect(moveToSpy).toHaveBeenCalledWith(10, 22);
      expect(lineToSpy).toHaveBeenCalledTimes(3);
      expect(lineToSpy).toHaveBeenNthCalledWith(1, 10, 22);
      expect(lineToSpy).toHaveBeenNthCalledWith(2, 10, 18);
      expect(lineToSpy).toHaveBeenNthCalledWith(3, 10, 18);
      expect(closePathSpy).toHaveBeenCalledTimes(1);
      expect(mockCtx.getFillCalls()).toBe(1);
    });

    it('restores canvas state even when ribbon fill throws', () => {
      const mockCtx = createMockCanvasContext();
      const restoreSpy = spyOn(mockCtx.ctx, 'restore');
      spyOn(mockCtx.ctx, 'fill').mockImplementation(() => {
        throw new Error('stroke fill failed');
      });
      const pen = new SketchPen(mockCtx.ctx);

      expect(() =>
        pen.drawStroke(
          {
            points: [
              { x: 0, y: 0, width: 2 },
              { x: 10, y: 0, width: 2 },
            ],
            alpha: 0.8,
          },
          TEST_INK_COLOR,
        ),
      ).toThrow('stroke fill failed');
      expect(restoreSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe('drawLine', () => {
    it('renders primary, overtrace, and requested retrace passes', () => {
      const mockCtx = createMockCanvasContext();
      const pen = new SketchPen(mockCtx.ctx);

      pen.drawLine({ from: { x: 0, y: 0 }, to: { x: 60, y: 0 } }, '#111', {
        baseWidth: 2,
        wobble: 0.8,
        seed: 1,
        retraceCount: 1,
      });

      // Primary + overtrace + 1 retrace = 3 passes.
      expect(mockCtx.getFillCalls()).toBe(3);
    });
  });

  describe('drawCircle', () => {
    it('renders primary, overtrace, and requested retrace passes', () => {
      const mockCtx = createMockCanvasContext();
      const pen = new SketchPen(mockCtx.ctx);

      pen.drawCircle({ cx: 30, cy: 30, radius: 14 }, '#222', {
        baseWidth: 2,
        wobble: 0.8,
        seed: 2,
        retraceCount: 2,
      });

      // Primary + overtrace + 2 retraces = 4 passes.
      expect(mockCtx.getFillCalls()).toBe(4);
    });
  });

  describe('drawDashedCircle', () => {
    it('renders primary and requested overtrace passes for every dash', () => {
      const mockCtx = createMockCanvasContext();
      const pen = new SketchPen(mockCtx.ctx);

      pen.drawDashedCircle({ cx: 30, cy: 30, radius: 14 }, '#222', {
        baseWidth: 2,
        wobble: 0.8,
        seed: 2,
        dashCount: 6,
        overtraceCount: 1,
      });

      // 6 dashes * (primary + 1 overtrace) = 12 passes.
      expect(mockCtx.getFillCalls()).toBe(12);
    });
  });

  describe('fillTintCircle', () => {
    for (const radius of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      it(`skips drawing for invalid radius ${radius}`, () => {
        const mockCtx = createMockCanvasContext();
        const pen = new SketchPen(mockCtx.ctx);

        pen.fillTintCircle({ cx: 40, cy: 40, radius }, TEST_TINT_COLOR);

        expect(mockCtx.getArcCalls()).toBe(0);
        expect(mockCtx.getFillCalls()).toBe(0);
      });
    }

    it('draws a filled circle for a positive radius', () => {
      const mockCtx = createMockCanvasContext();
      const pen = new SketchPen(mockCtx.ctx);

      pen.fillTintCircle({ cx: 40, cy: 40, radius: 18 }, TEST_TINT_COLOR);

      expect(mockCtx.getArcCalls()).toBe(1);
      expect(mockCtx.getFillCalls()).toBe(1);
    });

    it('restores canvas state even when tint fill throws', () => {
      const mockCtx = createMockCanvasContext();
      const restoreSpy = spyOn(mockCtx.ctx, 'restore');
      spyOn(mockCtx.ctx, 'fill').mockImplementation(() => {
        throw new Error('tint failed');
      });
      const pen = new SketchPen(mockCtx.ctx);

      expect(() =>
        pen.fillTintCircle({ cx: 40, cy: 40, radius: 18 }, TEST_TINT_COLOR),
      ).toThrow('tint failed');
      expect(restoreSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe('drawCenteredText', () => {
    it('configures bold centered typography before calling fillText', () => {
      const mockCtx = createMockCanvasContext();
      let capturedFont = '';
      let capturedAlign = '';
      let capturedBaseline = '';
      const fillTextSpy = spyOn(mockCtx.ctx, 'fillText').mockImplementation(
        () => {
          capturedFont = mockCtx.ctx.font;
          capturedAlign = mockCtx.ctx.textAlign;
          capturedBaseline = mockCtx.ctx.textBaseline;
        },
      );
      const pen = new SketchPen(mockCtx.ctx);

      pen.drawCenteredText({
        text: '4',
        x: 50,
        y: 60,
        fontSize: 20,
        color: TEST_INK_COLOR,
        bold: true,
      });

      expect(capturedFont.startsWith('700 20px ')).toBe(true);
      expect(capturedAlign).toBe('center');
      expect(capturedBaseline).toBe('middle');
      expect(fillTextSpy).toHaveBeenCalledWith('4', 50, 60.6);
    });

    it('uses regular weight 500 when bold is omitted', () => {
      const mockCtx = createMockCanvasContext();
      let capturedFont = '';
      const fillTextSpy = spyOn(mockCtx.ctx, 'fillText').mockImplementation(
        () => {
          capturedFont = mockCtx.ctx.font;
        },
      );
      const pen = new SketchPen(mockCtx.ctx);

      pen.drawCenteredText({
        text: '3',
        x: 50,
        y: 60,
        fontSize: 20,
        color: TEST_INK_COLOR,
      });

      expect(capturedFont.startsWith('500 20px ')).toBe(true);
      expect(fillTextSpy).toHaveBeenCalledWith('3', 50, 60.6);
    });

    it('restores canvas state even when fillText throws', () => {
      const mockCtx = createMockCanvasContext();
      const restoreSpy = spyOn(mockCtx.ctx, 'restore');
      spyOn(mockCtx.ctx, 'fillText').mockImplementation(() => {
        throw new Error('text failed');
      });
      const pen = new SketchPen(mockCtx.ctx);

      expect(() =>
        pen.drawCenteredText({
          text: '3',
          x: 50,
          y: 60,
          fontSize: 20,
          color: TEST_INK_COLOR,
        }),
      ).toThrow('text failed');
      expect(restoreSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe('progressive stroke reveals', () => {
    const segment = { from: { x: 10, y: 20 }, to: { x: 110, y: 20 } };
    const circle = { cx: 60, cy: 60, radius: 24 };
    const baseOpts = { baseWidth: 3, wobble: 1, seed: 42, retraceCount: 1 };
    const dashedOpts = {
      baseWidth: 3,
      wobble: 1,
      seed: 42,
      dashCount: 8,
      overtraceCount: 1,
    };

    interface CapturedStroke {
      readonly points: readonly {
        readonly x: number;
        readonly y: number;
        readonly width: number;
      }[];
      readonly alpha: number;
    }

    interface CapturedDrawResult {
      readonly strokes: readonly CapturedStroke[];
      readonly clipCalls: number;
      readonly fillCalls: number;
    }

    function captureStrokes(
      draw: (pen: SketchPen) => void,
    ): CapturedDrawResult {
      const mockCtx = createMockCanvasContext();
      const pen = new SketchPen(mockCtx.ctx);
      const strokes: CapturedStroke[] = [];
      const originalDrawStroke = pen.drawStroke.bind(pen);
      spyOn(pen, 'drawStroke').mockImplementation((stroke, color) => {
        strokes.push(stroke);
        originalDrawStroke(stroke, color);
      });
      draw(pen);
      return {
        strokes,
        clipCalls: mockCtx.getClipCalls(),
        fillCalls: mockCtx.getFillCalls(),
      };
    }

    it('skips drawing at progress <= 0 or NaN and matches full draw strokes at progress >= 1', () => {
      const zero = captureStrokes((pen) => {
        pen.drawLineReveal(segment, TEST_INK_COLOR, {
          ...baseOpts,
          progress: 0,
        });
        pen.drawCircleReveal(circle, TEST_INK_COLOR, {
          ...baseOpts,
          progress: -0.2,
        });
        pen.drawDashedCircleReveal(circle, TEST_INK_COLOR, {
          ...dashedOpts,
          progress: Number.NaN,
        });
      });

      expect(zero.fillCalls).toBe(0);
      expect(zero.clipCalls).toBe(0);

      const full = captureStrokes((pen) => {
        pen.drawLine(segment, TEST_INK_COLOR, baseOpts);
        pen.drawCircle(circle, TEST_INK_COLOR, baseOpts);
        pen.drawDashedCircle(circle, TEST_INK_COLOR, dashedOpts);
      });
      const revealed = captureStrokes((pen) => {
        pen.drawLineReveal(segment, TEST_INK_COLOR, {
          ...baseOpts,
          progress: 1,
        });
        pen.drawCircleReveal(circle, TEST_INK_COLOR, {
          ...baseOpts,
          progress: 1.5,
        });
        pen.drawDashedCircleReveal(circle, TEST_INK_COLOR, {
          ...dashedOpts,
          progress: 1,
        });
      });

      expect(revealed.clipCalls).toBe(0);
      expect(revealed.strokes).toEqual(full.strokes);
    });

    it('clips resting line and circle passes monotonically with identical stroke geometry (zero PRNG boil)', () => {
      const fullLine = captureStrokes((pen) => {
        pen.drawLine(segment, TEST_INK_COLOR, baseOpts);
      });
      const lineAt20 = captureStrokes((pen) => {
        pen.drawLineReveal(segment, TEST_INK_COLOR, {
          ...baseOpts,
          progress: 0.2,
        });
      });
      const lineAt30 = captureStrokes((pen) => {
        pen.drawLineReveal(segment, TEST_INK_COLOR, {
          ...baseOpts,
          progress: 0.3,
        });
      });

      expect(lineAt20.clipCalls).toBe(1);
      expect(lineAt30.clipCalls).toBe(1);
      expect(lineAt20.strokes).toEqual(fullLine.strokes);
      expect(lineAt30.strokes).toEqual(fullLine.strokes);

      const fullCircle = captureStrokes((pen) => {
        pen.drawCircle(circle, TEST_INK_COLOR, baseOpts);
      });
      const circleAt20 = captureStrokes((pen) => {
        pen.drawCircleReveal(circle, TEST_INK_COLOR, {
          ...baseOpts,
          progress: 0.2,
        });
      });
      const circleAt30 = captureStrokes((pen) => {
        pen.drawCircleReveal(circle, TEST_INK_COLOR, {
          ...baseOpts,
          progress: 0.3,
        });
      });

      expect(circleAt20.clipCalls).toBe(1);
      expect(circleAt30.clipCalls).toBe(1);
      expect(circleAt20.strokes).toEqual(fullCircle.strokes);
      expect(circleAt30.strokes).toEqual(fullCircle.strokes);
    });

    it('advances clip quad and radial wedge endpoints monotonically with progress', () => {
      const lineXs: number[] = [];
      for (const progress of [0.2, 0.6]) {
        const mockCtx = createMockCanvasContext();
        const xs: number[] = [];
        spyOn(mockCtx.ctx, 'lineTo').mockImplementation((x) => {
          if (mockCtx.getClipCalls() === 0) {
            xs.push(x);
          }
        });
        new SketchPen(mockCtx.ctx).drawLineReveal(segment, TEST_INK_COLOR, {
          ...baseOpts,
          progress,
        });
        lineXs.push(Math.max(...xs));
      }

      const arcSpans: number[] = [];
      for (const progress of [0.2, 0.6]) {
        const mockCtx = createMockCanvasContext();
        let span = 0;
        spyOn(mockCtx.ctx, 'arc').mockImplementation((...args) => {
          const [, , , startAngle, endAngle] = args;
          span = endAngle - startAngle;
        });
        new SketchPen(mockCtx.ctx).drawCircleReveal(circle, TEST_INK_COLOR, {
          ...baseOpts,
          progress,
        });
        arcSpans.push(span);
      }

      expect(lineXs[0]).toBeGreaterThan(segment.from.x);
      expect(lineXs[1]).toBeGreaterThan(lineXs[0] ?? 0);
      expect(arcSpans[0]).toBeCloseTo(Math.PI * 2 * 0.2, /* numDigits= */ 6);
      expect(arcSpans[1]).toBeCloseTo(Math.PI * 2 * 0.6, /* numDigits= */ 6);
    });

    it('slices dashed circle prefixes from exact full-stroke vertices without PRNG boil', () => {
      const full = captureStrokes((pen) => {
        pen.drawDashedCircle(circle, TEST_INK_COLOR, dashedOpts);
      });
      const at20 = captureStrokes((pen) => {
        pen.drawDashedCircleReveal(circle, TEST_INK_COLOR, {
          ...dashedOpts,
          progress: 0.2,
        });
      });
      const at30 = captureStrokes((pen) => {
        pen.drawDashedCircleReveal(circle, TEST_INK_COLOR, {
          ...dashedOpts,
          progress: 0.3,
        });
      });

      expect(at20.strokes.length).toBeGreaterThan(0);
      expect(at30.strokes.length).toBeGreaterThanOrEqual(at20.strokes.length);
      expect(at30.strokes.length).toBeLessThan(full.strokes.length);

      for (const sample of [at20.strokes, at30.strokes]) {
        for (const [strokeIndex, partial] of sample.entries()) {
          const reference = full.strokes[strokeIndex];
          expect(reference).toBeDefined();
          // Every non-interpolated vertex must match the full resting stroke.
          const wholeCount = Math.max(0, partial.points.length - 1);
          expect(partial.points.slice(0, wholeCount)).toEqual(
            reference?.points.slice(0, wholeCount) ?? [],
          );
        }
      }
    });

    it('validates dashed circle options upfront and reveals degenerate radius <= 0 center dots cleanly', () => {
      const mockCtx = createMockCanvasContext();
      const pen = new SketchPen(mockCtx.ctx);

      expect(() =>
        pen.drawDashedCircleReveal(circle, TEST_INK_COLOR, {
          ...dashedOpts,
          dashCount: 0,
          progress: 0,
        }),
      ).toThrow(RangeError);
      expect(() =>
        pen.drawDashedCircleReveal(circle, TEST_INK_COLOR, {
          ...dashedOpts,
          dashDuty: 1,
          progress: Number.NaN,
        }),
      ).toThrow(RangeError);

      const dotCtx = createMockCanvasContext();
      new SketchPen(dotCtx.ctx).drawDashedCircleReveal(
        { cx: 40, cy: 40, radius: 0 },
        TEST_INK_COLOR,
        { ...dashedOpts, progress: 0.25 },
      );

      // Only the primary center dot renders before DASHED_PRIMARY_REVEAL_END.
      expect(dotCtx.getFillCalls()).toBe(1);
    });
  });

  describe('stroke and ribbon caching', () => {
    const segment = { from: { x: 10, y: 20 }, to: { x: 110, y: 20 } };
    const circle = { cx: 60, cy: 60, radius: 24 };
    const lineOpts = {
      baseWidth: 3,
      wobble: 1,
      seed: 42,
      segments: 12,
      retraceCount: 1,
    };
    const circleOpts = {
      baseWidth: 3,
      wobble: 1,
      seed: 43,
      segments: 16,
      retraceCount: 1,
    };
    const dashedOpts = {
      baseWidth: 3,
      wobble: 1,
      seed: 44,
      dashCount: 6,
      dashDuty: 0.56,
      overtraceCount: 1,
    };

    /** Records canvas path operations emitted during `draw`. */
    function recordPathCalls(
      ctx: CanvasRenderingContext2D,
      draw: () => void,
    ): readonly string[] {
      const ops: string[] = [];
      const spies = [
        spyOn(ctx, 'beginPath').mockImplementation(() => {
          ops.push('beginPath');
        }),
        spyOn(ctx, 'moveTo').mockImplementation((x, y) => {
          ops.push(`moveTo(${x},${y})`);
        }),
        spyOn(ctx, 'quadraticCurveTo').mockImplementation((cpx, cpy, x, y) => {
          ops.push(`quadraticCurveTo(${cpx},${cpy},${x},${y})`);
        }),
        spyOn(ctx, 'lineTo').mockImplementation((x, y) => {
          ops.push(`lineTo(${x},${y})`);
        }),
        spyOn(ctx, 'closePath').mockImplementation(() => {
          ops.push('closePath');
        }),
        spyOn(ctx, 'fill').mockImplementation(() => {
          ops.push('fill');
        }),
      ];
      try {
        draw();
      } finally {
        for (const spy of spies) {
          spy.mockRestore();
        }
      }
      return ops;
    }

    /** Captures the exact `SketchStroke` object references passed to `drawStroke`. */
    function captureStrokeRefs(
      pen: SketchPen,
      draw: () => void,
    ): readonly unknown[] {
      const refs: unknown[] = [];
      const originalDrawStroke = pen.drawStroke.bind(pen);
      const spy = spyOn(pen, 'drawStroke').mockImplementation(
        (stroke, color) => {
          refs.push(stroke);
          originalDrawStroke(stroke, color);
        },
      );
      try {
        draw();
      } finally {
        spy.mockRestore();
      }
      return refs;
    }

    /** Asserts that two stroke reference lists match element-by-element via `toBe`. */
    function expectSameStrokeRefs(
      actual: readonly unknown[],
      expected: readonly unknown[],
    ): void {
      expect(actual).toHaveLength(expected.length);
      for (const [i, ref] of expected.entries()) {
        expect(actual[i]).toBe(ref);
      }
    }

    it('reuses cached strokes and ribbons for exact-key hits and shares reveal entries', () => {
      const mockCtx = createMockCanvasContext();
      const pen = new SketchPen(mockCtx.ctx);

      // Line + line reveal share one cached stroke set without re-expanding ribbons.
      const firstLine = captureStrokeRefs(pen, () => {
        pen.drawLine(segment, '#111', lineOpts);
      });
      const hypotSpy = spyOn(Math, 'hypot');
      const secondLine = captureStrokeRefs(pen, () => {
        pen.drawLine(segment, '#222', lineOpts);
      });
      expectSameStrokeRefs(secondLine, firstLine);
      expect(hypotSpy).not.toHaveBeenCalled();

      // Line reveal reuses cached strokes/ribbons (only 1 hypot for clip quad).
      const revealedLine = captureStrokeRefs(pen, () => {
        pen.drawLineReveal(segment, '#111', { ...lineOpts, progress: 0.5 });
      });
      expectSameStrokeRefs(revealedLine, firstLine);
      expect(hypotSpy).toHaveBeenCalledTimes(1);
      hypotSpy.mockRestore();

      // Circle + circle reveal share one entry with zero trig/ribbon re-synthesis.
      const firstCircle = captureStrokeRefs(pen, () => {
        pen.drawCircle(circle, '#111', circleOpts);
      });
      const circleCosSpy = spyOn(Math, 'cos');
      const circleHypotSpy = spyOn(Math, 'hypot');
      const secondCircle = captureStrokeRefs(pen, () => {
        pen.drawCircle(circle, '#222', circleOpts);
      });
      const revealedCircle = captureStrokeRefs(pen, () => {
        pen.drawCircleReveal(circle, '#111', { ...circleOpts, progress: 0.5 });
      });
      expect(circleCosSpy).not.toHaveBeenCalled();
      expect(circleHypotSpy).not.toHaveBeenCalled();
      circleCosSpy.mockRestore();
      circleHypotSpy.mockRestore();
      expectSameStrokeRefs(secondCircle, firstCircle);
      expectSameStrokeRefs(revealedCircle, firstCircle);

      // Dashed circle + dashed reveal share one entry without re-running trig.
      const firstDashed = captureStrokeRefs(pen, () => {
        pen.drawDashedCircle(circle, '#111', dashedOpts);
      });
      const dashedCosSpy = spyOn(Math, 'cos');
      const dashedHypotSpy = spyOn(Math, 'hypot');
      const secondDashed = captureStrokeRefs(pen, () => {
        pen.drawDashedCircle(circle, '#222', dashedOpts);
      });
      expect(dashedCosSpy).not.toHaveBeenCalled();
      expect(dashedHypotSpy).not.toHaveBeenCalled();
      dashedHypotSpy.mockRestore();
      pen.drawDashedCircleReveal(circle, '#111', {
        ...dashedOpts,
        progress: 0.5,
      });
      expect(dashedCosSpy).not.toHaveBeenCalled();
      dashedCosSpy.mockRestore();
      expectSameStrokeRefs(secondDashed, firstDashed);
    });

    it('keeps keys unquantized and isolates caches per SketchPen instance', () => {
      const penA = new SketchPen(createMockCanvasContext().ctx);
      const penB = new SketchPen(createMockCanvasContext().ctx);

      const baseLine = captureStrokeRefs(penA, () => {
        penA.drawLine(segment, TEST_INK_COLOR, lineOpts);
      });
      const subPixelLine = captureStrokeRefs(penA, () => {
        penA.drawLine(
          {
            from: { x: segment.from.x + 1e-4, y: segment.from.y },
            to: segment.to,
          },
          TEST_INK_COLOR,
          lineOpts,
        );
      });
      const otherPenLine = captureStrokeRefs(penB, () => {
        penB.drawLine(segment, TEST_INK_COLOR, lineOpts);
      });

      expect(subPixelLine[0]).not.toBe(baseLine[0]);
      expect(otherPenLine[0]).not.toBe(baseLine[0]);
      expect(otherPenLine).toEqual(baseLine);

      const baseCircle = captureStrokeRefs(penA, () => {
        penA.drawCircle(circle, TEST_INK_COLOR, circleOpts);
      });
      const subPixelCircle = captureStrokeRefs(penA, () => {
        penA.drawCircle(
          { ...circle, cx: circle.cx + 1e-4 },
          TEST_INK_COLOR,
          circleOpts,
        );
      });
      expect(subPixelCircle[0]).not.toBe(baseCircle[0]);

      const baseDashed = captureStrokeRefs(penA, () => {
        penA.drawDashedCircle(circle, TEST_INK_COLOR, dashedOpts);
      });
      const dutyChangedDashed = captureStrokeRefs(penA, () => {
        penA.drawDashedCircle(circle, TEST_INK_COLOR, {
          ...dashedOpts,
          dashDuty: 0.5601,
        });
      });
      expect(dutyChangedDashed[0]).not.toBe(baseDashed[0]);
    });

    it('protects recently hit entries under strict-LRU eviction above cap', () => {
      const mockCtx = createMockCanvasContext();
      const pen = new SketchPen(mockCtx.ctx);
      const compactOpts = {
        baseWidth: 2,
        wobble: 0.5,
        segments: 2,
        retraceCount: 0,
      };

      const entryA = captureStrokeRefs(pen, () => {
        pen.drawLine(segment, TEST_INK_COLOR, { ...compactOpts, seed: 1 });
      });
      const entryB = captureStrokeRefs(pen, () => {
        pen.drawLine(segment, TEST_INK_COLOR, { ...compactOpts, seed: 2 });
      });

      for (let seed = 3; seed <= STROKE_CACHE_MAX_ENTRIES; seed += 1) {
        pen.drawLine(segment, TEST_INK_COLOR, { ...compactOpts, seed });
      }

      // Refresh entry A to MRU so entry B becomes the LRU eviction victim.
      const refreshedA = captureStrokeRefs(pen, () => {
        pen.drawLine(segment, TEST_INK_COLOR, { ...compactOpts, seed: 1 });
      });
      expect(refreshedA[0]).toBe(entryA[0]);

      // Exceed capacity by 1 entry -> evicts entry B, preserving entry A.
      pen.drawLine(segment, TEST_INK_COLOR, {
        ...compactOpts,
        seed: STROKE_CACHE_MAX_ENTRIES + 1,
      });

      const survivingA = captureStrokeRefs(pen, () => {
        pen.drawLine(segment, TEST_INK_COLOR, { ...compactOpts, seed: 1 });
      });
      const rebuiltB = captureStrokeRefs(pen, () => {
        pen.drawLine(segment, TEST_INK_COLOR, { ...compactOpts, seed: 2 });
      });

      expect(survivingA[0]).toBe(entryA[0]);
      expect(rebuiltB[0]).not.toBe(entryB[0]);
      expect(rebuiltB).toEqual(entryB);
    });

    it('never caches ribbons for external SketchStroke inputs passed to drawStroke', () => {
      const mockCtx = createMockCanvasContext();
      const pen = new SketchPen(mockCtx.ctx);
      const externalStroke = {
        points: [
          { x: 0, y: 0, width: 2 },
          { x: 10, y: 4, width: 3 },
          { x: 20, y: 0, width: 2 },
        ],
        alpha: 0.85,
      };

      const beforeOps = recordPathCalls(mockCtx.ctx, () => {
        pen.drawStroke(externalStroke, TEST_INK_COLOR);
      });

      externalStroke.points[1] = { x: 10, y: 28, width: 6 };
      externalStroke.points.push({ x: 30, y: 6, width: 2 });

      const afterOps = recordPathCalls(mockCtx.ctx, () => {
        pen.drawStroke(externalStroke, TEST_INK_COLOR);
      });

      const freshCtx = createMockCanvasContext();
      const freshPen = new SketchPen(freshCtx.ctx);
      const expectedOps = recordPathCalls(freshCtx.ctx, () => {
        freshPen.drawStroke(externalStroke, TEST_INK_COLOR);
      });

      expect(afterOps).not.toEqual(beforeOps);
      expect(afterOps).toEqual(expectedOps);
    });

    it('traces reverse-indexed right ribbon contours with identical path calls and no array reversal', () => {
      const mockCtx = createMockCanvasContext();
      const pen = new SketchPen(mockCtx.ctx);
      const reverseSpy = spyOn(Array.prototype, 'reverse');

      const ops = recordPathCalls(mockCtx.ctx, () => {
        pen.drawStroke(
          {
            points: [
              { x: 0, y: 0, width: 2 },
              { x: 10, y: 0, width: 4 },
              { x: 20, y: 0, width: 6 },
              { x: 30, y: 0, width: 2 },
            ],
            alpha: 0.8,
          },
          TEST_INK_COLOR,
        );
      });
      const reverseCalls = reverseSpy.mock.calls.length;
      reverseSpy.mockRestore();

      expect(reverseCalls).toBe(0);
      expect(ops).toEqual([
        'beginPath',
        'moveTo(0,1)',
        'quadraticCurveTo(10,2,15,2.5)',
        'quadraticCurveTo(20,3,25,2)',
        'lineTo(30,1)',
        'lineTo(30,-1)',
        'quadraticCurveTo(20,-3,15,-2.5)',
        'quadraticCurveTo(10,-2,5,-1.5)',
        'lineTo(0,-1)',
        'closePath',
        'fill',
      ]);
    });
  });
});
