/**
 * Pure synchronous capture-phase gesture unlock wrapper for `SoundPlayer`
 * (`src/audio/gestureUnlock.ts`).
 *
 * Registers passive capture-phase `pointerdown`, `pointerup`, `keydown`, and
 * `click` listeners on an injectable `GestureUnlockTarget` (such as `window`)
 * so iOS Safari unlocks or resumes `AudioContext` synchronously before any
 * async transition handler runs, and detaches every listener on `destroy()`.
 */
import type {
  GestureUnlockEventType,
  GestureUnlockTarget,
  SoundPlayer,
} from './types';

const GESTURE_UNLOCK_EVENTS: readonly GestureUnlockEventType[] = [
  'pointerdown',
  'pointerup',
  'keydown',
  'click',
];
const CAPTURE_PASSIVE_OPTIONS = { capture: true, passive: true } as const;
const CAPTURE_REMOVE_OPTIONS = { capture: true } as const;

/** Attaches capture-phase unlock listeners with rollback on partial throw. */
function attachUnlockListeners(
  target: GestureUnlockTarget,
  listener: () => void,
): () => void {
  const attached: GestureUnlockEventType[] = [];
  try {
    for (const eventType of GESTURE_UNLOCK_EVENTS) {
      target.addEventListener(eventType, listener, CAPTURE_PASSIVE_OPTIONS);
      attached.push(eventType);
    }
  } catch (error) {
    for (const eventType of attached) {
      target.removeEventListener(eventType, listener, CAPTURE_REMOVE_OPTIONS);
    }
    throw error;
  }

  let detached = false;
  return () => {
    if (detached) {
      return;
    }
    detached = true;
    for (const eventType of attached) {
      target.removeEventListener(eventType, listener, CAPTURE_REMOVE_OPTIONS);
    }
  };
}

/**
 * Wraps `soundPlayer` with synchronous capture-phase gesture unlock listeners
 * on `target`, automatically detaching all listeners when `destroy()` runs.
 */
export function bindSoundGestureUnlock(
  soundPlayer: SoundPlayer,
  target: GestureUnlockTarget,
): SoundPlayer {
  const handleGesture = (): void => {
    void soundPlayer.unlock();
  };
  const detachListeners = attachUnlockListeners(target, handleGesture);

  return {
    unlock: () => soundPlayer.unlock(),
    setEnabled: (enabled) => {
      soundPlayer.setEnabled(enabled);
    },
    isEnabled: () => soundPlayer.isEnabled(),
    play: (event) => {
      soundPlayer.play(event);
    },
    destroy: () => {
      try {
        detachListeners();
      } finally {
        soundPlayer.destroy();
      }
    },
  };
}
