import { FIELD_COLS, FIELD_ROWS, FIELD_THEME } from '../constants';
import { createSeededRandom, drawHandDrawnLine } from './sketch';
import type { ViewportLayout } from './viewport';

/**
 * Clears the canvas transparently over the unified page paper sheet and adds
 * faint deterministic paper grain speckles across the drawing area.
 */
function drawPaperGrain(
  ctx: CanvasRenderingContext2D,
  layout: ViewportLayout,
): void {
  const { width, height } = layout;

  ctx.clearRect(0, 0, width, height);

  const rand = createSeededRandom(4207);
  const grainCount = Math.min(260, Math.round((width * height) / 4200));

  ctx.save();
  ctx.fillStyle = FIELD_THEME.paperGrain;
  for (let i = 0; i < grainCount; i += 1) {
    const gx = rand() * width;
    const gy = rand() * height;
    const radius = 0.5 + rand() * 0.85;
    ctx.beginPath();
    ctx.arc(gx, gy, radius, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Renders the empty 6x6 hand-drawn torus game field onto a 2D canvas context
 * using crooked, variable-width, multi-traced ink strokes on a paper sheet.
 */
export function renderEmptyField(
  ctx: CanvasRenderingContext2D,
  layout: ViewportLayout,
): void {
  const { dpr, fieldX, fieldY, fieldSize, cellSize, overhang, gridLineWidth } =
    layout;

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  drawPaperGrain(ctx, layout);

  const wobble = Math.max(1.4, cellSize * 0.032);
  const strokeWidth = gridLineWidth * 1.25;
  const endRand = createSeededRandom(913);

  // Five interior vertical hand-drawn lines with organic uneven overhangs.
  for (let col = 1; col < FIELD_COLS; col += 1) {
    const x = fieldX + col * cellSize;
    const topExt = overhang * (0.7 + endRand() * 0.65);
    const bottomExt = overhang * (0.7 + endRand() * 0.65);
    const inkColor =
      col % 2 === 0 ? FIELD_THEME.gridInkDeep : FIELD_THEME.gridInk;

    drawHandDrawnLine(
      ctx,
      x,
      fieldY - topExt,
      x,
      fieldY + fieldSize + bottomExt,
      inkColor,
      {
        baseWidth: strokeWidth,
        wobble,
        seed: 1000 + col * 97,
        retraceCount: 3 + (col % 2),
      },
    );
  }

  // Five interior horizontal hand-drawn lines with organic uneven overhangs.
  for (let row = 1; row < FIELD_ROWS; row += 1) {
    const y = fieldY + row * cellSize;
    const leftExt = overhang * (0.7 + endRand() * 0.65);
    const rightExt = overhang * (0.7 + endRand() * 0.65);
    const inkColor =
      row % 2 === 0 ? FIELD_THEME.gridInk : FIELD_THEME.gridInkDeep;

    drawHandDrawnLine(
      ctx,
      fieldX - leftExt,
      y,
      fieldX + fieldSize + rightExt,
      y,
      inkColor,
      {
        baseWidth: strokeWidth,
        wobble,
        seed: 2000 + row * 113,
        retraceCount: 3 + ((row + 1) % 2),
      },
    );
  }

  ctx.restore();
}
