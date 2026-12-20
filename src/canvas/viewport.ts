import {
  FIELD_COLS,
  MAX_DEVICE_PIXEL_RATIO,
  MAX_FIELD_SIZE_PX,
} from '../constants';

export interface ViewportLayout {
  width: number;
  height: number;
  dpr: number;
  fieldX: number;
  fieldY: number;
  fieldSize: number;
  cellSize: number;
  overhang: number;
  gridLineWidth: number;
}

export interface CellRect {
  x: number;
  y: number;
  cx: number;
  cy: number;
  size: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function calculateViewportLayout(
  rawWidth: number,
  rawHeight: number,
  rawDpr = 1,
): ViewportLayout {
  const width = Math.max(1, Math.round(rawWidth));
  const height = Math.max(1, Math.round(rawHeight));
  const dpr = clamp(rawDpr || 1, 1, MAX_DEVICE_PIXEL_RATIO);

  const margin = clamp(Math.round(Math.min(width, height) * 0.06), 12, 40);
  const availableWidth = Math.max(FIELD_COLS, width - margin * 2);
  const availableHeight = Math.max(FIELD_COLS, height - margin * 2);

  const rawFieldSize = Math.floor(
    Math.min(availableWidth, availableHeight, MAX_FIELD_SIZE_PX),
  );
  const alignedSize = rawFieldSize - (rawFieldSize % FIELD_COLS);
  const fieldSize = Math.max(FIELD_COLS, alignedSize);
  const cellSize = fieldSize / FIELD_COLS;

  const fieldX = Math.floor((width - fieldSize) / 2);
  const fieldY = Math.floor((height - fieldSize) / 2);
  const overhang = clamp(cellSize * 0.14, 4, 14);
  const gridLineWidth = clamp(cellSize * 0.04, 1.5, 3.5);

  return {
    width,
    height,
    dpr,
    fieldX,
    fieldY,
    fieldSize,
    cellSize,
    overhang,
    gridLineWidth,
  };
}

export function cellToCanvas(
  layout: ViewportLayout,
  row: number,
  col: number,
): CellRect {
  const x = layout.fieldX + col * layout.cellSize;
  const y = layout.fieldY + row * layout.cellSize;
  return {
    x,
    y,
    cx: x + layout.cellSize / 2,
    cy: y + layout.cellSize / 2,
    size: layout.cellSize,
  };
}

export class CanvasViewport {
  private readonly canvas: HTMLCanvasElement;
  private readonly container: HTMLElement;
  private readonly onResize: (layout: ViewportLayout) => void;
  private resizeObserver: ResizeObserver | null = null;
  private readonly handleWindowResize: () => void;

  constructor(
    canvas: HTMLCanvasElement,
    container: HTMLElement,
    onResize: (layout: ViewportLayout) => void,
  ) {
    this.canvas = canvas;
    this.container = container;
    this.onResize = onResize;
    this.handleWindowResize = () => {
      this.update();
    };
  }

  attach(): ViewportLayout {
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        this.update();
      });
      this.resizeObserver.observe(this.container);
    }

    window.addEventListener('resize', this.handleWindowResize, {
      passive: true,
    });

    return this.update();
  }

  detach(): void {
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    window.removeEventListener('resize', this.handleWindowResize);
  }

  update(): ViewportLayout {
    const rect = this.container.getBoundingClientRect();
    const layout = calculateViewportLayout(
      rect.width || window.innerWidth,
      rect.height || window.innerHeight,
      window.devicePixelRatio || 1,
    );

    const backingWidth = Math.round(layout.width * layout.dpr);
    const backingHeight = Math.round(layout.height * layout.dpr);

    if (
      this.canvas.width !== backingWidth ||
      this.canvas.height !== backingHeight
    ) {
      this.canvas.width = backingWidth;
      this.canvas.height = backingHeight;
      this.canvas.style.width = `${layout.width}px`;
      this.canvas.style.height = `${layout.height}px`;
    }

    this.onResize(layout);
    return layout;
  }
}
