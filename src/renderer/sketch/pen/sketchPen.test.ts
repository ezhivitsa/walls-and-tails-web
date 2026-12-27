/**
 * Unit tests for `SketchPen` canvas state restoration, paper grain capping,
 * stroke ribbon/dot rendering, tint circles, and centered typography
 * (`src/renderer/sketch/pen/sketchPen.ts`).
 */
import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';

import { createMockCanvasContext } from 'src/renderer/testing/testUtils';

import { type ClipRect, SketchPen } from './sketchPen';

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

    it('skips drawing at progress <= 0 or NaN and matches full draw at progress >= 1', () => {
      const zeroCtx = createMockCanvasContext();
      const zeroPen = new SketchPen(zeroCtx.ctx);
      zeroPen.drawLineReveal(segment, TEST_INK_COLOR, {
        ...baseOpts,
        progress: 0,
      });
      zeroPen.drawCircleReveal(circle, TEST_INK_COLOR, {
        ...baseOpts,
        progress: -0.2,
      });
      zeroPen.drawDashedCircleReveal(circle, TEST_INK_COLOR, {
        baseWidth: 3,
        wobble: 1,
        seed: 42,
        dashCount: 8,
        progress: Number.NaN,
      });
      expect(zeroCtx.getFillCalls()).toBe(0);

      const fullCtx = createMockCanvasContext();
      const revealCtx = createMockCanvasContext();
      const fullPen = new SketchPen(fullCtx.ctx);
      const revealPen = new SketchPen(revealCtx.ctx);

      fullPen.drawLine(segment, TEST_INK_COLOR, baseOpts);
      revealPen.drawLineReveal(segment, TEST_INK_COLOR, {
        ...baseOpts,
        progress: 1,
      });
      fullPen.drawCircle(circle, TEST_INK_COLOR, baseOpts);
      revealPen.drawCircleReveal(circle, TEST_INK_COLOR, {
        ...baseOpts,
        progress: 1.5,
      });
      fullPen.drawDashedCircle(circle, TEST_INK_COLOR, {
        baseWidth: 3,
        wobble: 1,
        seed: 42,
        dashCount: 8,
      });
      revealPen.drawDashedCircleReveal(circle, TEST_INK_COLOR, {
        baseWidth: 3,
        wobble: 1,
        seed: 42,
        dashCount: 8,
        progress: 1,
      });

      expect(revealCtx.getFillCalls()).toBe(fullCtx.getFillCalls());
    });

    it('reveals partial line, solid circle, and dashed circle prefixes smoothly without PRNG boil', () => {
      const lineCtx = createMockCanvasContext();
      const circleCtx = createMockCanvasContext();
      const dashCtx = createMockCanvasContext();

      new SketchPen(lineCtx.ctx).drawLineReveal(segment, TEST_INK_COLOR, {
        ...baseOpts,
        progress: 0.25,
      });
      new SketchPen(circleCtx.ctx).drawCircleReveal(circle, TEST_INK_COLOR, {
        ...baseOpts,
        progress: 0.25,
      });
      new SketchPen(dashCtx.ctx).drawDashedCircleReveal(
        circle,
        TEST_INK_COLOR,
        {
          baseWidth: 3,
          wobble: 1,
          seed: 42,
          dashCount: 8,
          overtraceCount: 1,
          progress: 0.25,
        },
      );

      // At progress=0.25 (< 0.35), only the primary pass paints on line/circle,
      // and fewer than all 16 dashes paint on the dashed circle.
      expect(lineCtx.getFillCalls()).toBe(1);
      expect(circleCtx.getFillCalls()).toBe(1);
      expect(dashCtx.getFillCalls()).toBeGreaterThan(0);
      expect(dashCtx.getFillCalls()).toBeLessThan(16);
    });
  });
});
