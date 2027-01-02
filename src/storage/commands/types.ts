/**
 * CQRS command types, discriminated union, and `CommandBus` / `CommandHandler`
 * contracts (`src/storage/commands/`).
 *
 * Commands express write intent and return `Promise<void>` strictly; callers
 * read updated state through the `QueryBus`.
 */
import type { GameState } from 'src/game';
import type { Locale } from 'src/i18n';

/** Exhaustive discriminator enum for all persistence write commands. */
export enum CommandType {
  SAVE_GAME_STATE = 'storage:save_game_state',
  CLEAR_SAVED_GAME = 'storage:clear_saved_game',
  RECORD_SCORE = 'storage:record_score',
  RECORD_GAME_OVER = 'storage:record_game_over',
  ABANDON_SAVED_GAME = 'storage:abandon_saved_game',
  START_NEW_RUN = 'storage:start_new_run',
  DISMISS_TUTORIAL = 'storage:dismiss_tutorial',
  SET_LOCALE = 'storage:set_locale',
  SET_SOUND_ENABLED = 'storage:set_sound_enabled',
  SET_ANALYTICS_CONSENT = 'storage:set_analytics_consent',
}

/**
 * Auto-saves a PLAYING state (or clears on GAME_OVER) and stamps tutorial
 * dismissed atomically.
 */
export interface SaveGameStateCommand {
  readonly type: CommandType.SAVE_GAME_STATE;
  readonly state: GameState;
  /** Optional run identity written alongside `state`. */
  readonly runId?: string;
  /** When set, rejects with `RunConflictError` if active runId differs. */
  readonly expectedRunId?: string | null;
}

/** Deletes any persisted active game run without modifying leaderboard. */
export interface ClearSavedGameCommand {
  readonly type: CommandType.CLEAR_SAVED_GAME;
}

/** Records a final score into the Top-10 leaderboard (skips score 0). */
export interface RecordScoreCommand {
  readonly type: CommandType.RECORD_SCORE;
  readonly score: number;
}

/**
 * Atomically clears saved run, stamps tutorial dismissed, and logs final score
 * on GAME_OVER transition.
 */
export interface RecordGameOverCommand {
  readonly type: CommandType.RECORD_GAME_OVER;
  readonly state: GameState;
  /** When set, rejects with `RunConflictError` if active runId differs. */
  readonly expectedRunId?: string | null;
}

/**
 * Atomically clears any unfinished saved run, stamps tutorial dismissed if a
 * valid run existed, and archives its score (> 0).
 */
export interface AbandonSavedGameCommand {
  readonly type: CommandType.ABANDON_SAVED_GAME;
}

/**
 * Validates nextState up front, then atomically archives old run, saves the
 * new run, and stamps tutorial dismissed.
 */
export interface StartNewRunCommand {
  readonly type: CommandType.START_NEW_RUN;
  readonly nextState: GameState;
  /** Optional unique identity stored on the new active run. */
  readonly runId?: string;
  /**
   * When true, rejects with `RunConflictError` if a valid active run already
   * exists instead of overwriting and archiving it.
   */
  readonly requireEmptyActiveSlot?: boolean;
  /**
   * When defined (including `null` for legacy untagged saves), rejects with
   * `RunConflictError` if the persisted active run identity differs.
   */
  readonly expectedRunId?: string | null;
  /**
   * When true alongside `expectedRunId`, permits an already-empty active slot
   * while still rejecting any occupied slot with a different `runId`.
   */
  readonly allowEmptyActiveSlot?: boolean;
  /**
   * Optional live score floor; archives `Math.max(storedScore, override)` when
   * strict `expectedRunId` matches an active run (covers failed move writes).
   */
  readonly archiveScoreOverride?: number;
}

/** Marks the interactive tutorial as permanently dismissed (idempotent). */
export interface DismissTutorialCommand {
  readonly type: CommandType.DISMISS_TUTORIAL;
}

/** Validates and persists the user's selected canonical `Locale`. */
export interface SetLocaleCommand {
  readonly type: CommandType.SET_LOCALE;
  readonly locale: Locale;
}

/** Validates and persists the user's sound-effects enablement preference. */
export interface SetSoundEnabledCommand {
  readonly type: CommandType.SET_SOUND_ENABLED;
  readonly enabled: boolean;
}

/** Validates and persists the user's analytics opt-in consent preference. */
export interface SetAnalyticsConsentCommand {
  readonly type: CommandType.SET_ANALYTICS_CONSENT;
  readonly granted: boolean;
}

/** Discriminated union of all write commands handled by `CommandBus`. */
export type StorageCommand =
  | SaveGameStateCommand
  | ClearSavedGameCommand
  | RecordScoreCommand
  | RecordGameOverCommand
  | AbandonSavedGameCommand
  | StartNewRunCommand
  | DismissTutorialCommand
  | SetLocaleCommand
  | SetSoundEnabledCommand
  | SetAnalyticsConsentCommand;

/** Single-responsibility handler executing one concrete write command type. */
export interface CommandHandler<C extends StorageCommand> {
  /** Applies the command's state mutations against persistence. */
  handle(command: C): Promise<void>;
}

/** Write-side CQRS bus routing commands to their registered handlers. */
export interface CommandBus {
  /** Dispatches a write command to its registered handler. */
  dispatch(command: StorageCommand): Promise<void>;
}
