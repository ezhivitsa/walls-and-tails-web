/**
 * Narrow browser adapter confining `AudioContext`, `webkitAudioContext`,
 * `navigator.audioSession`, `document`, and `localStorage` access to one file
 * inside `src/audio/` (`src/audio/browserAudioAdapter.ts`).
 */
import { createSoundPreferenceStore } from './soundPreference';
import type {
  AudioContextLike,
  AudioSessionLike,
  CreateBrowserSoundPlayerOptions,
  KeyValueStorage,
  SoundPlayer,
  SoundPreferenceStore,
  VisibilityDocumentLike,
} from './types';
import { createWebAudioSoundPlayer } from './webAudioSoundPlayer';

type AudioContextConstructor = new () => AudioContext;

/** Legacy Safari `webkitAudioContext` global absent from `lib.dom.d.ts`. */
declare interface WebkitAudioWindow {
  readonly AudioContext?: AudioContextConstructor;
  readonly webkitAudioContext?: AudioContextConstructor;
}

/** Safari `navigator.audioSession` global absent from `lib.dom.d.ts`. */
declare interface NavigatorWithAudioSession {
  readonly audioSession?: AudioSessionLike;
}

interface PropertyReadResult<T> {
  readonly value?: T;
  readonly hasError: boolean;
  readonly error?: unknown;
}

/** Safely reads a browser global property, capturing any getter throw. */
function readGlobalProperty<T>(read: () => T): PropertyReadResult<T> {
  try {
    return { value: read(), hasError: false };
  } catch (error: unknown) {
    return { hasError: true, error };
  }
}

/** Resolves the browser `AudioContext` or legacy Safari `webkitAudioContext`. */
function resolveAudioContextConstructor(): AudioContextConstructor | null {
  if (typeof window === 'undefined' || window === null) {
    return null;
  }
  // Narrowly expose optional `webkitAudioContext`; `typeof` validates below.
  const audioWindow = window as Window & WebkitAudioWindow;
  const standard = readGlobalProperty(() => audioWindow.AudioContext);
  if (typeof standard.value === 'function') {
    return standard.value;
  }
  const legacy = readGlobalProperty(() => audioWindow.webkitAudioContext);
  if (typeof legacy.value === 'function') {
    return legacy.value;
  }
  if (standard.hasError) {
    throw standard.error;
  }
  if (legacy.hasError) {
    throw legacy.error;
  }
  return null;
}

/**
 * Instantiates a browser `AudioContext` (or `webkitAudioContext`), returning
 * `null` when unsupported. Constructor errors propagate to `WebAudioSoundPlayer`
 * so they are caught silently and forwarded to `onError`.
 */
export function createBrowserAudioContext(): AudioContextLike<AudioBuffer> | null {
  const Ctor = resolveAudioContextConstructor();
  if (!Ctor) {
    return null;
  }
  return new Ctor();
}

/** Safely probes `navigator.audioSession` for iOS Safari ambient audio mixing. */
export function resolveBrowserAudioSession(): AudioSessionLike | null {
  try {
    if (typeof navigator === 'undefined') {
      return null;
    }
    // Narrowly expose optional `audioSession`; object check validates below.
    const candidate = (navigator as Navigator & NavigatorWithAudioSession)
      .audioSession;
    if (typeof candidate !== 'object' || candidate === null) {
      return null;
    }
    return candidate;
  } catch {
    return null;
  }
}

/** Safely resolves `document` as a `VisibilityDocumentLike` when available. */
export function resolveBrowserVisibilityDocument(): VisibilityDocumentLike | null {
  try {
    if (
      typeof document === 'undefined' ||
      document === null ||
      typeof document.addEventListener !== 'function' ||
      typeof document.removeEventListener !== 'function'
    ) {
      return null;
    }
    return document;
  } catch {
    return null;
  }
}

/** Safely resolves browser `localStorage`, returning `null` when unavailable. */
export function resolveBrowserLocalStorage(): KeyValueStorage | null {
  try {
    if (typeof localStorage === 'undefined' || localStorage === null) {
      return null;
    }
    return localStorage;
  } catch {
    return null;
  }
}

/** Creates a browser-wired Web Audio `SoundPlayer` with iOS lifecycle support. */
export function createBrowserSoundPlayer(
  options: CreateBrowserSoundPlayerOptions = {},
): SoundPlayer {
  return createWebAudioSoundPlayer({
    initialEnabled: options.initialEnabled,
    createAudioContext: createBrowserAudioContext,
    audioSession: resolveBrowserAudioSession(),
    visibilityDocument: resolveBrowserVisibilityDocument(),
    onError: options.onError,
  });
}

/** Creates a synchronous browser `SoundPreferenceStore` backed by `localStorage`. */
export function createBrowserSoundPreferenceStore(): SoundPreferenceStore {
  return createSoundPreferenceStore(resolveBrowserLocalStorage());
}
