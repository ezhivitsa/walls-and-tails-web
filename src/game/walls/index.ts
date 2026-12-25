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
  MAX_WALLS_PER_CELL,
  removeRandomWalls,
  wallForStep,
  wallKey,
} from './walls';
