/**
 * Unit tests for the narrow browser audio/storage adapter
 * (`src/audio/browserAudioAdapter.ts`).
 */
import { afterEach, describe, expect, it, mock } from 'bun:test';

import {
  createBrowserAudioContext,
  createBrowserSoundPlayer,
  createBrowserSoundPreferenceStore,
  resolveBrowserAudioSession,
  resolveBrowserLocalStorage,
  resolveBrowserVisibilityDocument,
} from './browserAudioAdapter';
import { SOUND_PREFERENCE_STORAGE_KEY } from './soundPreference';
import { FakeAudioContext } from './testing/testUtils';

const savedDescriptors = new Map<string, PropertyDescriptor | undefined>();

/** Replaces a global property for the current test, restoring it in afterEach. */
function setGlobalProperty(
  key: string,
  descriptor: PropertyDescriptor | undefined,
): void {
  if (!savedDescriptors.has(key)) {
    savedDescriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  }
  if (descriptor) {
    Object.defineProperty(globalThis, key, descriptor);
  } else {
    Reflect.deleteProperty(globalThis, key);
  }
}

afterEach(() => {
  for (const [key, descriptor] of savedDescriptors.entries()) {
    if (descriptor) {
      Object.defineProperty(globalThis, key, descriptor);
    } else {
      Reflect.deleteProperty(globalThis, key);
    }
  }
  savedDescriptors.clear();
  localStorage.removeItem(SOUND_PREFERENCE_STORAGE_KEY);
});

describe('browserAudioAdapter', () => {
  it('resolves AudioContext first, falls back to webkitAudioContext, and returns null when absent', () => {
    const standardFake = new FakeAudioContext();
    const webkitFake = new FakeAudioContext();

    setGlobalProperty('window', {
      value: {
        AudioContext: class {
          constructor() {
            return standardFake;
          }
        },
        webkitAudioContext: class {
          constructor() {
            return webkitFake;
          }
        },
      },
      configurable: true,
      writable: true,
    });
    expect(createBrowserAudioContext()).toBe(
      standardFake as unknown as AudioContext,
    );

    setGlobalProperty('window', {
      value: {
        webkitAudioContext: class {
          constructor() {
            return webkitFake;
          }
        },
      },
      configurable: true,
      writable: true,
    });
    expect(createBrowserAudioContext()).toBe(
      webkitFake as unknown as AudioContext,
    );

    setGlobalProperty('window', {
      value: {},
      configurable: true,
      writable: true,
    });
    expect(createBrowserAudioContext()).toBeNull();
  });

  it('forwards AudioContext constructor throws to onError via createBrowserSoundPlayer', () => {
    const ctorError = new Error('restricted webview');
    setGlobalProperty('window', {
      value: {
        AudioContext: class {
          constructor() {
            throw ctorError;
          }
        },
      },
      configurable: true,
      writable: true,
    });
    const onError = mock(() => undefined);
    const player = createBrowserSoundPlayer({ onError });

    expect(() => player.unlock()).not.toThrow();
    expect(onError).toHaveBeenCalledWith(ctorError);
    player.destroy();
  });

  it('safely probes navigator.audioSession and tolerates throwing getters', () => {
    const fakeSession = { type: 'auto' };
    setGlobalProperty('navigator', {
      value: { audioSession: fakeSession },
      configurable: true,
      writable: true,
    });
    expect(resolveBrowserAudioSession()).toBe(fakeSession);

    setGlobalProperty('navigator', {
      value: {},
      configurable: true,
      writable: true,
    });
    expect(resolveBrowserAudioSession()).toBeNull();

    setGlobalProperty('navigator', {
      get: () => {
        throw new Error('navigator blocked');
      },
      configurable: true,
    });
    expect(resolveBrowserAudioSession()).toBeNull();
  });

  it('safely probes localStorage and visibility document', () => {
    const resolvedDoc = resolveBrowserVisibilityDocument();
    expect(resolvedDoc).not.toBeNull();

    setGlobalProperty('localStorage', {
      get: () => {
        throw new Error('SecurityError');
      },
      configurable: true,
    });
    expect(resolveBrowserLocalStorage()).toBeNull();

    const store = createBrowserSoundPreferenceStore();
    expect(store.isEnabled()).toBe(true);
    store.setEnabled(false);
    expect(store.isEnabled()).toBe(false);
  });

  it('falls back to webkitAudioContext when AudioContext getter throws, and rethrows if neither exists', () => {
    const webkitFake = new FakeAudioContext();
    const getterError = new Error('AudioContext getter blocked');

    setGlobalProperty('window', {
      value: {
        get AudioContext() {
          throw getterError;
        },
        webkitAudioContext: class {
          constructor() {
            return webkitFake;
          }
        },
      },
      configurable: true,
      writable: true,
    });
    expect(createBrowserAudioContext()).toBe(
      webkitFake as unknown as AudioContext,
    );

    setGlobalProperty('window', {
      value: {
        get AudioContext() {
          throw getterError;
        },
      },
      configurable: true,
      writable: true,
    });
    const onError = mock(() => undefined);
    const player = createBrowserSoundPlayer({ onError });
    expect(() => player.unlock()).not.toThrow();
    expect(onError).toHaveBeenCalledWith(getterError);
    player.destroy();
  });

  it('tolerates throwing or null document in resolveBrowserVisibilityDocument and createBrowserSoundPlayer', () => {
    setGlobalProperty('document', {
      value: null,
      configurable: true,
      writable: true,
    });
    expect(resolveBrowserVisibilityDocument()).toBeNull();
    expect(() => createBrowserSoundPlayer()).not.toThrow();

    setGlobalProperty('document', {
      get: () => {
        throw new Error('document blocked');
      },
      configurable: true,
    });
    expect(resolveBrowserVisibilityDocument()).toBeNull();
    expect(() => createBrowserSoundPlayer()).not.toThrow();
  });

  it('creates a browser sound player and preference store safely in Happy DOM', () => {
    const store = createBrowserSoundPreferenceStore();
    store.setEnabled(false);
    expect(localStorage.getItem(SOUND_PREFERENCE_STORAGE_KEY)).toBe('false');
    expect(store.isEnabled()).toBe(false);

    const player = createBrowserSoundPlayer({ initialEnabled: true });
    expect(() => player.unlock()).not.toThrow();
    expect(() => player.destroy()).not.toThrow();
  });
});
