/**
 * Pure structured-record validator and mapper for the persisted tutorial
 * dismissal flag stored under `GameStateRecordKey.TUTORIAL`
 * (`src/storage/gameState/`).
 */
import { isRecord } from '../guards';
import { TUTORIAL_RECORD_VERSION } from '../types';

/** Structured record persisted at `game_state['tutorial']` under schema v1. */
export interface TutorialDismissalRecord {
  readonly version: typeof TUTORIAL_RECORD_VERSION;
  readonly dismissed: true;
}

/**
 * Validates an untrusted persisted tutorial record, returning `true` only for
 * `{ version: 1, dismissed: true }` and falling back cleanly to `false` on any
 * missing, corrupt, malformed, or unknown-version value.
 */
export function validateTutorialDismissed(raw: unknown): boolean {
  return (
    isRecord(raw) &&
    raw.version === TUTORIAL_RECORD_VERSION &&
    raw.dismissed === true
  );
}

/** Asserts `dismissed` is a strict boolean, throwing `RangeError` otherwise. */
export function assertTutorialDismissedFlag(dismissed: unknown): boolean {
  if (typeof dismissed !== 'boolean') {
    throw new RangeError('Expected a boolean dismissed flag');
  }
  return dismissed;
}

/** Builds a clean schema-v1 tutorial dismissal record ready for persistence. */
export function createTutorialDismissalRecord(): TutorialDismissalRecord {
  return {
    version: TUTORIAL_RECORD_VERSION,
    dismissed: true,
  };
}
