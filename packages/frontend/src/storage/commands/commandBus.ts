/**
 * Typed in-process `CommandBus` implementation (`src/storage/commands/`).
 *
 * Maps each `CommandType` to a single registered `CommandHandler` and fails
 * fast with `RangeError` on duplicate registrations or unknown commands.
 */
import type {
  CommandBus,
  CommandHandler,
  CommandType,
  StorageCommand,
} from './types';

/** Default `CommandBus` routing commands by `CommandType`. */
export class StorageCommandBus implements CommandBus {
  private readonly handlers = new Map<
    CommandType,
    CommandHandler<StorageCommand>
  >();

  /** Registers one handler for `type`; throws RangeError if already present. */
  register<T extends CommandType>(
    type: T,
    handler: CommandHandler<Extract<StorageCommand, { readonly type: T }>>,
  ): void {
    if (this.handlers.has(type)) {
      throw new RangeError(`Command handler already registered for "${type}"`);
    }
    this.handlers.set(type, handler as CommandHandler<StorageCommand>);
  }

  /** Routes `command` to its registered handler; throws RangeError if absent. */
  async dispatch(command: StorageCommand): Promise<void> {
    const handler = this.handlers.get(command.type);
    if (!handler) {
      throw new RangeError(
        `No command handler registered for "${command.type}"`,
      );
    }
    await handler.handle(command);
  }
}
