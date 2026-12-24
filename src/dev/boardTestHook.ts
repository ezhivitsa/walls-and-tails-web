/**
 * Quarantined E2E visual-test bridge for injecting `BoardRenderState` payloads
 * into `#game-canvas` via a CustomEvent during Playwright preview builds.
 *
 * Kept side-effect-free so production builds (`VITE_ENABLE_TEST_HOOK` unset)
 * tree-shake this module away completely.
 */
import {
  GAME_CANVAS_ELEMENT_ID,
  GAME_ROOT_ELEMENT_ID,
  STAGE_ELEMENT_ID,
} from '../domIds';
import {
  type CellCoord,
  type TailStep,
  type Target,
  TARGET_TYPES,
  type WallEdge,
  WallSide,
} from '../game';
import type { BoardCanvas, BoardRenderState } from '../renderer';

/** CustomEvent name on #game-canvas used to inject render states in E2E. */
export const BOARD_RENDER_EVENT = 'board:render';

/** Checks whether a value is a non-null, non-array object. */
export function isRecord(value: unknown): value is Record<string, unknown> {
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
    TARGET_TYPES.some((type) => type === value.type)
  );
}

/** Checks whether an untrusted event payload is a valid BoardRenderState. */
export function isBoardRenderState(value: unknown): value is BoardRenderState {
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
 * Attaches a validated `board:render` CustomEvent listener to `target` and
 * returns a cleanup callback that removes the listener.
 */
export function attachBoardTestHook(
  target: EventTarget,
  board: Pick<BoardCanvas, 'render'>,
): () => void {
  const handleRenderEvent = (event: Event): void => {
    if (!(event instanceof CustomEvent) || !isBoardRenderState(event.detail)) {
      return;
    }
    board.render(event.detail);
  };

  target.addEventListener(BOARD_RENDER_EVENT, handleRenderEvent);
  return () => {
    target.removeEventListener(BOARD_RENDER_EVENT, handleRenderEvent);
  };
}

/** DOM elements mounted for quarantined board-only canvas regression tests. */
export interface BoardOnlyStageNodes {
  readonly stage: HTMLElement;
  readonly canvas: HTMLCanvasElement;
}

/**
 * Mounts the legacy bare-canvas shell inside `appRoot` for board-only visual
 * regression tests without shipping dead markup or CSS into production.
 */
export function mountBoardOnlyStage(appRoot: HTMLElement): BoardOnlyStageNodes {
  const doc = appRoot.ownerDocument;
  const root = doc.createElement('main');
  root.id = GAME_ROOT_ELEMENT_ID;
  root.className = 'game';

  const title = doc.createElement('h1');
  title.textContent = 'Walls and Tails';
  title.style.margin = '0';
  title.style.padding = '0.75rem 1rem 0';
  title.style.color = 'var(--color-ui-ink)';
  title.style.fontSize = 'clamp(1rem, 2.6vmin, 1.5rem)';
  title.style.fontWeight = '600';
  title.style.letterSpacing = '0.08em';
  title.style.textTransform = 'uppercase';

  const stage = doc.createElement('div');
  stage.id = STAGE_ELEMENT_ID;
  stage.className = 'game__stage';

  const canvas = doc.createElement('canvas');
  canvas.id = GAME_CANVAS_ELEMENT_ID;
  canvas.className = 'game__canvas';
  canvas.setAttribute('role', 'application');
  canvas.setAttribute('aria-label', 'Walls and Tails game field');

  stage.append(canvas);
  root.append(title, stage);
  appRoot.replaceChildren(root);
  return { stage, canvas };
}
