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

interface WebkitAudioWindow {
  readonly AudioContext?: AudioContextConstructor;
  readonly webkitAudioContext?: AudioContextConstructor;
}

interface NavigatorWithAudioSession {
  readonly audioSession?: AudioSessionLike;
}

/** Resolves the browser `AudioContext` or legacy Safari `webkitAudioContext`. */
function resolveAudioContextConstructor(): AudioContextConstructor | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const audioWindow = window as Window & WebkitAudioWindow;
  const ctor = audioWindow.AudioContext ?? audioWindow.webkitAudioContext;
  return typeof ctor === 'function' ? ctor : null;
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
  if (
    typeof document === 'undefined' ||
    typeof document.addEventListener !== 'function' ||
    typeof document.removeEventListener !== 'function'
  ) {
    return null;
  }
  return document;
}

/** Safely resolves browser `localStorage`, returning `null` when unavailable. */
export function resolveBrowserLocalStorage(): KeyValueStorage | null {
  try {
    if (typeof localStorage === 'undefined') {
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
