/**
 * Narrow barrel for active game state DAOs and record validation
 * (`src/storage/gameState/`).
 */
export {
  type GameStateDao,
  IndexedDbGameStateDao,
  LocalStorageGameStateDao,
  MemoryGameStateDao,
  type SyncGameStateDao,
} from './gameStateDao';
export {
  type GameStateRecord,
  toGameStateRecord,
  validateGameStateRecord,
} from './gameStateValidator';
