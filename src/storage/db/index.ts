/**
 * Narrow barrel for IndexedDB connection and transaction helpers
 * (`src/storage/db/`).
 */
export {
  type OpenDatabaseOptions,
  openWallsAndTailsDb,
  requestToPromise,
  runTransaction,
  type TransactionOptions,
} from './database';
