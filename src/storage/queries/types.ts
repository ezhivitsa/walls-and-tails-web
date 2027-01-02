/**
 * CQRS query types, discriminated union, typed result mapping, and
 * `QueryBus` / `QueryHandler` contracts (`src/storage/queries/`).
 *
 * Queries are strictly read-only and never mutate persistence state.
 */
import type { GameState } from 'src/game';
import type { Locale } from 'src/i18n';

import type { SavedGameRun } from '../gameState';
import type { LeaderboardEntry } from '../types';

/** Exhaustive discriminator enum for all persistence read queries. */
export enum QueryType {
  GET_SAVED_GAME = 'storage:get_saved_game',
  GET_SAVED_RUN = 'storage:get_saved_run',
  HAS_SAVED_GAME = 'storage:has_saved_game',
  GET_LEADERBOARD = 'storage:get_leaderboard',
  GET_TUTORIAL_DISMISSED = 'storage:get_tutorial_dismissed',
  SHOULD_SHOW_TUTORIAL = 'storage:should_show_tutorial',
  GET_LOCALE = 'storage:get_locale',
  GET_SOUND_ENABLED = 'storage:get_sound_enabled',
  GET_STARTUP_STATE = 'storage:get_startup_state',
}

/** Loads and validates the active resumable saved run, or `null`. */
export interface GetSavedGameQuery {
  readonly type: QueryType.GET_SAVED_GAME;
}

/** Loads the active resumable saved run paired with its `runId`, or `null`. */
export interface GetSavedRunQuery {
  readonly type: QueryType.GET_SAVED_RUN;
}

/** Checks whether a valid resumable saved run exists (even at score 0). */
export interface HasSavedGameQuery {
  readonly type: QueryType.HAS_SAVED_GAME;
}

/** Loads up to 10 validated leaderboard entries sorted descending. */
export interface GetLeaderboardQuery {
  readonly type: QueryType.GET_LEADERBOARD;
}

/** Reads the dismissal flag set by tutorial dismissal or gameplay. */
export interface GetTutorialDismissedQuery {
  readonly type: QueryType.GET_TUTORIAL_DISMISSED;
}

/**
 * Checks whether the player qualifies for automatic first-run tutorial launch
 * (not dismissed, no valid active saved run, and zero leaderboard entries).
 */
export interface ShouldShowTutorialQuery {
  readonly type: QueryType.SHOULD_SHOW_TUTORIAL;
}

/** Reads the persisted canonical `Locale` preference, or `null`. */
export interface GetLocaleQuery {
  readonly type: QueryType.GET_LOCALE;
}

/** Reads the persisted sound-effects preference (defaults to `true`). */
export interface GetSoundEnabledQuery {
  readonly type: QueryType.GET_SOUND_ENABLED;
}

/** Combined startup snapshot loaded in one read-only `GAME_STATE` transaction. */
export interface StartupState {
  readonly locale: Locale | null;
  readonly soundEnabled: boolean;
  /** Explicit opt-in (`true`) or denial (`false`), or `null` when undecided/invalid. */
  readonly analyticsConsent: boolean | null;
  readonly savedGame: GameState | null;
}

/**
 * Reads locale, sound preference, analytics consent, and active run in one
 * startup transaction.
 */
export interface GetStartupStateQuery {
  readonly type: QueryType.GET_STARTUP_STATE;
}

/** Discriminated union of all read queries handled by `QueryBus`. */
export type StorageQuery =
  | GetSavedGameQuery
  | GetSavedRunQuery
  | HasSavedGameQuery
  | GetLeaderboardQuery
  | GetTutorialDismissedQuery
  | ShouldShowTutorialQuery
  | GetLocaleQuery
  | GetSoundEnabledQuery
  | GetStartupStateQuery;

/** Compile-time map from each `QueryType` to its exact read result type. */
export interface QueryResultMap {
  readonly [QueryType.GET_SAVED_GAME]: GameState | null;
  readonly [QueryType.GET_SAVED_RUN]: SavedGameRun | null;
  readonly [QueryType.HAS_SAVED_GAME]: boolean;
  readonly [QueryType.GET_LEADERBOARD]: readonly LeaderboardEntry[];
  readonly [QueryType.GET_TUTORIAL_DISMISSED]: boolean;
  readonly [QueryType.SHOULD_SHOW_TUTORIAL]: boolean;
  readonly [QueryType.GET_LOCALE]: Locale | null;
  readonly [QueryType.GET_SOUND_ENABLED]: boolean;
  readonly [QueryType.GET_STARTUP_STATE]: StartupState;
}

/** Resolves the typed return value for a concrete `StorageQuery`. */
export type QueryResult<Q extends StorageQuery> = QueryResultMap[Q['type']];

/** Single-responsibility read-only handler executing one query type. */
export interface QueryHandler<Q extends StorageQuery> {
  /** Reads and returns the requested view without mutating state. */
  handle(query: Q): Promise<QueryResult<Q>>;
}

/** Read-side CQRS bus routing queries to their registered handlers. */
export interface QueryBus {
  /** Executes a read query and resolves its strongly typed result. */
  execute<Q extends StorageQuery>(query: Q): Promise<QueryResult<Q>>;
}
