/**
 * Narrow barrel for 72-edge torus wall graph and mutation helpers
 * (`src/game/walls/`).
 */
export {
  addRandomWall,
  ALL_WALLS,
  countUniqueWalls,
  getIncidentWalls,
  hasCandidateWall,
  isBoardBiconnected,
  isBoardConnected,
  isMoveBlockedByWall,
  isValidWallGraph,
  isWrapWall,
  MAX_ACTIVE_WALLS,
  removeRandomWalls,
  wallForStep,
  wallKey,
} from './walls';
