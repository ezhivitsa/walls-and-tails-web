/**
 * Application entry point wiring the DOM stage, responsive `CanvasViewport`,
 * and hand-drawn `BoardRenderer`.
 *
 * Starts with an empty 6x6 board until gameplay wiring (Issues #9–#11) lands.
 * In Playwright preview builds (`VITE_ENABLE_TEST_HOOK=true`), registers a
 * strictly validated `board:render` CustomEvent listener so E2E visual tests
 * can inject arbitrary board states without bundling test fixtures.
 */
import './styles/main.css';
import { BoardRenderer, type BoardRenderState } from './canvas/boardRenderer';
import { SketchPen } from './canvas/sketchPen';
import { CanvasViewport, type ViewportLayout } from './canvas/viewport';
import {
  BOARD_RENDER_EVENT,
  GAME_CANVAS_ELEMENT_ID,
  STAGE_ELEMENT_ID,
} from './constants';
import {
  TARGET_TYPES,
  WallSide,
  type CellCoord,
  type TailStep,
  type Target,
  type WallEdge,
} from './game/types';

const VALID_TARGET_TYPES: ReadonlySet<unknown> = new Set(TARGET_TYPES);

/** Checks whether a value is a non-null, non-array object. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Checks whether a value is a CellCoord with integer row and col indices. */
function isCellCoord(value: unknown): value is CellCoord {
  return (
    isRecord(value) &&
    Number.isInteger(value.row) &&
    Number.isInteger(value.col)
  );
}

/** Checks whether a value is a WallEdge with integer coordinates and side. */
function isWallEdge(value: unknown): value is WallEdge {
  return (
    isRecord(value) &&
    Number.isInteger(value.row) &&
    Number.isInteger(value.col) &&
    (value.side === WallSide.TOP || value.side === WallSide.RIGHT)
  );
}

/** Checks whether a value is a TailStep with a valid cell and finite number. */
function isTailStep(value: unknown): value is TailStep {
  return (
    isRecord(value) &&
    isCellCoord(value.cell) &&
    typeof value.number === 'number' &&
    Number.isFinite(value.number)
  );
}

/** Checks whether a value is a Target with a valid cell and TargetType. */
function isTarget(value: unknown): value is Target {
  return (
    isRecord(value) &&
    isCellCoord(value.cell) &&
    VALID_TARGET_TYPES.has(value.type)
  );
}

/** Checks whether an untrusted event payload is a valid BoardRenderState. */
function isBoardRenderState(value: unknown): value is BoardRenderState {
  return (
    isRecord(value) &&
    Array.isArray(value.activeWalls) &&
    value.activeWalls.every(isWallEdge) &&
    Array.isArray(value.steps) &&
    value.steps.every(isTailStep) &&
    (value.target === null || isTarget(value.target))
  );
}

/**
 * Initializes the game canvas, wires the stateful renderer and viewport
 * observer, and draws the initial board.
 */
function bootstrap(): void {
  const stage = document.getElementById(STAGE_ELEMENT_ID);
  const canvas = document.getElementById(GAME_CANVAS_ELEMENT_ID);

  if (
    !(stage instanceof HTMLElement) ||
    !(canvas instanceof HTMLCanvasElement)
  ) {
    throw new Error('Required #stage or #game-canvas elements were not found.');
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to initialize 2D canvas context.');
  }

  // Cache the latest layout from CanvasViewport so state-driven redraws avoid
  // calling viewport.update() and triggering getBoundingClientRect() reflows.
  let boardState: BoardRenderState | undefined;
  let currentLayout: ViewportLayout | null = null;
  const renderer = new BoardRenderer(new SketchPen(ctx));
  const viewport = new CanvasViewport(canvas, stage, (layout) => {
    currentLayout = layout;
    renderer.render(layout, boardState);
  });

  // TODO(#11): remove once the HUD/engine wiring renders GameState directly.
  if (import.meta.env.VITE_ENABLE_TEST_HOOK === 'true') {
    canvas.addEventListener(BOARD_RENDER_EVENT, (event) => {
      if (
        !(event instanceof CustomEvent) ||
        !isBoardRenderState(event.detail) ||
        !currentLayout
      ) {
        return;
      }
      // Render before committing boardState so a throwing render never poisons
      // subsequent resize redraws with an invalid state.
      renderer.render(currentLayout, event.detail);
      boardState = event.detail;
    });
  }

  viewport.attach();
}

bootstrap();
