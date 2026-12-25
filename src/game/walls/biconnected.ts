/**
 * Biconnectivity (2-vertex-connectivity) verification over the 36-cell 6x6
 * torus open-passage graph using Tarjan's articulation-point DFS.
 *
 * A board is biconnected when all 36 cells stay connected after removing any
 * single cell. Because an unseizable target (`head.number >= 3`) acts as a
 * solid obstacle, biconnectivity ensures no single target cell can split the
 * remaining open passages into disconnected islands.
 */
import { BOARD_CELL_COUNT } from '../grid';

/** Number of orthogonal neighbors per cell on the 6x6 torus. */
const NEIGHBORS_PER_CELL = 4;
/** Discovery timestamp sentinel marking an unvisited vertex. */
const UNVISITED = -1;

/** Precomputed 36x4 flat torus adjacency arrays indexed by `cell * 4 + d`. */
export interface TorusAdjacency {
  readonly neighborCells: Uint8Array;
  readonly neighborEdges: Uint8Array;
}

/** Mutable state threaded through Tarjan's articulation-point DFS. */
interface TarjanState {
  readonly adjacency: TorusAdjacency;
  readonly blocked: Uint8Array;
  readonly extraBlockedIdx: number;
  readonly disc: Int8Array;
  readonly low: Int8Array;
  timer: number;
  hasCutVertex: boolean;
}

/** Active recursion frame carrying the current vertex and DFS tree parent. */
interface VisitFrame {
  readonly node: number;
  readonly parent: number;
}

/** Reads a typed-array entry safely under `noUncheckedIndexedAccess`. */
function readSlot(values: Int8Array | Uint8Array, index: number): number {
  return values[index] ?? UNVISITED;
}

/** Reports whether `edgeIdx` is open in `state`. */
function isEdgeOpen(state: TarjanState, edgeIdx: number): boolean {
  return (
    edgeIdx !== state.extraBlockedIdx && readSlot(state.blocked, edgeIdx) === 0
  );
}

/** Inspects one open neighbor during Tarjan DFS, returning tree-child delta. */
function visitNeighbor(
  state: TarjanState,
  frame: VisitFrame,
  neighbor: number,
): number {
  const neighborDisc = readSlot(state.disc, neighbor);
  if (neighborDisc !== UNVISITED) {
    if (neighbor !== frame.parent) {
      const currentLow = readSlot(state.low, frame.node);
      state.low[frame.node] = Math.min(currentLow, neighborDisc);
    }
    return 0;
  }

  dfsArticulation(state, { node: neighbor, parent: frame.node });
  if (state.hasCutVertex) {
    return 1;
  }

  const childLow = readSlot(state.low, neighbor);
  const nodeDisc = readSlot(state.disc, frame.node);
  state.low[frame.node] = Math.min(readSlot(state.low, frame.node), childLow);
  // Non-root `u` is a cut vertex iff a tree child cannot reach above `u`.
  if (frame.parent !== UNVISITED && childLow >= nodeDisc) {
    state.hasCutVertex = true;
  }
  return 1;
}

/** Runs Tarjan's articulation-point DFS from `frame.node` (depth <= 36). */
function dfsArticulation(state: TarjanState, frame: VisitFrame): void {
  const stamp = state.timer;
  state.timer = stamp + 1;
  state.disc[frame.node] = stamp;
  state.low[frame.node] = stamp;

  let treeChildren = 0;
  const base = frame.node * NEIGHBORS_PER_CELL;
  for (let offset = 0; offset < NEIGHBORS_PER_CELL; offset += 1) {
    const edgeIdx = readSlot(state.adjacency.neighborEdges, base + offset);
    if (!isEdgeOpen(state, edgeIdx)) {
      continue;
    }

    const neighbor = readSlot(state.adjacency.neighborCells, base + offset);
    treeChildren += visitNeighbor(state, frame, neighbor);
    if (state.hasCutVertex) {
      return;
    }
    // The DFS root is an articulation point iff it spawns >= 2 tree children.
    if (frame.parent === UNVISITED && treeChildren > 1) {
      state.hasCutVertex = true;
      return;
    }
  }
}

/**
 * Reports whether all 36 torus cells form one biconnected (2-vertex-connected)
 * open-passage component when `blocked` (plus optional `extraBlockedIdx`) edges
 * are closed.
 */
export function isBiconnectedInMask(
  adjacency: TorusAdjacency,
  blocked: Uint8Array,
  extraBlockedIdx = -1,
): boolean {
  const disc = new Int8Array(BOARD_CELL_COUNT).fill(UNVISITED);
  const low = new Int8Array(BOARD_CELL_COUNT);
  const state: TarjanState = {
    adjacency,
    blocked,
    extraBlockedIdx,
    disc,
    low,
    timer: 0,
    hasCutVertex: false,
  };

  dfsArticulation(state, { node: 0, parent: UNVISITED });
  return !state.hasCutVertex && state.timer === BOARD_CELL_COUNT;
}
