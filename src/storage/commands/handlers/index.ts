/**
 * Narrow barrel exporting all CQRS command handlers
 * (`src/storage/commands/handlers/`).
 */
export { AbandonSavedGameHandler } from './abandonSavedGameHandler';
export { ClearSavedGameHandler } from './clearSavedGameHandler';
export { DismissTutorialHandler } from './dismissTutorialHandler';
export { RecordGameOverHandler } from './recordGameOverHandler';
export { RecordScoreHandler } from './recordScoreHandler';
export { SaveGameStateHandler } from './saveGameStateHandler';
export { SetAnalyticsConsentHandler } from './setAnalyticsConsentHandler';
export { SetLocaleHandler } from './setLocaleHandler';
export { SetSoundEnabledHandler } from './setSoundEnabledHandler';
export { StartNewRunHandler } from './startNewRunHandler';
export type { CommandHandlersDeps } from './types';
