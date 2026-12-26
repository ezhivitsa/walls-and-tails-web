import { describe, expect, it } from 'bun:test';

import { TargetType, WallSide } from '../game';
import type { BoardRenderState } from '../renderer';
import {
  attachBoardTestHook,
  BOARD_ONLY_QUERY_PARAM,
  BOARD_ONLY_STAGE_MARKER,
  BOARD_RENDER_EVENT,
  isBoardOnlyTestMode,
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

    target.dispatchEvent(
      new CustomEvent(BOARD_RENDER_EVENT, { detail: validState }),
    );
    target.dispatchEvent(
      new CustomEvent(BOARD_RENDER_EVENT, { detail: emptyState }),
    );
    detach();

    expect(received).toEqual([validState, emptyState]);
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

describe('mountBoardOnlyStage', () => {
  it('marks the bare board root with BOARD_ONLY_STAGE_MARKER', () => {
    const appRoot = document.createElement('div');
    const { stage, canvas } = mountBoardOnlyStage(appRoot);

    expect(appRoot.firstElementChild?.getAttribute('data-e2e')).toBe(
      BOARD_ONLY_STAGE_MARKER,
    );
    expect(stage.contains(canvas)).toBe(true);
  });
});
