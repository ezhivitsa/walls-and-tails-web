/**
 * Reusable database test factories, fault injectors, clock pinners, and raw
 * record seeders for Walls and Tails persistence unit tests
 * (`src/storage/testing/testUtils.ts`).
 */
import { spyOn } from 'bun:test';
import { IDBFactory as FakeIDBFactory } from 'fake-indexeddb';

import type { GameState } from '@walls-and-tails/shared/game';

import {
  type Database,
  DomExceptionName,
  IndexedDbDatabase,
  LocalStorageDatabase,
  MemoryDatabase,
} from '../db';
import {
  DbTransactionMode,
  DEFAULT_STORAGE_DB_NAME,
  GameStateRecordKey,
  type KeyValueStorage,
  ObjectStoreName,
} from '../types';

const MS_PER_MINUTE = 60_000;

/** Parameterized database engine entry for cross-tier repository tests. */
export interface DatabaseCase {
  readonly label: string;
  readonly createDb: () => Database;
}

/** Controllable `Date.now()` spy handle for deterministic timestamp tests. */
export interface ClockPinner {
  /** Pins `Date.now()` to `isoTimestamp`, throwing RangeError if invalid. */
  pin(isoTimestamp: string): void;
  /** Counts all `Date.now()` calls since the first pin or last restore. */
  getCallCount(): number;
  /** Restores `Date.now()` and resets the accumulated call counter. */
  restore(): void;
}

/** Configurable `localStorage` fault-injection modes for Tier-2 tests. */
export enum LocalStorageFaultMode {
  NONE = 'none',
  THROW_ON_READ = 'throw_on_read',
  QUOTA_ON_WRITE = 'quota_on_write',
  QUOTA_AT_CAPACITY = 'quota_at_capacity',
}

/** Handle exposing an in-memory KeyValueStorage with dynamic fault toggles. */
export interface TestLocalStorageHandle {
  readonly storage: KeyValueStorage;
  /**
   * Switches fault mode. Enabling `QUOTA_AT_CAPACITY` snapshots the current
   * total key + value UTF-16 character length, so seed fixtures before calling.
   */
  setFaultMode(mode: LocalStorageFaultMode): void;
  getRaw(key: string): string | null;
  setRaw(key: string, value: string): void;
}

/** Configurable IndexedDB fault-injection modes for resilience testing. */
export enum StorageFaultMode {
  NONE = 'none',
  FAIL_OPEN_SYNC = 'fail_open_sync',
  FAIL_OPEN_ASYNC = 'fail_open_async',
  BLOCK_OPEN = 'block_open',
  QUOTA_ON_PUT_OR_ADD = 'quota_on_put_or_add',
}

/** Handle exposing an isolated IDBFactory and dynamic fault-injection toggle. */
export interface TestIndexedDbHandle {
  readonly indexedDb: IDBFactory;
  setFaultMode(mode: StorageFaultMode): void;
  getWriteTransactionCount(): number;
  getOpenCount(): number;
}

interface FaultState {
  mode: StorageFaultMode;
  writeTxCount: number;
  openCount: number;
}

/** Creates a fresh isolated W3C-compliant fake-indexeddb IDBFactory. */
export function createTestIndexedDb(): IDBFactory {
  return new FakeIDBFactory() as unknown as IDBFactory;
}

/** Reads a property from target with target as receiver and binds methods. */
function forwardProperty(target: object, prop: string | symbol): unknown {
  const value: unknown = Reflect.get(target, prop, target);
  return typeof value === 'function' ? value.bind(target) : value;
}

/** Creates an IDBOpenDBRequest stub that fires onerror or onblocked async. */
function createFailingOpenRequest(mode: StorageFaultMode): IDBOpenDBRequest {
  const request = {
    error: new DOMException(
      'IndexedDB open failed',
      DomExceptionName.SECURITY_ERROR,
    ),
    onerror: null as ((event: Event) => void) | null,
    onblocked: null as ((event: IDBVersionChangeEvent) => void) | null,
    onsuccess: null as ((event: Event) => void) | null,
    onupgradeneeded: null as ((event: IDBVersionChangeEvent) => void) | null,
  };
  queueMicrotask(() => {
    const isBlocked = mode === StorageFaultMode.BLOCK_OPEN;
    const fakeEvent = new Event(isBlocked ? 'blocked' : 'error');
    if (isBlocked) {
      request.onblocked?.(fakeEvent as IDBVersionChangeEvent);
    } else {
      request.onerror?.(fakeEvent);
    }
  });
  return request as unknown as IDBOpenDBRequest;
}

