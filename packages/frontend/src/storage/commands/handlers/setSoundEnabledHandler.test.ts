/**
 * Unit tests for `SetSoundEnabledHandler`
 * (`src/storage/commands/handlers/setSoundEnabledHandler.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { Locale } from 'src/i18n';
import { MemoryDatabase } from 'src/storage/db';
import { createGameStateRepository } from 'src/storage/gameState';
import { createPreferencesRepository } from 'src/storage/preferences';
import { VALID_MIDGAME_STATE } from 'src/storage/testing/testData';

import { CommandType } from '../types';
import { SetSoundEnabledHandler } from './setSoundEnabledHandler';

describe('SetSoundEnabledHandler', () => {
  it('persists boolean sound flags without disturbing active runs or locale', async () => {
    const db = new MemoryDatabase();
    const gameState = createGameStateRepository(db);
    const prefs = createPreferencesRepository(db);
    const handler = new SetSoundEnabledHandler(prefs);

    await gameState.save(VALID_MIDGAME_STATE);
    await prefs.setLocale(Locale.RU);

    await handler.handle({
      type: CommandType.SET_SOUND_ENABLED,
      enabled: false,
    });
    expect(await prefs.getSoundEnabled()).toBe(false);
    expect(await prefs.getLocale()).toBe(Locale.RU);
    expect(await gameState.findActive()).toEqual(VALID_MIDGAME_STATE);

    await handler.handle({
      type: CommandType.SET_SOUND_ENABLED,
      enabled: true,
    });
    expect(await prefs.getSoundEnabled()).toBe(true);
  });

  it('rejects non-boolean flags with RangeError', async () => {
    const prefs = createPreferencesRepository(new MemoryDatabase());
    const handler = new SetSoundEnabledHandler(prefs);

    await expect(
      handler.handle({
        type: CommandType.SET_SOUND_ENABLED,
        enabled: 'false' as unknown as boolean,
      }),
    ).rejects.toThrow(RangeError);
    expect(await prefs.getSoundEnabled()).toBe(true);
  });
});
