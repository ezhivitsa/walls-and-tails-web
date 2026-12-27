/**
 * Unit tests for `WebAudioSoundPlayer` lazy unlock, iOS Safari lifecycle,
 * master limiter/mute, voice cap, cooldown throttling, safe gain ramps,
 * node cleanup, visibility suspension, and fail-silent error isolation
 * (`src/audio/webAudioSoundPlayer.ts`).
 */
import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';

import {
  CATEGORY_COOLDOWN_MS,
  MAX_ACTIVE_VOICES,
  MIN_RAMP_GAIN,
} from './soundRecipes';
import {
  FakeAudioContext,
  type FakeAudioContextOptions,
  FakeVisibilityDocument,
} from './testing/testUtils';
import {
  AudioContextLifecycleState,
  type AudioSessionLike,
  SoundCategory,
  type SoundEvent,
  SoundEventType,
} from './types';
import { createWebAudioSoundPlayer } from './webAudioSoundPlayer';

interface PlayerHarnessOptions {
  readonly initialEnabled?: boolean;
  readonly contextOptions?: FakeAudioContextOptions;
  readonly audioSession?: AudioSessionLike | null;
}

/** Creates a deterministic `WebAudioSoundPlayer` wired to fake Web Audio doubles. */
function createPlayerHarness(options: PlayerHarnessOptions = {}) {
  const ctx = new FakeAudioContext(options.contextOptions);
  const visibilityDocument = new FakeVisibilityDocument();
  const audioSession: AudioSessionLike = options.audioSession ?? {
    type: 'auto',
  };
  const onError = mock(() => undefined);
  let nowMs = 1000;
  const createAudioContext = mock(() => ctx);

  const player = createWebAudioSoundPlayer({
    initialEnabled: options.initialEnabled,
    createAudioContext,
    audioSession,
    visibilityDocument,
    nowMs: () => nowMs,
    onError,
  });

  return {
    player,
    ctx,
    visibilityDocument,
    audioSession,
    createAudioContext,
    onError,
    advanceMs: (delta: number) => {
      nowMs += delta;
    },
    setNowMs: (value: number) => {
      nowMs = value;
    },
  };
}

