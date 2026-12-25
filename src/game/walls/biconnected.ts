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
/** Discovery timestamp / parent sentinel marking an unvisited or root node. */
const UNVISITED = -1;
/** Placeholder mask assigned before the first `isBiconnectedInMask` call. */
const EMPTY_MASK = new Uint8Array(0);

/** Precomputed 36x4 flat torus adjacency arrays indexed by `cell * 4 + d`. */
export interface TorusAdjacency {
  readonly neighborCells: Uint8Array;
  readonly neighborEdges: Uint8Array;
}

/**
 * Reusable per-scan Tarjan DFS scratch state (allocated per public wall query
 * so candidate loops avoid per-DFS heap churn without shared module state).
 */
export interface TarjanScratch {
  readonly adjacency: TorusAdjacency;
  readonly disc: Int8Array;
  readonly low: Int8Array;
  readonly parent: Int8Array;
  blocked: Uint8Array;
  extraBlockedIdx: number;
  timer: number;
  hasCutVertex: boolean;
}

/** Allocates reusable Tarjan DFS scratch buffers for one scan over a board. */
export function createTarjanScratch(adjacency: TorusAdjacency): TarjanScratch {
  return {
    adjacency,
    disc: new Int8Array(BOARD_CELL_COUNT),
    low: new Int8Array(BOARD_CELL_COUNT),
    parent: new Int8Array(BOARD_CELL_COUNT),
    blocked: EMPTY_MASK,
    extraBlockedIdx: UNVISITED,
    timer: 0,
    hasCutVertex: false,
  };
}

/** Reads an in-bounds typed-array entry, throwing RangeError otherwise. */
function readSlot(values: Int8Array | Uint8Array, index: number): number {
  const value = values[index];
  if (value === undefined) {
    throw new RangeError(`Typed-array index out of bounds: ${index}`);
  }
  return value;
}

/** Reports whether `edgeIdx` is open in `scratch`. */
function isEdgeOpen(scratch: TarjanScratch, edgeIdx: number): boolean {
  return (
    edgeIdx !== scratch.extraBlockedIdx &&
    readSlot(scratch.blocked, edgeIdx) === 0
  );
}

/** Inspects one open neighbor during Tarjan DFS, returning tree-child delta. */
function visitNeighbor(
  scratch: TarjanScratch,
  node: number,
  neighbor: number,
): number {
  const neighborDisc = readSlot(scratch.disc, neighbor);
  const nodeParent = readSlot(scratch.parent, node);
  if (neighborDisc !== UNVISITED) {
    if (neighbor !== nodeParent) {
      const currentLow = readSlot(scratch.low, node);
      scratch.low[node] = Math.min(currentLow, neighborDisc);
    }
    return 0;
  }

  scratch.parent[neighbor] = node;
  dfsArticulation(scratch, neighbor);
  if (scratch.hasCutVertex) {
    return 1;
  }

  const childLow = readSlot(scratch.low, neighbor);
  const nodeDisc = readSlot(scratch.disc, node);
  scratch.low[node] = Math.min(readSlot(scratch.low, node), childLow);
  // Non-root `u` is a cut vertex iff a tree child cannot reach above `u`.
  if (nodeParent !== UNVISITED && childLow >= nodeDisc) {
    scratch.hasCutVertex = true;
  }
  return 1;
}

/** Runs Tarjan's articulation-point DFS from `node` (depth <= 36). */
function dfsArticulation(scratch: TarjanScratch, node: number): void {
  const stamp = scratch.timer;
  scratch.timer = stamp + 1;
  scratch.disc[node] = stamp;
  scratch.low[node] = stamp;

  const isRoot = readSlot(scratch.parent, node) === UNVISITED;
  let treeChildren = 0;
  const base = node * NEIGHBORS_PER_CELL;
  for (let offset = 0; offset < NEIGHBORS_PER_CELL; offset += 1) {
    const edgeIdx = readSlot(scratch.adjacency.neighborEdges, base + offset);
    if (!isEdgeOpen(scratch, edgeIdx)) {
      continue;
    }

    const neighbor = readSlot(scratch.adjacency.neighborCells, base + offset);
    treeChildren += visitNeighbor(scratch, node, neighbor);
    if (scratch.hasCutVertex) {
      return;
    }
    // The DFS root is an articulation point iff it spawns >= 2 tree children.
    if (isRoot && treeChildren > 1) {
      scratch.hasCutVertex = true;
      return;
    }
  }
}

/**
 * Reports whether all 36 torus cells form one biconnected (2-vertex-connected)
 * open-passage component when `blocked` (plus optional `extraBlockedIdx`) edges
 * are closed, reusing `scratch` buffers across calls.
 */
export function isBiconnectedInMask(
  scratch: TarjanScratch,
  blocked: Uint8Array,
  extraBlockedIdx = UNVISITED,
): boolean {
  scratch.blocked = blocked;
  scratch.extraBlockedIdx = extraBlockedIdx;
  scratch.disc.fill(UNVISITED);
  scratch.parent[0] = UNVISITED;
  scratch.timer = 0;
  scratch.hasCutVertex = false;

  dfsArticulation(scratch, /* node= */ 0);
  return !scratch.hasCutVertex && scratch.timer === BOARD_CELL_COUNT;
}
