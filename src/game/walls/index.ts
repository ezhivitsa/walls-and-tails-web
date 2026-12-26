/**
 * Narrow barrel for 72-edge torus wall graph and mutation helpers
 * (`src/game/walls/`).
 */
export {
  addRandomWall,
  addRandomWallWithDelta,
  ALL_WALLS,
  canPlaceWall,
  countUniqueWalls,
  getIncidentWalls,
  getWallSpawnSummary,
  isBoardBiconnected,
  isMoveBlockedByWall,
  isValidWallGraph,
  isWrapWall,
  MAX_ACTIVE_WALLS,
  removeRandomWalls,
  removeRandomWallsWithDelta,
  wallForStep,
  wallKey,
  type WallMutationResult,
} from './walls';
