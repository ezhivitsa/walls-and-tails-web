import { FIELD_COLS, FIELD_ROWS, FIELD_THEME } from '../constants';
import type { ViewportLayout } from './viewport';

/**
 * Renders the empty 6x6 torus game field onto a 2D canvas context using the
 * computed HiDPI viewport layout.
 */
export function renderEmptyField(
  ctx: CanvasRenderingContext2D,
  layout: ViewportLayout,
): void {
  const {
    width,
    height,
    dpr,
    fieldX,
    fieldY,
    fieldSize,
    cellSize,
    overhang,
    gridLineWidth,
  } = layout;

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  ctx.fillStyle = FIELD_THEME.paper;
  ctx.fillRect(0, 0, width, height);

  ctx.save();
  ctx.strokeStyle = FIELD_THEME.torusFrame;
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 6]);
  ctx.strokeRect(fieldX, fieldY, fieldSize, fieldSize);
  ctx.restore();

  ctx.strokeStyle = FIELD_THEME.gridInk;
  ctx.lineWidth = gridLineWidth;
  ctx.lineCap = 'round';
  ctx.beginPath();

  for (let col = 1; col < FIELD_COLS; col += 1) {
    const x = fieldX + col * cellSize;
    ctx.moveTo(x, fieldY - overhang);
    ctx.lineTo(x, fieldY + fieldSize + overhang);
  }

  for (let row = 1; row < FIELD_ROWS; row += 1) {
    const y = fieldY + row * cellSize;
    ctx.moveTo(fieldX - overhang, y);
    ctx.lineTo(fieldX + fieldSize + overhang, y);
  }

  ctx.stroke();
  ctx.restore();
}
