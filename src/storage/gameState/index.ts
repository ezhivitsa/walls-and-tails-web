/**
 * Narrow barrel for the active game state repository and record validator
 * (`src/storage/gameState/`).
 */
export {
  createGameStateRepository,
  DatabaseGameStateRepository,
  type GameStateRepository,
} from './gameStateRepository';
export {
  type GameStateRecord,
  toGameStateRecord,
  validateGameStateRecord,
} from './gameStateValidator';
