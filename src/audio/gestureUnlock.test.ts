/**
 * Unit tests for the pure synchronous capture-phase gesture unlock wrapper
 * (`src/audio/gestureUnlock.ts`).
 */
import { describe, expect, it } from 'bun:test';

import { bindSoundGestureUnlock } from './gestureUnlock';
import {
  type GestureUnlockEventType,
  type GestureUnlockListenerOptions,
  type GestureUnlockTarget,
  type SoundEvent,
  SoundEventType,
  type SoundPlayer,
} from './types';

interface RegisteredListener {
  readonly type: GestureUnlockEventType;
  readonly listener: () => void;
  readonly options: GestureUnlockListenerOptions;
}

/** Creates an injectable event target recording capture listener lifecycles. */
function createMockUnlockTarget(throwOnType?: GestureUnlockEventType) {
  const active: RegisteredListener[] = [];
  const added: RegisteredListener[] = [];
  const removed: RegisteredListener[] = [];

  const target: GestureUnlockTarget = {
    addEventListener(type, listener, options) {
      if (type === throwOnType) {
        throw new Error(`Failed to attach ${type}`);
      }
      const entry = { type, listener, options };
      active.push(entry);
      added.push(entry);
    },
    removeEventListener(type, listener, options) {
      removed.push({ type, listener, options });
      const index = active.findIndex(
        (entry) =>
          entry.type === type &&
          entry.listener === listener &&
          entry.options.capture === options.capture,
      );
      if (index >= 0) {
        active.splice(index, 1);
      }
    },
  };

  return {
    target,
    active,
    added,
    removed,
    dispatch(type: GestureUnlockEventType): void {
      for (const entry of [...active]) {
        if (entry.type === type) {
          entry.listener();
        }
      }
    },
  };
}

/** Creates a recording SoundPlayer double for gesture unlock delegation tests. */
function createRecordingPlayer(initialEnabled = true) {
  let enabled = initialEnabled;
  let unlockCalls = 0;
  let destroyCalls = 0;
  const played: SoundEvent[] = [];

  const player: SoundPlayer = {
    unlock: () => {
      unlockCalls += 1;
      return Promise.resolve();
    },
    setEnabled: (next) => {
      enabled = next;
    },
    isEnabled: () => enabled,
    play: (event) => {
      played.push(event);
    },
    destroy: () => {
      destroyCalls += 1;
    },
  };

  return {
    player,
    played,
    getUnlockCalls: () => unlockCalls,
    getDestroyCalls: () => destroyCalls,
  };
}

describe('bindSoundGestureUnlock', () => {
  it('attaches passive capture listeners for pointerdown, keydown, and click and unlocks synchronously', () => {
    const mockTarget = createMockUnlockTarget();
    const recording = createRecordingPlayer();
    const wrapped = bindSoundGestureUnlock(recording.player, mockTarget.target);

    expect(mockTarget.added.map((entry) => entry.type)).toEqual([
      'pointerdown',
      'keydown',
      'click',
    ]);
    for (const entry of mockTarget.added) {
      expect(entry.options).toEqual({ capture: true, passive: true });
    }

    mockTarget.dispatch('pointerdown');
    mockTarget.dispatch('keydown');
    mockTarget.dispatch('click');
    expect(recording.getUnlockCalls()).toBe(3);

    wrapped.setEnabled(false);
    expect(wrapped.isEnabled()).toBe(false);
    wrapped.setEnabled(true);
    expect(wrapped.isEnabled()).toBe(true);
    wrapped.play({ type: SoundEventType.STEP, wrapped: false });
    expect(recording.played).toEqual([
      { type: SoundEventType.STEP, wrapped: false },
    ]);

    void wrapped.unlock();
    expect(recording.getUnlockCalls()).toBe(4);
  });

  it('detaches all capture listeners once and forwards destroy() cleanly', () => {
    const mockTarget = createMockUnlockTarget();
    const recording = createRecordingPlayer();
    const wrapped = bindSoundGestureUnlock(recording.player, mockTarget.target);

    wrapped.destroy();
    expect(mockTarget.active).toHaveLength(0);
    expect(mockTarget.removed.map((entry) => entry.type)).toEqual([
      'pointerdown',
      'keydown',
      'click',
    ]);
    for (const entry of mockTarget.removed) {
      expect(entry.options).toEqual({ capture: true });
    }
    expect(recording.getDestroyCalls()).toBe(1);

    // Gestures after destroy never call unlock(); second destroy is safe.
    mockTarget.dispatch('pointerdown');
    mockTarget.dispatch('keydown');
    mockTarget.dispatch('click');
    expect(recording.getUnlockCalls()).toBe(0);

    wrapped.destroy();
    expect(mockTarget.removed).toHaveLength(3);
    expect(recording.getDestroyCalls()).toBe(2);
  });

  it('rolls back attached listeners when addEventListener throws midway', () => {
    const mockTarget = createMockUnlockTarget('click');
    const recording = createRecordingPlayer();

    expect(() =>
      bindSoundGestureUnlock(recording.player, mockTarget.target),
    ).toThrow('Failed to attach click');

    expect(mockTarget.active).toHaveLength(0);
    expect(mockTarget.removed.map((entry) => entry.type)).toEqual([
      'pointerdown',
      'keydown',
    ]);
  });
});
