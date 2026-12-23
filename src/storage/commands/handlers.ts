/**
 * Concrete CQRS command handlers (`src/storage/commands/`).
 *
 * Each handler owns exactly one write use case, delegating persistence to
 * `GameStateRepository` and `LeaderboardRepository` (and wrapping multi-store
 * mutations in one atomic `Database.transaction`).
 */
import { GameStatus, isGameOver } from 'src/game';

import { ALL_OBJECT_STORES, type Database, DbTransactionMode } from '../db';
import type { GameStateRepository } from '../gameState';
import { assertNonNegativeSafeScore } from '../guards';
import type { LeaderboardRepository } from '../leaderboard';
import { StorageCommandBus } from './commandBus';
import {
  type AbandonSavedGameCommand,
  type ClearSavedGameCommand,
  type CommandBus,
  type CommandHandler,
  CommandType,
  type RecordGameOverCommand,
  type RecordScoreCommand,
  type SaveGameStateCommand,
  type StartNewRunCommand,
} from './types';

/** Dependencies required to wire all persistence command handlers. */
export interface CommandHandlersDeps {
  readonly db: Database;
  readonly gameStateRepo: GameStateRepository;
  readonly leaderboardRepo: LeaderboardRepository;
}

type SaveGameStateContract = CommandHandler<SaveGameStateCommand>;
type ClearSavedGameContract = CommandHandler<ClearSavedGameCommand>;
type RecordGameOverContract = CommandHandler<RecordGameOverCommand>;
type AbandonSavedGameContract = CommandHandler<AbandonSavedGameCommand>;

/** Handles `SaveGameStateCommand`: saves PLAYING state or clears GAME_OVER. */
export class SaveGameStateHandler implements SaveGameStateContract {
  private readonly gameStateRepo: GameStateRepository;

  /** Creates a handler bound to GameStateRepository. */
  constructor(gameStateRepo: GameStateRepository) {
    this.gameStateRepo = gameStateRepo;
  }

  /** Persists a valid PLAYING state, or clears saved state on GAME_OVER. */
  async handle(command: SaveGameStateCommand): Promise<void> {
    if (
      command.state.status === GameStatus.GAME_OVER ||
      isGameOver(command.state)
    ) {
      await this.gameStateRepo.delete();
      return;
    }
    await this.gameStateRepo.save(command.state);
  }
}

/** Handles `ClearSavedGameCommand`: removes the active saved run. */
export class ClearSavedGameHandler implements ClearSavedGameContract {
  private readonly gameStateRepo: GameStateRepository;

  /** Creates a handler bound to GameStateRepository. */
  constructor(gameStateRepo: GameStateRepository) {
    this.gameStateRepo = gameStateRepo;
  }

  /** Deletes any stored active game state without modifying leaderboard. */
  handle(): Promise<void> {
    return this.gameStateRepo.delete();
  }
}

/** Handles `RecordScoreCommand`: inserts a positive score into Top 10. */
export class RecordScoreHandler implements CommandHandler<RecordScoreCommand> {
  private readonly leaderboardRepo: LeaderboardRepository;

  /** Creates a handler bound to LeaderboardRepository. */
  constructor(leaderboardRepo: LeaderboardRepository) {
    this.leaderboardRepo = leaderboardRepo;
  }

  /** Records a non-negative score (no-op for 0; throws RangeError if bad). */
  handle(command: RecordScoreCommand): Promise<void> {
    return this.leaderboardRepo.recordScore(command.score);
  }
}

/** Handles `RecordGameOverCommand`: clears saved run & logs score atomically. */
export class RecordGameOverHandler implements RecordGameOverContract {
  private readonly deps: CommandHandlersDeps;

  /** Creates a handler with database and repository dependencies. */
  constructor(deps: CommandHandlersDeps) {
    this.deps = deps;
  }

  /** Validates GAME_OVER state and commits clear + score in one transaction. */
  async handle(command: RecordGameOverCommand): Promise<void> {
    const { state } = command;
    if (state.status !== GameStatus.GAME_OVER && !isGameOver(state)) {
      throw new RangeError('Expected a GAME_OVER state for RecordGameOver');
    }
    assertNonNegativeSafeScore(state.score);
    await this.deps.db.transaction(
      { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_WRITE },
      async (tx) => {
        await this.deps.gameStateRepo.deleteInTransaction(tx);
        await this.deps.leaderboardRepo.recordScoreInTransaction(
          tx,
          state.score,
        );
      },
    );
  }
}

/** Handles `AbandonSavedGameCommand`: clears unfinished run & logs score. */
export class AbandonSavedGameHandler implements AbandonSavedGameContract {
  private readonly deps: CommandHandlersDeps;

  /** Creates a handler with database and repository dependencies. */
  constructor(deps: CommandHandlersDeps) {
    this.deps = deps;
  }

  /** Atomically clears any active run and logs its score (> 0) if present. */
  async handle(): Promise<void> {
    await this.deps.db.transaction(
      { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_WRITE },
      async (tx) => {
        const saved = await this.deps.gameStateRepo.findActiveInTransaction(tx);
        await this.deps.gameStateRepo.deleteInTransaction(tx);
        await this.deps.leaderboardRepo.recordScoreInTransaction(
          tx,
          saved?.score ?? 0,
        );
      },
    );
  }
}

/** Handles `StartNewRunCommand`: validates nextState, archives old, saves new. */
export class StartNewRunHandler implements CommandHandler<StartNewRunCommand> {
  private readonly deps: CommandHandlersDeps;

  /** Creates a handler with database and repository dependencies. */
  constructor(deps: CommandHandlersDeps) {
    this.deps = deps;
  }

  /** Validates nextState up front, then commits archive + replace atomically. */
  async handle(command: StartNewRunCommand): Promise<void> {
    this.deps.gameStateRepo.assertPlayable(command.nextState);
    await this.deps.db.transaction(
      { stores: ALL_OBJECT_STORES, mode: DbTransactionMode.READ_WRITE },
      async (tx) => {
        const saved = await this.deps.gameStateRepo.findActiveInTransaction(tx);
        await this.deps.gameStateRepo.saveInTransaction(tx, command.nextState);
        await this.deps.leaderboardRepo.recordScoreInTransaction(
          tx,
          saved?.score ?? 0,
        );
      },
    );
  }
}

/** Creates a `CommandBus` wired with all Walls and Tails command handlers. */
export function createStorageCommandBus(deps: CommandHandlersDeps): CommandBus {
  const bus = new StorageCommandBus();
  bus.register(
    CommandType.SAVE_GAME_STATE,
    new SaveGameStateHandler(deps.gameStateRepo),
  );
  bus.register(
    CommandType.CLEAR_SAVED_GAME,
    new ClearSavedGameHandler(deps.gameStateRepo),
  );
  bus.register(
    CommandType.RECORD_SCORE,
    new RecordScoreHandler(deps.leaderboardRepo),
  );
  bus.register(CommandType.RECORD_GAME_OVER, new RecordGameOverHandler(deps));
  bus.register(
    CommandType.ABANDON_SAVED_GAME,
    new AbandonSavedGameHandler(deps),
  );
  bus.register(CommandType.START_NEW_RUN, new StartNewRunHandler(deps));
  return bus;
}
