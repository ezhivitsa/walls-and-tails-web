/**
 * Narrow barrel for active game state DAOs and record validation
 * (`src/storage/gameState/`).
 */
export {
  type GameStateDao,
  IndexedDbGameStateDao,
  MemoryGameStateDao,
} from './gameStateDao';
export {
  type GameStateRecord,
  toGameStateRecord,
  validateGameStateRecord,
} from './gameStateValidator';