describe('WebAudioSoundPlayer', () => {
  afterEach(() => {
    mock.restore();
  });

  it('lazily creates one singleton AudioContext only on unlock() while enabled', () => {
    const harness = createPlayerHarness({ initialEnabled: false });

    expect(harness.createAudioContext).not.toHaveBeenCalled();
    expect(harness.player.isEnabled()).toBe(false);

    // Muted unlock must not instantiate AudioContext or mutate audioSession.
    harness.player.unlock();
    expect(harness.createAudioContext).not.toHaveBeenCalled();
    expect(harness.audioSession.type).toBe('auto');

    // Enabling alone does not construct AudioContext outside a gesture.
    harness.player.setEnabled(true);
    expect(harness.createAudioContext).not.toHaveBeenCalled();

    // First enabled unlock builds masterGain -> compressor -> destination once.
    harness.player.unlock();
    harness.player.unlock();
    expect(harness.createAudioContext).toHaveBeenCalledTimes(1);
    expect(harness.audioSession.type).toBe('ambient');
    expect(harness.ctx.buffers).toHaveLength(1);
    expect(harness.ctx.buffers[0]?.length).toBe(harness.ctx.sampleRate);
    expect(harness.ctx.gains).toHaveLength(1);
    expect(harness.ctx.compressors).toHaveLength(1);
    const masterGain = harness.ctx.gains[0];
    const compressor = harness.ctx.compressors[0];
    expect(masterGain).toBeDefined();
    expect(compressor).toBeDefined();
    if (!masterGain || !compressor) {
      return;
    }
    expect(masterGain.connectedTo).toEqual([compressor]);
    expect(compressor.connectedTo).toEqual([harness.ctx.destination]);
    expect(harness.ctx.resumeCalls).toBe(1);
    expect(harness.onError).not.toHaveBeenCalled();
  });

  it('re-attempts resume() from suspended and iOS interrupted states and drops non-running cues', () => {
    const harness = createPlayerHarness({
      contextOptions: {
        initialState: AudioContextLifecycleState.SUSPENDED,
        autoTransitionOnResume: false,
      },
    });

    harness.player.unlock();
    expect(harness.ctx.resumeCalls).toBe(1);
    expect(harness.ctx.state).toBe(AudioContextLifecycleState.SUSPENDED);

    // Cues played while suspended are dropped rather than queued.
    harness.player.play({ type: SoundEventType.STEP });
    expect(harness.ctx.oscillators).toHaveLength(0);
    expect(harness.ctx.bufferSources).toHaveLength(0);

    // iOS Safari 'interrupted' state must also trigger resume() on next gesture.
    harness.ctx.state = AudioContextLifecycleState.INTERRUPTED;
    harness.player.play({ type: SoundEventType.BLOCKED });
    expect(harness.ctx.oscillators).toHaveLength(0);
    harness.player.unlock();
    expect(harness.ctx.resumeCalls).toBe(2);

    // Once running, no further resume() calls occur and cues play immediately.
    harness.ctx.state = AudioContextLifecycleState.RUNNING;
    harness.player.unlock();
    expect(harness.ctx.resumeCalls).toBe(2);

    harness.player.play({ type: SoundEventType.STEP });
    expect(harness.ctx.oscillators).toHaveLength(1);
    expect(harness.ctx.bufferSources).toHaveLength(1);
  });

  it('silences in-flight audio immediately via masterGain on setEnabled(false)', () => {
    const harness = createPlayerHarness();
    harness.player.unlock();
    const masterGain = harness.ctx.gains[0];
    expect(masterGain).toBeDefined();
    if (!masterGain) {
      return;
    }

    harness.player.play({ type: SoundEventType.STEP });
    expect(masterGain.gain.value).toBe(1);

    harness.player.setEnabled(false);
    expect(harness.player.isEnabled()).toBe(false);
    expect(masterGain.gain.value).toBe(0);
    expect(
      masterGain.gain.calls.some(
        (call) => call.method === 'cancelScheduledValues',
      ),
    ).toBe(true);

    // Playback while muted drops cues without creating new voices.
    harness.advanceMs(200);
    harness.player.play({ type: SoundEventType.BLOCKED });
    expect(harness.ctx.oscillators).toHaveLength(1);

    harness.player.setEnabled(true);
    expect(masterGain.gain.value).toBe(1);
  });

  it('uses >= 0.0001 exponential ramps and disconnects voice nodes in onended', () => {
    const harness = createPlayerHarness();
    harness.player.unlock();

    const events: readonly SoundEvent[] = [
      { type: SoundEventType.STEP, wrapped: true },
      { type: SoundEventType.BLOCKED },
      { type: SoundEventType.CAPTURE, addedWallCount: 1, removedWallCount: 0 },
      { type: SoundEventType.CAPTURE, addedWallCount: 0, removedWallCount: 2 },
      { type: SoundEventType.ZERO_STEP_RESET },
      { type: SoundEventType.GAME_OVER },
      { type: SoundEventType.TOGGLE_ON },
    ];

    for (const event of events) {
      harness.advanceMs(200);
      harness.player.play(event);
      harness.ctx.triggerAllEnded();
    }

    expect(harness.onError).not.toHaveBeenCalled();
    expect(harness.ctx.oscillators.length).toBeGreaterThan(0);
    expect(harness.ctx.bufferSources.length).toBeGreaterThan(0);

    // Every voice gain node (skipping masterGain at index 0) must ramp >= MIN_RAMP_GAIN
    // and be disconnected once onended fires.
    const voiceGains = harness.ctx.gains.slice(/* start= */ 1);
    expect(voiceGains.length).toBeGreaterThan(0);
    for (const gain of voiceGains) {
      const expRamps = gain.gain.calls.filter(
        (call) => call.method === 'exponentialRampToValueAtTime',
      );
      expect(expRamps).toHaveLength(1);
      expect(expRamps[0]?.value).toBeGreaterThanOrEqual(MIN_RAMP_GAIN);
      expect(gain.disconnectCalls).toBe(1);
    }
    for (const osc of harness.ctx.oscillators) {
      expect(osc.stoppedAt).toBeGreaterThan(osc.startedAt ?? -1);
      expect(osc.disconnectCalls).toBe(1);
      expect(osc.onended).toBeNull();
    }
    for (const source of harness.ctx.bufferSources) {
      expect(source.buffer).toBe(harness.ctx.buffers[0] ?? null);
      expect(source.loop).toBe(true);
      expect(source.stoppedAt).toBeGreaterThan(source.startedAt ?? -1);
      expect(source.disconnectCalls).toBe(1);
      expect(source.onended).toBeNull();
    }
    for (const filter of harness.ctx.filters) {
      expect(filter.disconnectCalls).toBe(1);
    }
  });

  it('enforces the voice cap until onended releases active slots', () => {
    const harness = createPlayerHarness();
    harness.player.unlock();

    // Each STEP cue schedules 2 voices; 4 cues fill MAX_ACTIVE_VOICES (8).
    for (let i = 0; i < 4; i += 1) {
      harness.advanceMs(100);
      harness.player.play({ type: SoundEventType.STEP });
    }
    expect(
      harness.ctx.oscillators.length + harness.ctx.bufferSources.length,
    ).toBe(MAX_ACTIVE_VOICES);

    // 5th cue while all 8 voices are active must be dropped.
    harness.advanceMs(100);
    harness.player.play({ type: SoundEventType.BLOCKED });
    expect(
      harness.ctx.oscillators.length + harness.ctx.bufferSources.length,
    ).toBe(MAX_ACTIVE_VOICES);

    // Releasing active voices allows new cues to play immediately (without
    // the dropped BLOCKED cue having poisoned its cooldown).
    harness.ctx.triggerAllEnded();
    harness.player.play({ type: SoundEventType.BLOCKED });
    expect(
      harness.ctx.oscillators.length + harness.ctx.bufferSources.length,
    ).toBe(MAX_ACTIVE_VOICES + 2);
  });

  it('throttles rapid repeat cues per category while allowing distinct categories together', () => {
    const harness = createPlayerHarness();
    harness.player.unlock();

    // Lethal step + trailing Game Over fire in the same tick; both must play.
    harness.player.play({ type: SoundEventType.STEP });
    harness.player.play({ type: SoundEventType.GAME_OVER });
    expect(harness.ctx.oscillators).toHaveLength(3);
    expect(harness.ctx.bufferSources).toHaveLength(2);

    // Repeat STEP within its cooldown window is dropped.
    harness.advanceMs(CATEGORY_COOLDOWN_MS[SoundCategory.STEP] - 1);
    harness.player.play({ type: SoundEventType.STEP });
    expect(harness.ctx.oscillators).toHaveLength(3);

    // Once cooldown elapses, STEP plays again.
    harness.ctx.triggerAllEnded();
    harness.advanceMs(1);
    harness.player.play({ type: SoundEventType.STEP });
    expect(harness.ctx.oscillators).toHaveLength(4);

    // Backward clock jump does not permanently lock cooldowns.
    harness.ctx.triggerAllEnded();
    harness.setNowMs(500);
    harness.player.play({ type: SoundEventType.STEP });
    expect(harness.ctx.oscillators).toHaveLength(5);
  });

  it('suspends AudioContext on visibilitychange hidden and closes cleanly on destroy()', () => {
    const harness = createPlayerHarness();
    harness.player.unlock();
    expect(harness.visibilityDocument.getListenerCount()).toBe(1);

    harness.visibilityDocument.setVisibility('visible');
    expect(harness.ctx.suspendCalls).toBe(0);

    harness.visibilityDocument.setVisibility('hidden');
    expect(harness.ctx.suspendCalls).toBe(1);
    expect(harness.ctx.state).toBe(AudioContextLifecycleState.SUSPENDED);

    // Returning to foreground resumes on the next user gesture.
    harness.visibilityDocument.setVisibility('visible');
    harness.player.unlock();
    expect(harness.ctx.state).toBe(AudioContextLifecycleState.RUNNING);

    // Start an in-flight sound before destroying.
    harness.player.play({ type: SoundEventType.STEP });
    harness.player.destroy();
    harness.player.destroy();

    expect(harness.visibilityDocument.getListenerCount()).toBe(0);
    expect(harness.ctx.closeCalls).toBe(1);
    expect(harness.ctx.state).toBe(AudioContextLifecycleState.CLOSED);
    expect(harness.ctx.gains[0]?.disconnectCalls).toBe(1);
    expect(harness.ctx.compressors[0]?.disconnectCalls).toBe(1);
    expect(harness.ctx.oscillators[0]?.disconnectCalls).toBe(1);

    // Post-destroy calls are strict no-ops.
    harness.player.setEnabled(true);
    expect(harness.player.isEnabled()).toBe(false);
    harness.player.unlock();
    harness.player.play({ type: SoundEventType.STEP });
    expect(harness.createAudioContext).toHaveBeenCalledTimes(1);
  });

  it('fails silently when AudioContext is absent or throws, forwarding runtime errors to onError', () => {
    const absentOnError = mock(() => undefined);
    const absentFactory = mock(() => null);
    const absentPlayer = createWebAudioSoundPlayer({
      createAudioContext: absentFactory,
      onError: absentOnError,
    });

    expect(() => absentPlayer.unlock()).not.toThrow();
    expect(() => absentPlayer.unlock()).not.toThrow();
    expect(() =>
      absentPlayer.play({ type: SoundEventType.STEP }),
    ).not.toThrow();
    expect(absentFactory).toHaveBeenCalledTimes(1);
    expect(absentOnError).not.toHaveBeenCalled();

    const ctorError = new Error('AudioContext blocked');
    const throwingOnError = mock(() => undefined);
    const throwingFactory = mock(() => {
      throw ctorError;
    });
    const throwingPlayer = createWebAudioSoundPlayer({
      createAudioContext: throwingFactory,
      onError: throwingOnError,
    });

    expect(() => throwingPlayer.unlock()).not.toThrow();
    expect(() => throwingPlayer.unlock()).not.toThrow();
    expect(throwingFactory).toHaveBeenCalledTimes(1);
    expect(throwingOnError).toHaveBeenCalledWith(ctorError);
  });

  it('tolerates read-only audioSession and isolates mid-play or resume errors', async () => {
    const readOnlySession: AudioSessionLike = {
      get type(): string {
        return 'auto';
      },
      set type(_value: string) {
        throw new TypeError('read-only');
      },
    };
    const harness = createPlayerHarness({ audioSession: readOnlySession });

    // Read-only audioSession must not prevent unlock or report an error.
    expect(() => harness.player.unlock()).not.toThrow();
    expect(harness.onError).not.toHaveBeenCalled();

    // A rejected resume() is forwarded to onError without unhandled rejection.
    harness.ctx.state = AudioContextLifecycleState.INTERRUPTED;
    const resumeError = new Error('resume denied');
    spyOn(harness.ctx, 'resume').mockImplementationOnce(() =>
      Promise.reject(resumeError),
    );
    harness.player.unlock();
    await Promise.resolve();
    expect(harness.onError).toHaveBeenCalledWith(resumeError);

    // Mid-voice start() throw disconnects nodes and releases the voice slot.
    harness.ctx.state = AudioContextLifecycleState.RUNNING;
    const startError = new Error('osc start failed');
    const originalCreateOsc = harness.ctx.createOscillator.bind(harness.ctx);
    spyOn(harness.ctx, 'createOscillator').mockImplementationOnce(() => {
      const osc = originalCreateOsc();
      spyOn(osc, 'start').mockImplementationOnce(() => {
        throw startError;
      });
      return osc;
    });

    harness.player.play({ type: SoundEventType.TOGGLE_ON });
    expect(harness.onError).toHaveBeenCalledWith(startError);
    expect(harness.ctx.oscillators[0]?.disconnectCalls).toBeGreaterThanOrEqual(
      1,
    );
  });

  it('cleans up and closes AudioContext if graph initialization throws mid-setup', () => {
    const ctx = new FakeAudioContext();
    const initError = new Error('compressor unsupported');
    spyOn(ctx, 'createDynamicsCompressor').mockImplementationOnce(() => {
      throw initError;
    });
    const onError = mock(() => undefined);
    const player = createWebAudioSoundPlayer({
      createAudioContext: () => ctx,
      onError,
    });

    expect(() => player.unlock()).not.toThrow();
    expect(ctx.gains[0]?.disconnectCalls).toBe(1);
    expect(ctx.closeCalls).toBe(1);
    expect(onError).toHaveBeenCalledWith(initError);
  });
});
