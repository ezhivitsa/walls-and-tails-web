/**
 * Unit tests for `SketchPen` canvas state restoration, paper grain capping,
 * stroke ribbon/dot rendering, tint circles, and centered typography
 * (`src/renderer/sketch/pen/sketchPen.ts`).
 */
import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';

import { createMockCanvasContext } from 'src/renderer/testing/testUtils';

import { SketchPen } from './sketchPen';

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
      const pen = new SketchPen(mockCtx.ctx);
      let drew = false;

      pen.withFrame({ dpr: 2, width: 400, height: 300 }, () => {
        drew = true;
      });

      expect(drew).toBe(true);
      expect(saveSpy).toHaveBeenCalledTimes(1);
      expect(transformSpy).toHaveBeenCalledWith(2, 0, 0, 2, 0, 0);
      expect(mockCtx.getClearRectCalls()).toBe(1);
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
      expect(mockCtx.getFillCalls()).toBe(1);
      expect(restoreSpy).toHaveBeenCalledTimes(1);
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

  describe('drawLine and drawCircle', () => {
    it('renders every generated pass for lines and circles', () => {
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

      pen.drawCircle({ cx: 30, cy: 30, radius: 14 }, '#222', {
        baseWidth: 2,
        wobble: 0.8,
        seed: 2,
        retraceCount: 2,
      });
      // Adds primary + overtrace + 2 retraces = 4 passes (total 7).
      expect(mockCtx.getFillCalls()).toBe(7);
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

    it('draws a filled circle for a positive radius and restores on throw', () => {
      const mockCtx = createMockCanvasContext();
      const pen = new SketchPen(mockCtx.ctx);

      pen.fillTintCircle({ cx: 40, cy: 40, radius: 18 }, TEST_TINT_COLOR);
      expect(mockCtx.getArcCalls()).toBe(1);
      expect(mockCtx.getFillCalls()).toBe(1);

      const restoreSpy = spyOn(mockCtx.ctx, 'restore');
      spyOn(mockCtx.ctx, 'fill').mockImplementation(() => {
        throw new Error('tint failed');
      });
      expect(() =>
        pen.fillTintCircle({ cx: 40, cy: 40, radius: 18 }, TEST_TINT_COLOR),
      ).toThrow('tint failed');
      expect(restoreSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe('drawCenteredText', () => {
    it('configures centered font weight and restores state on throw', () => {
      const mockCtx = createMockCanvasContext();
      const fillTextSpy = spyOn(mockCtx.ctx, 'fillText');
      const pen = new SketchPen(mockCtx.ctx);

      pen.drawCenteredText({
        text: '4',
        x: 50,
        y: 60,
        fontSize: 20,
        color: TEST_INK_COLOR,
        bold: true,
      });

      expect(mockCtx.ctx.font.startsWith('700 20px ')).toBe(true);
      expect(mockCtx.ctx.textAlign).toBe('center');
      expect(mockCtx.ctx.textBaseline).toBe('middle');
      expect(fillTextSpy).toHaveBeenCalledWith('4', 50, 60 + 20 * 0.03);

      const restoreSpy = spyOn(mockCtx.ctx, 'restore');
      fillTextSpy.mockImplementation(() => {
        throw new Error('text failed');
      });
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
});