/** Wraps an IDBObjectStore so put/add abort with QuotaExceededError on demand. */
function wrapStoreWithQuotaFault(
  store: IDBObjectStore,
  tx: IDBTransaction,
  state: FaultState,
): IDBObjectStore {
  return new Proxy(store, {
    get(target, prop) {
      const isWrite = prop === 'put' || prop === 'add';
      if (isWrite && state.mode === StorageFaultMode.QUOTA_ON_PUT_OR_ADD) {
        return () => {
          tx.abort();
          throw new DOMException(
            'Quota exceeded',
            DomExceptionName.QUOTA_EXCEEDED_ERROR,
          );
        };
      }
      return forwardProperty(target, prop);
    },
    set(target, prop, value) {
      return Reflect.set(target, prop, value, target);
    },
  });
}

/** Wraps an IDBTransaction so objectStore() returns a fault-aware store proxy. */
function wrapTransactionWithFaults(
  tx: IDBTransaction,
  state: FaultState,
): IDBTransaction {
  return new Proxy(tx, {
    get(target, prop) {
      if (prop === 'objectStore') {
        return (name: string): IDBObjectStore =>
          wrapStoreWithQuotaFault(target.objectStore(name), target, state);
      }
      return forwardProperty(target, prop);
    },
    set(target, prop, value) {
      return Reflect.set(target, prop, value, target);
    },
  });
}

/** Wraps an IDBDatabase to count write transactions and inject quota faults. */
function wrapDbWithFaults(db: IDBDatabase, state: FaultState): IDBDatabase {
  return new Proxy(db, {
    get(target, prop) {
      if (prop === 'transaction') {
        return (
          storeNames: string | Iterable<string>,
          mode?: IDBTransactionMode,
        ): IDBTransaction => {
          if (mode === DbTransactionMode.READ_WRITE) {
            state.writeTxCount += 1;
          }
          return wrapTransactionWithFaults(
            target.transaction(storeNames, mode),
            state,
          );
        };
      }
      return forwardProperty(target, prop);
    },
    set(target, prop, value) {
      return Reflect.set(target, prop, value, target);
    },
  });
}

/** Wraps an IDBOpenDBRequest so `.result` yields a single wrapped IDBDatabase. */
function wrapOpenRequestWithFaults(
  request: IDBOpenDBRequest,
  state: FaultState,
): IDBOpenDBRequest {
  let wrappedDb: IDBDatabase | null = null;
  return new Proxy(request, {
    get(target, prop) {
      if (prop === 'result') {
        const rawDb = target.result;
        if (wrappedDb === null && rawDb) {
          wrappedDb = wrapDbWithFaults(rawDb, state);
        }
        return wrappedDb ?? rawDb;
      }
      return forwardProperty(target, prop);
    },
    set(target, prop, value) {
      return Reflect.set(target, prop, value, target);
    },
  });
}

/** Opens a real or fault-injected IDBOpenDBRequest according to state.mode. */
function openWithFaults(
  factory: IDBFactory,
  state: FaultState,
  target: { readonly name: string; readonly version?: number },
): IDBOpenDBRequest {
  state.openCount += 1;
  if (state.mode === StorageFaultMode.FAIL_OPEN_SYNC) {
    throw new DOMException(
      'IndexedDB blocked',
      DomExceptionName.SECURITY_ERROR,
    );
  }
  if (
    state.mode === StorageFaultMode.FAIL_OPEN_ASYNC ||
    state.mode === StorageFaultMode.BLOCK_OPEN
  ) {
    return createFailingOpenRequest(state.mode);
  }
  return wrapOpenRequestWithFaults(
    factory.open(target.name, target.version),
    state,
  );
}

/**
 * Wraps an isolated fake-indexeddb IDBFactory with dynamic open/quota fault
 * injection and write-transaction counting.
 */
