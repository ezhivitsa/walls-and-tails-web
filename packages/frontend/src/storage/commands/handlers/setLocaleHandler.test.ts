/**
 * Unit tests for `SetLocaleHandler`
 * (`src/storage/commands/handlers/setLocaleHandler.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { Locale } from 'src/i18n';
import { MemoryDatabase } from 'src/storage/db';
import { createGameStateRepository } from 'src/storage/gameState';
import { createPreferencesRepository } from 'src/storage/preferences';
import { VALID_MIDGAME_STATE } from 'src/storage/testing/testData';

import { CommandType } from '../types';
import { SetLocaleHandler } from './setLocaleHandler';

describe('SetLocaleHandler', () => {
  it('persists valid locales without disturbing active runs or sound settings', async () => {
    const db = new MemoryDatabase();
    const gameState = createGameStateRepository(db);
    const prefs = createPreferencesRepository(db);
    const handler = new SetLocaleHandler(prefs);

    await gameState.save(VALID_MIDGAME_STATE);
    await prefs.setSoundEnabled(false);

    await handler.handle({
      type: CommandType.SET_LOCALE,
      locale: Locale.RU,
    });

    expect(await prefs.getLocale()).toBe(Locale.RU);
    expect(await prefs.getSoundEnabled()).toBe(false);
    expect(await gameState.findActive()).toEqual(VALID_MIDGAME_STATE);
  });

  it('rejects unsupported locale codes with RangeError', async () => {
    const prefs = createPreferencesRepository(new MemoryDatabase());
    const handler = new SetLocaleHandler(prefs);

    await expect(
      handler.handle({
        type: CommandType.SET_LOCALE,
        locale: 'en-US' as Locale,
      }),
    ).rejects.toThrow(RangeError);
    expect(await prefs.getLocale()).toBeNull();
  });
});
