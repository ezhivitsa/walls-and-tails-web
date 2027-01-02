/**
 * Quarantined E2E visual-test bridge for injecting `BoardRenderState` payloads
 * into `#game-canvas` via a CustomEvent during Playwright preview builds.
 *
 * Kept side-effect-free so production builds (`VITE_ENABLE_TEST_HOOK` unset)
 * tree-shake this module away completely.
 */
import {
  type CellCoord,
  type Direction,
  DIRECTIONS,
  type TailStep,
  type Target,
  TARGET_TYPES,
  type WallEdge,
  WallSide,
} from '@walls-and-tails/shared/game';

import {
  GAME_CANVAS_ELEMENT_ID,
  GAME_ROOT_ELEMENT_ID,
  STAGE_ELEMENT_ID,
} from '../domIds';
import {
  type BoardCanvas,
  type BoardOverlay,
  BoardOverlayKind,
  type BoardRenderState,
} from '../renderer';

/** Query parameter enabling bare canvas-only mode for board entity tests. */
export const BOARD_ONLY_QUERY_PARAM = 'e2e=board';

/** CustomEvent name on #game-canvas used to inject render states in E2E. */
export const BOARD_RENDER_EVENT = 'board:render';

/** Unique `data-e2e` marker emitted by `mountBoardOnlyStage`. */
export const BOARD_ONLY_STAGE_MARKER = 'board-only-stage';

/** Reports whether the current page URL requested bare canvas-only E2E mode. */
export function isBoardOnlyTestMode(search: string): boolean {
  const [key, value] = BOARD_ONLY_QUERY_PARAM.split('=');
  return key !== undefined && new URLSearchParams(search).get(key) === value;
}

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

/** Checks whether a value is a TailStep with a valid cell and step number. */
function isTailStep(value: unknown): value is TailStep {
  return (
    isRecord(value) &&
    isCellCoord(value.cell) &&
    typeof value.number === 'number' &&
    Number.isInteger(value.number) &&
    value.number >= 0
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

/** Checks whether a value is a valid Direction enum member. */
function isDirection(value: unknown): value is Direction {
  return DIRECTIONS.some((direction) => direction === value);
}

/** Checks whether a value is a valid declarative BoardOverlay descriptor. */
function isBoardOverlay(value: unknown): value is BoardOverlay {
  if (!isRecord(value)) {
    return false;
  }
  switch (value.kind) {
    case BoardOverlayKind.WALL_SPOTLIGHT:
      return isWallEdge(value.wall);
    case BoardOverlayKind.PATH_ARROW:
      return isCellCoord(value.from) && isDirection(value.direction);
    case BoardOverlayKind.CELL_FOCUS:
      return isCellCoord(value.cell);
    default:
      return false;
  }
}

/** Checks whether a value is a dense array whose every entry passes `guard`. */
function isDenseArrayOf<T>(
  value: unknown,
  guard: (item: unknown) => item is T,
): value is readonly T[] {
  if (!Array.isArray(value)) {
    return false;
  }
  for (let i = 0; i < value.length; i += 1) {
    if (!(i in value) || !guard(value[i])) {
      return false;
    }
  }
  return true;
}

/** Checks whether an untrusted event payload is a valid BoardRenderState. */
function isBoardRenderState(value: unknown): value is BoardRenderState {
  return (
    isRecord(value) &&
    isDenseArrayOf(value.activeWalls, isWallEdge) &&
    isDenseArrayOf(value.steps, isTailStep) &&
    (value.target === null || isTarget(value.target)) &&
    (value.overlays === undefined ||
      isDenseArrayOf(value.overlays, isBoardOverlay))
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

/** Builds the legacy bare-canvas heading element for board-only E2E tests. */
function createBoardOnlyHeading(doc: Document): HTMLElement {
  const title = doc.createElement('h1');
  title.textContent = 'Walls and Tails';
  title.style.margin = '0';
  title.style.padding = '0.75rem 1rem 0';
  title.style.color = 'var(--color-ui-ink)';
  title.style.fontSize = 'clamp(1rem, 2.6vmin, 1.5rem)';
  title.style.fontWeight = '600';
  title.style.letterSpacing = '0.08em';
  title.style.textTransform = 'uppercase';
  return title;
}

/** Builds the standalone flex `<main>` wrapper for board-only E2E tests. */
function createBoardOnlyRoot(doc: Document): HTMLElement {
  const root = doc.createElement('main');
  root.id = GAME_ROOT_ELEMENT_ID;
  root.setAttribute('data-e2e', BOARD_ONLY_STAGE_MARKER);
  root.style.position = 'relative';
  root.style.display = 'flex';
  root.style.flexDirection = 'column';
  root.style.alignItems = 'center';
  root.style.width = '100%';
  root.style.height = '100dvh';
  root.style.padding = 'var(--safe-y) var(--safe-x)';
  root.style.background =
    'radial-gradient(circle, transparent 35%, var(--color-edge))';
  return root;
}

/**
 * Mounts the legacy bare-canvas shell inside `appRoot` for board-only visual
 * regression tests without shipping dead markup or global CSS into production.
 */
export function mountBoardOnlyStage(appRoot: HTMLElement): BoardOnlyStageNodes {
  const doc = appRoot.ownerDocument;
  const root = createBoardOnlyRoot(doc);
  const title = createBoardOnlyHeading(doc);

  const stage = doc.createElement('div');
  stage.id = STAGE_ELEMENT_ID;
  stage.style.flex = '1';
  stage.style.minHeight = '0';
  stage.style.minWidth = '0';
  stage.style.width = '100%';
  stage.style.touchAction = 'none';
  stage.style.userSelect = 'none';

  const canvas = doc.createElement('canvas');
  canvas.id = GAME_CANVAS_ELEMENT_ID;
  canvas.style.display = 'block';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.touchAction = 'none';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Walls and Tails game field');

  stage.append(canvas);
  root.append(title, stage);
  appRoot.replaceChildren(root);
  return { stage, canvas };
}