export function createFaultyIndexedDb(
  initialMode: StorageFaultMode = StorageFaultMode.NONE,
): TestIndexedDbHandle {
  const realFactory = createTestIndexedDb();
  const state: FaultState = {
    mode: initialMode,
    writeTxCount: 0,
    openCount: 0,
  };

  const proxyFactory = new Proxy(realFactory, {
    get(target, prop) {
      if (prop === 'open') {
        return (name: string, version?: number): IDBOpenDBRequest =>
          openWithFaults(target, state, { name, version });
      }
      return forwardProperty(target, prop);
    },
    set(target, prop, value) {
      return Reflect.set(target, prop, value, target);
    },
  });

  return {
    indexedDb: proxyFactory,
    setFaultMode: (nextMode) => {
      state.mode = nextMode;
    },
    getWriteTransactionCount: () => state.writeTxCount,
    getOpenCount: () => state.openCount,
  };
}

interface SeedRawGameStateKeyOptions {
  readonly indexedDb: IDBFactory;
  readonly key: GameStateRecordKey;
  readonly rawRecord: unknown;
  readonly dbName: string;
}

/** Seeds an untrusted raw record at `key` inside `game_state`. */
async function seedRawGameStateKey(
  options: SeedRawGameStateKeyOptions,
): Promise<void> {
  const db = new IndexedDbDatabase({
    indexedDb: options.indexedDb,
    dbName: options.dbName,
  });
  try {
    await db.transaction(
      {
        stores: [ObjectStoreName.GAME_STATE],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        await tx
          .store(ObjectStoreName.GAME_STATE)
          .put(options.rawRecord, options.key);
      },
    );
  } finally {
    db.close();
  }
}

/** Directly seeds an untrusted raw game_state record bypassing validation. */
export function seedRawGameStateRecord(
  indexedDb: IDBFactory,
  rawRecord: unknown,
  dbName: string = DEFAULT_STORAGE_DB_NAME,
): Promise<void> {
  return seedRawGameStateKey({
    indexedDb,
    key: GameStateRecordKey.ACTIVE,
    rawRecord,
    dbName,
  });
}

/** Directly seeds an untrusted raw tutorial record bypassing validation. */
export function seedRawTutorialRecord(
  indexedDb: IDBFactory,
  rawRecord: unknown,
  dbName: string = DEFAULT_STORAGE_DB_NAME,
): Promise<void> {
  return seedRawGameStateKey({
    indexedDb,
    key: GameStateRecordKey.TUTORIAL,
    rawRecord,
    dbName,
  });
}

/** Directly seeds untrusted raw leaderboard rows bypassing validation. */
export async function seedRawLeaderboardRecords(
  indexedDb: IDBFactory,
  rawRows: readonly unknown[],
  dbName: string = DEFAULT_STORAGE_DB_NAME,
): Promise<void> {
  const db = new IndexedDbDatabase({ indexedDb, dbName });
  try {
    await db.transaction(
      {
        stores: [ObjectStoreName.LEADERBOARD],
        mode: DbTransactionMode.READ_WRITE,
      },
      async (tx) => {
        const store = tx.store(ObjectStoreName.LEADERBOARD);
        await store.clear();
        for (const row of rawRows) {
          await store.add(row);
        }
      },
    );
  } finally {
    db.close();
  }
}

/** Builds a UTC timestamp string offset by minutes from a fixed base instant. */
export function isoUtcAtMinute(minuteOffset: number): string {
  const baseMs = Date.UTC(
    /* year= */ 2026,
    /* monthIndex= */ 11,
    /* date= */ 22,
    /* hours= */ 10,
    /* minutes= */ 0,
    /* seconds= */ 0,
  );
  return new Date(baseMs + minuteOffset * MS_PER_MINUTE).toISOString();
}

/** Creates a plain in-memory KeyValueStorage simulating browser localStorage. */
export function createTestLocalStorage(): KeyValueStorage {
  return createFaultyLocalStorage().storage;
}

/** Computes total key + value UTF-16 character length stored in a map. */
function totalStoredChars(map: ReadonlyMap<string, string>): number {
  let total = 0;
  for (const [key, stored] of map.entries()) {
    total += key.length + stored.length;
  }
  return total;
}

interface LocalStorageQuotaCheck {
  readonly mode: LocalStorageFaultMode;
  readonly capacityChars: number;
  readonly nextTotalChars: number;
}

