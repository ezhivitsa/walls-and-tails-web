/**
 * Domain Repository for persisted user preferences (`locale`, `sound`, and
 * `analytics_consent`) (`src/storage/preferences/`).
 *
 * Encapsulates schema validation and record mapping behind the
 * `PreferencesRepository` contract over the unified `Database`
 * (`IndexedDB -> localStorage -> Memory`) so callers never see raw record
 * envelopes or concrete storage engines.
 */
import type { Locale } from 'src/i18n';

import {
  type Database,
  DbTransactionMode,
  ObjectStoreName,
  type ReadOnlyDatabaseTransaction,
} from '../db';
import { GameStateRecordKey } from '../types';
import {
  createAnalyticsConsentRecord,
  createLocalePreferenceRecord,
  createSoundPreferenceRecord,
  readExactAnalyticsConsent,
  readExactSoundPreference,
  validateSavedLocale,
  validateSoundEnabled,
} from './preferencesValidator';

/** Repository contract for managing persisted user preferences. */
export interface PreferencesRepository {
  /** Returns the validated saved canonical `Locale`, or `null` when absent/corrupt. */
  getLocale(): Promise<Locale | null>;
  /**
   * Validates and persists the selected canonical `Locale` (throws
   * `RangeError`). Equal v1 values skip `store.put` without triggering replica
   * repair (matching `dismissTutorialInTransaction`).
   */
  setLocale(locale: Locale): Promise<void>;
  /** Returns the persisted sound-effects flag, defaulting to `true`. */
  getSoundEnabled(): Promise<boolean>;
  /**
   * Validates and persists the sound-effects flag (throws `RangeError`). Equal
   * v1 values skip `store.put` without triggering replica repair (matching
   * `dismissTutorialInTransaction`).
   */
  setSoundEnabled(enabled: boolean): Promise<void>;
  /** Returns persisted analytics consent, or `null` when absent/corrupt. */
  getAnalyticsConsent(): Promise<boolean | null>;
  /**
   * Validates and persists the analytics consent flag (throws `RangeError`).
   * Equal v1 values skip `store.put` without triggering replica repair.
   */
  setAnalyticsConsent(granted: boolean): Promise<void>;
  /** Reads and validates the saved canonical `Locale` inside an existing tx. */
  getLocaleInTransaction(
    tx: ReadOnlyDatabaseTransaction,
  ): Promise<Locale | null>;
  /** Reads and validates the sound-effects flag inside an existing transaction. */
  getSoundEnabledInTransaction(
    tx: ReadOnlyDatabaseTransaction,
  ): Promise<boolean>;
  /** Reads and validates analytics consent inside an existing transaction. */
  getAnalyticsConsentInTransaction(
    tx: ReadOnlyDatabaseTransaction,
  ): Promise<boolean | null>;
}

/** `Database`-backed implementation of `PreferencesRepository`. */
export class DatabasePreferencesRepository implements PreferencesRepository {
  private readonly db: Database;

  /** Creates a PreferencesRepository backed by any `Database` implementation. */
  constructor(db: Database) {
    this.db = db;
  }

  /** Reads and validates the sound-effects flag inside an existing transaction. */
  async getSoundEnabledInTransaction(
    tx: ReadOnlyDatabaseTransaction,
  ): Promise<boolean> {
    const raw: unknown = await tx
      .store(ObjectStoreName.GAME_STATE)
      .get(GameStateRecordKey.SOUND);
    return validateSoundEnabled(raw);
  }

  /** Loads and validates the saved canonical `Locale` in a read-only tx. */
  getLocale(): Promise<Locale | null> {
    return this.db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_ONLY,
      },
      (tx) => this.getLocaleInTransaction(tx),
    );
  }

  /**
   * Validates and persists the selected canonical `Locale` when absent,
   * changed, or corrupt; equal v1 values skip `store.put` without triggering
   * replica repair.
   */
  async setLocale(locale: Locale): Promise<void> {
    const record = createLocalePreferenceRecord(locale);
    await this.db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        const store = tx.store(ObjectStoreName.GAME_STATE);
        const existing: unknown = await store.get(GameStateRecordKey.LOCALE);
        if (validateSavedLocale(existing) === record.locale) {
          return;
        }
        await store.put(record, GameStateRecordKey.LOCALE);
      },
    );
  }

  /** Loads and validates the persisted sound-effects flag in a read-only tx. */
  getSoundEnabled(): Promise<boolean> {
    return this.db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_ONLY,
      },
      (tx) => this.getSoundEnabledInTransaction(tx),
    );
  }

  /**
   * Validates and persists the sound-effects flag when absent, changed, or
   * corrupt; equal v1 values skip `store.put` without triggering replica
   * repair.
   */
  async setSoundEnabled(enabled: boolean): Promise<void> {
    const record = createSoundPreferenceRecord(enabled);
    await this.db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        const store = tx.store(ObjectStoreName.GAME_STATE);
        const existing: unknown = await store.get(GameStateRecordKey.SOUND);
        if (readExactSoundPreference(existing) === record.enabled) {
          return;
        }
        await store.put(record, GameStateRecordKey.SOUND);
      },
    );
  }

  /** Reads and validates the saved canonical `Locale` inside an existing tx. */
  async getLocaleInTransaction(
    tx: ReadOnlyDatabaseTransaction,
  ): Promise<Locale | null> {
    const raw: unknown = await tx
      .store(ObjectStoreName.GAME_STATE)
      .get(GameStateRecordKey.LOCALE);
    return validateSavedLocale(raw);
  }

  /** Loads and validates persisted analytics consent in a read-only tx. */
  getAnalyticsConsent(): Promise<boolean | null> {
    return this.db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_ONLY,
      },
      (tx) => this.getAnalyticsConsentInTransaction(tx),
    );
  }

  /**
   * Validates and persists analytics consent when absent, changed, or corrupt;
   * equal v1 values skip `store.put` without triggering replica repair.
   */
  async setAnalyticsConsent(granted: boolean): Promise<void> {
    const record = createAnalyticsConsentRecord(granted);
    await this.db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        const store = tx.store(ObjectStoreName.GAME_STATE);
        const existing: unknown = await store.get(
          GameStateRecordKey.ANALYTICS_CONSENT,
        );
        if (readExactAnalyticsConsent(existing) === record.granted) {
          return;
        }
        await store.put(record, GameStateRecordKey.ANALYTICS_CONSENT);
      },
    );
  }

  /** Reads and validates analytics consent inside an existing transaction. */
  async getAnalyticsConsentInTransaction(
    tx: ReadOnlyDatabaseTransaction,
  ): Promise<boolean | null> {
    const raw: unknown = await tx
      .store(ObjectStoreName.GAME_STATE)
      .get(GameStateRecordKey.ANALYTICS_CONSENT);
    return readExactAnalyticsConsent(raw);
  }
}

/** Creates a `PreferencesRepository` over any `Database` implementation. */
export function createPreferencesRepository(
  db: Database,
): PreferencesRepository {
  return new DatabasePreferencesRepository(db);
}
