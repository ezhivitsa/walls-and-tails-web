/**
 * Typed in-process `QueryBus` implementation (`src/storage/queries/`).
 *
 * Maps each `QueryType` to a single registered `QueryHandler` and fails fast
 * with `RangeError` on duplicate registrations or unknown queries.
 */
import type {
  QueryBus,
  QueryHandler,
  QueryResult,
  QueryType,
  StorageQuery,
} from './types';

/** Default `QueryBus` routing read queries by `QueryType`. */
export class StorageQueryBus implements QueryBus {
  private readonly handlers = new Map<
    QueryType,
    (query: StorageQuery) => Promise<unknown>
  >();

  /** Registers one handler for `type`; throws RangeError if already present. */
  register<T extends QueryType>(
    type: T,
    handler: QueryHandler<Extract<StorageQuery, { readonly type: T }>>,
  ): void {
    if (this.handlers.has(type)) {
      throw new RangeError(`Query handler already registered for "${type}"`);
    }
    this.handlers.set(type, (query) =>
      handler.handle(query as Extract<StorageQuery, { readonly type: T }>),
    );
  }

  /** Routes `query` to its registered handler; throws RangeError if absent. */
  async execute<Q extends StorageQuery>(query: Q): Promise<QueryResult<Q>> {
    const handle = this.handlers.get(query.type);
    if (!handle) {
      throw new RangeError(`No query handler registered for "${query.type}"`);
    }
    return (await handle(query)) as QueryResult<Q>;
  }
}
