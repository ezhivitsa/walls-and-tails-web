/**
 * Narrow barrel for the active game state DAO and record validator
 * (`src/storage/gameState/`).
 */
export { GameStateDao } from './gameStateDao';
export {
  type GameStateRecord,
  toGameStateRecord,
  validateGameStateRecord,
} from './gameStateValidator';
