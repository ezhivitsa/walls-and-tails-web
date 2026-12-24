/**
 * Narrow barrel exporting all read-only CQRS query handlers
 * (`src/storage/queries/handlers/`).
 */
export { GetLeaderboardHandler } from './getLeaderboardHandler';
export { GetSavedGameHandler } from './getSavedGameHandler';
export { GetSavedRunHandler } from './getSavedRunHandler';
export { HasSavedGameHandler } from './hasSavedGameHandler';
export type { QueryHandlersDeps } from './types';
