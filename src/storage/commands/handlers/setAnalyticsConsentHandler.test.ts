/**
 * Unit tests for `SetAnalyticsConsentHandler`
 * (`src/storage/commands/handlers/setAnalyticsConsentHandler.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { Locale } from 'src/i18n';
import { MemoryDatabase } from 'src/storage/db';
import { createGameStateRepository } from 'src/storage/gameState';
import { createPreferencesRepository } from 'src/storage/preferences';
import { VALID_MIDGAME_STATE } from 'src/storage/testing/testData';

import { CommandType } from '../types';
import { SetAnalyticsConsentHandler } from './setAnalyticsConsentHandler';

describe('SetAnalyticsConsentHandler', () => {
  it('persists boolean consent flags without disturbing active runs, locale, or sound', async () => {
    const db = new MemoryDatabase();
    const gameState = createGameStateRepository(db);
    const prefs = createPreferencesRepository(db);
    const handler = new SetAnalyticsConsentHandler(prefs);

    await gameState.save(VALID_MIDGAME_STATE);
    await prefs.setLocale(Locale.RU);
    await prefs.setSoundEnabled(false);

    await handler.handle({
      type: CommandType.SET_ANALYTICS_CONSENT,
      granted: true,
    });
    expect(await prefs.getAnalyticsConsent()).toBe(true);
    expect(await prefs.getLocale()).toBe(Locale.RU);
    expect(await prefs.getSoundEnabled()).toBe(false);
    expect(await gameState.findActive()).toEqual(VALID_MIDGAME_STATE);

    await handler.handle({
      type: CommandType.SET_ANALYTICS_CONSENT,
      granted: false,
    });
    expect(await prefs.getAnalyticsConsent()).toBe(false);
  });

  it('rejects non-boolean flags with RangeError', async () => {
    const prefs = createPreferencesRepository(new MemoryDatabase());
    const handler = new SetAnalyticsConsentHandler(prefs);

    await expect(
      handler.handle({
        type: CommandType.SET_ANALYTICS_CONSENT,
        granted: 'true' as unknown as boolean,
      }),
    ).rejects.toThrow(RangeError);
    expect(await prefs.getAnalyticsConsent()).toBeNull();
  });
});
