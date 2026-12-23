/**
 * Narrow barrel exporting all CQRS command handlers
 * (`src/storage/commands/handlers/`).
 */
export { AbandonSavedGameHandler } from './abandonSavedGameHandler';
export { ClearSavedGameHandler } from './clearSavedGameHandler';
export { RecordGameOverHandler } from './recordGameOverHandler';
export { RecordScoreHandler } from './recordScoreHandler';
export { SaveGameStateHandler } from './saveGameStateHandler';
export { StartNewRunHandler } from './startNewRunHandler';
export type { CommandHandlersDeps } from './types';
