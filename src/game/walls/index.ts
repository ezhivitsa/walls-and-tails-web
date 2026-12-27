/**
 * Narrow barrel for 72-edge torus wall graph and mutation helpers
 * (`src/game/walls/`).
 */
export {
  addRandomWall,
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
  wallForStep,
  wallKey,
  type WallMutationResult,
} from './walls';
