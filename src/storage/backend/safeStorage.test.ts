import { describe, expect, it } from 'bun:test';

import { FakeStorage, StorageFailureMode } from '../testing/testUtils';
import { StorageKey } from '../types';
import { SafeStorage } from './safeStorage';

describe('SafeStorage', () => {
  it('delegates reads, writes, and deletes directly to healthy primary', () => {
    const primary = new FakeStorage();
    const safe = new SafeStorage(primary);

    expect(safe.getItem(StorageKey.GAME_STATE)).toBeNull();

    safe.setItem(StorageKey.GAME_STATE, '{"version":1}');
    expect(primary.peekRaw(StorageKey.GAME_STATE)).toBe('{"version":1}');
    expect(safe.getItem(StorageKey.GAME_STATE)).toBe('{"version":1}');

    // External updates to primary remain visible when no override is active.
    primary.seedRaw(StorageKey.GAME_STATE, '{"version":1,"external":true}');
    expect(safe.getItem(StorageKey.GAME_STATE)).toBe(
      '{"version":1,"external":true}',
    );

    safe.removeItem(StorageKey.GAME_STATE);
    expect(primary.peekRaw(StorageKey.GAME_STATE)).toBeNull();
    expect(safe.getItem(StorageKey.GAME_STATE)).toBeNull();
  });

  it('operates purely in memory when primary storage is null', () => {
    const safe = new SafeStorage(/* primary= */ null);

    expect(safe.getItem(StorageKey.GAME_STATE)).toBeNull();
    safe.setItem(StorageKey.GAME_STATE, 'saved');
    expect(safe.getItem(StorageKey.GAME_STATE)).toBe('saved');

    safe.removeItem(StorageKey.GAME_STATE);
    expect(safe.getItem(StorageKey.GAME_STATE)).toBeNull();
  });

  it('keeps newer in-memory value authoritative on QuotaExceededError', () => {
    const primary = new FakeStorage({
      [StorageKey.GAME_STATE]: 'stale-v1',
      [StorageKey.LEADERBOARD]: 'existing-board',
    });
    const safe = new SafeStorage(primary);

    primary.setFailureMode(StorageFailureMode.QUOTA_EXCEEDED_ON_SET);
    safe.setItem(StorageKey.GAME_STATE, 'fresh-v2');

    // Failed key reads from memory; untouched keys still read from primary.
    expect(safe.getItem(StorageKey.GAME_STATE)).toBe('fresh-v2');
    expect(safe.getItem(StorageKey.LEADERBOARD)).toBe('existing-board');
    expect(primary.peekRaw(StorageKey.GAME_STATE)).toBe('stale-v1');

    // Once primary recovers, a successful write reconciles and clears override.
    primary.setFailureMode(StorageFailureMode.NONE);
    safe.setItem(StorageKey.GAME_STATE, 'recovered-v3');
    expect(primary.peekRaw(StorageKey.GAME_STATE)).toBe('recovered-v3');
    expect(safe.getItem(StorageKey.GAME_STATE)).toBe('recovered-v3');
  });

  it('uses a deletion tombstone when removeItem throws on primary', () => {
    const primary = new FakeStorage({ [StorageKey.GAME_STATE]: 'stale-run' });
    const safe = new SafeStorage(primary);

    primary.setFailureMode(StorageFailureMode.THROW_ON_REMOVE);
    safe.removeItem(StorageKey.GAME_STATE);

    // Primary still holds stale-run, but tombstone prevents resurrection.
    expect(primary.peekRaw(StorageKey.GAME_STATE)).toBe('stale-run');
    expect(safe.getItem(StorageKey.GAME_STATE)).toBeNull();
  });

  it('degrades cleanly when all primary operations throw SecurityError', () => {
    const primary = new FakeStorage({}, StorageFailureMode.THROW_ON_ALL);
    const safe = new SafeStorage(primary);

    expect(safe.getItem(StorageKey.GAME_STATE)).toBeNull();
    safe.setItem(StorageKey.GAME_STATE, 'memory-run');
    expect(safe.getItem(StorageKey.GAME_STATE)).toBe('memory-run');

    safe.removeItem(StorageKey.GAME_STATE);
    expect(safe.getItem(StorageKey.GAME_STATE)).toBeNull();
  });
});
