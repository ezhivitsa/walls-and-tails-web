import { describe, expect, it } from 'bun:test';

import { Direction, TargetType, WallSide } from '@walls-and-tails/shared/game';

import { BoardOverlayKind, type BoardRenderState } from '../renderer';
import {
  attachBoardTestHook,
  BOARD_ONLY_QUERY_PARAM,
  BOARD_ONLY_STAGE_MARKER,
  BOARD_RENDER_EVENT,
  isBoardOnlyTestMode,
  isRecord,
  mountBoardOnlyStage,
} from './boardTestHook';

describe('attachBoardTestHook', () => {
  it('renders valid canonical, aliased, and null-target payloads', () => {
    const target = new EventTarget();
    const received: BoardRenderState[] = [];
    const detach = attachBoardTestHook(target, {
      render: (state) => {
        received.push(state);
      },
    });

    const validState: BoardRenderState = {
      activeWalls: [{ row: 6, col: -1, side: WallSide.TOP }],
      steps: [{ cell: { row: -1, col: 6 }, number: 2 }],
      target: { cell: { row: 1, col: 4 }, type: TargetType.ADD_WALL },
    };
    const emptyState: BoardRenderState = {
      activeWalls: [],
      steps: [],
      target: null,
    };
    const overlayState: BoardRenderState = {
      activeWalls: [{ row: 2, col: 1, side: WallSide.RIGHT }],
      steps: [{ cell: { row: 1, col: 5 }, number: 2 }],
      target: null,
      overlays: [
        { kind: BoardOverlayKind.CELL_FOCUS, cell: { row: 1, col: 0 } },
        {
          kind: BoardOverlayKind.PATH_ARROW,
          from: { row: 1, col: 5 },
          direction: Direction.RIGHT,
        },
        {
          kind: BoardOverlayKind.WALL_SPOTLIGHT,
          wall: { row: 2, col: 1, side: WallSide.RIGHT },
        },
      ],
    };

    target.dispatchEvent(
      new CustomEvent(BOARD_RENDER_EVENT, { detail: validState }),
    );
    target.dispatchEvent(
      new CustomEvent(BOARD_RENDER_EVENT, { detail: emptyState }),
    );
    target.dispatchEvent(
      new CustomEvent(BOARD_RENDER_EVENT, { detail: overlayState }),
    );
    detach();

    expect(received).toEqual([validState, emptyState, overlayState]);
  });

  it('ignores non-CustomEvents and malformed payloads', () => {
    const target = new EventTarget();
    const received: BoardRenderState[] = [];
    const detach = attachBoardTestHook(target, {
      render: (state) => {
        received.push(state);
      },
    });

    const malformedPayloads: readonly unknown[] = [
      null,
      [],
      {
        activeWalls: [],
        steps: [],
        target: { cell: { row: 1, col: 4 }, type: 'Unknown' },
      },
      { activeWalls: [], steps: [], target: {} },
      { activeWalls: [null], steps: [], target: null },
      {
        activeWalls: [{ row: 0, col: 0, side: 'left' }],
        steps: [],
        target: null,
      },
      {
        activeWalls: [],
        steps: [{ cell: { row: 1.5, col: 2 }, number: 1 }],
        target: null,
      },
      {
        activeWalls: [],
        steps: [{ cell: { row: 1, col: 2 }, number: Number.NaN }],
        target: null,
      },
      {
        activeWalls: [],
        steps: [{ cell: { row: 1, col: 2 }, number: -1 }],
        target: null,
      },
      {
        activeWalls: [],
        steps: [{ cell: { row: 1, col: 2 }, number: 2.5 }],
        target: null,
      },
      {
        activeWalls: [],
        steps: [],
        target: null,
        overlays: null,
      },
      {
        activeWalls: [],
        steps: [],
        target: null,
        overlays: [null],
      },
      {
        activeWalls: [],
        steps: [],
        target: null,
        overlays: [{ kind: 'unknown', cell: { row: 0, col: 0 } }],
      },
      {
        activeWalls: [],
        steps: [],
        target: null,
        overlays: [
          {
            kind: BoardOverlayKind.WALL_SPOTLIGHT,
            wall: { row: 0, col: 0, side: 'left' },
          },
        ],
      },
      {
        activeWalls: [],
        steps: [],
        target: null,
        overlays: [
          {
            kind: BoardOverlayKind.PATH_ARROW,
            from: { row: 1, col: 5 },
            direction: 'diagonal',
          },
        ],
      },
      {
        activeWalls: [],
        steps: [],
        target: null,
        overlays: [
          {
            kind: BoardOverlayKind.CELL_FOCUS,
            cell: { row: 1.5, col: 0 },
          },
        ],
      },
      {
        activeWalls: [],
        steps: [],
        target: null,
        overlays: {},
      },
      {
        activeWalls: [],
        steps: [],
        target: null,
        overlays: new Array<unknown>(1),
      },
      {
        activeWalls: new Array<unknown>(1),
        steps: [],
        target: null,
      },
      {
        activeWalls: [],
        steps: new Array<unknown>(1),
        target: null,
      },
    ];

    target.dispatchEvent(new Event(BOARD_RENDER_EVENT));
    for (const detail of malformedPayloads) {
      target.dispatchEvent(new CustomEvent(BOARD_RENDER_EVENT, { detail }));
    }
    detach();

    expect(received).toEqual([]);
  });

  it('stops receiving events after the returned cleanup callback runs', () => {
    const target = new EventTarget();
    const received: BoardRenderState[] = [];
    const detach = attachBoardTestHook(target, {
      render: (state) => {
        received.push(state);
      },
    });

    const state: BoardRenderState = {
      activeWalls: [],
      steps: [],
      target: null,
    };
    detach();
    target.dispatchEvent(
      new CustomEvent(BOARD_RENDER_EVENT, { detail: state }),
    );

    expect(received).toEqual([]);
  });
});

describe('isBoardOnlyTestMode', () => {
  it('detects the exact e2e=board query parameter without substring false positives', () => {
    expect(isBoardOnlyTestMode(`?${BOARD_ONLY_QUERY_PARAM}`)).toBe(true);
    expect(isBoardOnlyTestMode(`?foo=1&${BOARD_ONLY_QUERY_PARAM}`)).toBe(true);
    expect(isBoardOnlyTestMode('')).toBe(false);
    expect(isBoardOnlyTestMode('?other=1')).toBe(false);
    expect(isBoardOnlyTestMode('?e2e=board2')).toBe(false);
    expect(isBoardOnlyTestMode('?note2e=board')).toBe(false);
    expect(isBoardOnlyTestMode('?next=e2e=board')).toBe(false);
  });
});

describe('isRecord', () => {
  it('identifies non-null, non-array plain object records', () => {
    expect(isRecord({ a: 1 })).toBe(true);
    expect(isRecord(null)).toBe(false);
    expect(isRecord([1, 2])).toBe(false);
    expect(isRecord('text')).toBe(false);
  });
});

describe('mountBoardOnlyStage', () => {
  it('marks the bare board root with BOARD_ONLY_STAGE_MARKER and exposes canvas role="img"', () => {
    const appRoot = document.createElement('div');
    const { stage, canvas } = mountBoardOnlyStage(appRoot);

    expect(appRoot.firstElementChild?.getAttribute('data-e2e')).toBe(
      BOARD_ONLY_STAGE_MARKER,
    );
    expect(stage.contains(canvas)).toBe(true);
    expect(canvas.getAttribute('role')).toBe('img');
    expect(canvas.getAttribute('aria-label')).toBe(
      'Walls and Tails game field',
    );
  });
});