/** Enforces simulated localStorage quota faults before writing a value. */
function assertLocalStorageWritable(check: LocalStorageQuotaCheck): void {
  if (check.mode === LocalStorageFaultMode.QUOTA_ON_WRITE) {
    throw new DOMException(
      'localStorage quota full',
      DomExceptionName.QUOTA_EXCEEDED_ERROR,
    );
  }
  if (
    check.mode === LocalStorageFaultMode.QUOTA_AT_CAPACITY &&
    check.nextTotalChars > check.capacityChars
  ) {
    throw new DOMException(
      'localStorage quota at capacity',
      DomExceptionName.QUOTA_EXCEEDED_ERROR,
    );
  }
}

/** Enforces simulated localStorage read faults before reading a key. */
function assertLocalStorageReadable(mode: LocalStorageFaultMode): void {
  if (mode === LocalStorageFaultMode.THROW_ON_READ) {
    throw new DOMException(
      'localStorage read blocked',
      DomExceptionName.SECURITY_ERROR,
    );
  }
}

/** Creates an in-memory KeyValueStorage with dynamic read/quota faults. */
export function createFaultyLocalStorage(
  initialMode: LocalStorageFaultMode = LocalStorageFaultMode.NONE,
): TestLocalStorageHandle {
  const map = new Map<string, string>();
  let mode = initialMode;
  let capacityChars = 0;

  const storage: KeyValueStorage = {
    getItem(key) {
      assertLocalStorageReadable(mode);
      return map.get(key) ?? null;
    },
    setItem(key, value) {
      const existing = map.get(key);
      const existingChars =
        existing === undefined ? 0 : key.length + existing.length;
      const nextTotalChars =
        totalStoredChars(map) - existingChars + key.length + value.length;
      assertLocalStorageWritable({ mode, capacityChars, nextTotalChars });
      map.set(key, value);
    },
    removeItem(key) {
      map.delete(key);
    },
  };

  return {
    storage,
    setFaultMode: (nextMode) => {
      mode = nextMode;
      if (nextMode === LocalStorageFaultMode.QUOTA_AT_CAPACITY) {
        capacityChars = totalStoredChars(map);
      }
    },
    getRaw: (key) => map.get(key) ?? null,
    setRaw: (key, value) => {
      map.set(key, value);
    },
  };
}

/** Builds fresh database cases covering IndexedDB, localStorage, and Memory. */
export function createDatabaseCases(): readonly DatabaseCase[] {
  return [
    {
      label: 'IndexedDbDatabase',
      createDb: () =>
        new IndexedDbDatabase({ indexedDb: createTestIndexedDb() }),
    },
    {
      label: 'LocalStorageDatabase',
      createDb: () => new LocalStorageDatabase(createTestLocalStorage()),
    },
    {
      label: 'MemoryDatabase',
      createDb: () => new MemoryDatabase(),
    },
  ];
}

/** Creates a controllable `Date.now()` spy handle for deterministic tests. */
export function createClockPinner(): ClockPinner {
  let spy: ReturnType<typeof spyOn> | null = null;
  let installedNow: (() => number) | null = null;
  let currentEpochMs = 0;
  let callCount = 0;
  return {
    pin(isoTimestamp) {
      const epochMs = Date.parse(isoTimestamp);
      if (!Number.isFinite(epochMs)) {
        throw new RangeError(`Invalid ISO timestamp: ${isoTimestamp}`);
      }
      currentEpochMs = epochMs;
      if (spy === null || Date.now !== installedNow) {
        spy = spyOn(Date, 'now').mockImplementation(() => {
          callCount += 1;
          return currentEpochMs;
        });
        installedNow = Date.now;
      }
    },
    getCallCount: () => callCount,
    restore() {
      spy?.mockRestore();
      spy = null;
      installedNow = null;
      callCount = 0;
    },
  };
}

/** Result of wrapping a `GameState` to count validation passes via `round`. */
export interface ValidationCountingState {
  readonly state: GameState;
  readonly getValidationCount: () => number;
}

/** Wraps a `GameState` with a getter counting `round` reads per validation. */
export function createValidationCountingState(
  base: GameState,
): ValidationCountingState {
  let reads = 0;
  const state: GameState = {
    ...base,
    get round() {
      reads += 1;
      return base.round;
    },
  };
  return { state, getValidationCount: () => reads };
}
