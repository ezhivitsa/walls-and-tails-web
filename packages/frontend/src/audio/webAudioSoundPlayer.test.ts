/**
 * Unit tests for `WebAudioSoundPlayer` lazy unlock, iOS Safari lifecycle,
 * master limiter/mute, voice cap, cooldown throttling, safe gain ramps,
 * node cleanup, visibility suspension, and fail-silent error isolation
 * (`src/audio/webAudioSoundPlayer.ts`).
 */
import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';

import {
  buildSoundRecipe,
  CATEGORY_COOLDOWN_MS,
  MAX_ACTIVE_VOICES,
  MIN_RAMP_GAIN,
  type NoiseVoiceRecipe,
  SoundVoiceKind,
  type ToneVoiceRecipe,
} from './soundRecipes';
import {
  FakeAudioContext,
  type FakeAudioContextOptions,
  type FakeBufferSourceNode,
  type FakeOscillatorNode,
  FakeVisibilityDocument,
} from './testing/testUtils';
import {
  AudioContextLifecycleState,
  type AudioContextStateLike,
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

interface DeferredVoid {
  readonly promise: Promise<void>;
  readonly resolve: () => void;
  readonly reject: (error: unknown) => void;
}

function createDeferredVoid(): DeferredVoid {
  let resolve!: () => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Creates a deterministic `WebAudioSoundPlayer` wired to fake Web Audio doubles. */
function createPlayerHarness(options: PlayerHarnessOptions = {}) {
  const ctx = new FakeAudioContext(options.contextOptions);
  const visibilityDocument = new FakeVisibilityDocument();
  const audioSession: AudioSessionLike | null =
    options.audioSession === undefined
      ? { type: 'auto' }
      : options.audioSession;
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

interface PlayerEventCase {
  readonly label: string;
  readonly event: SoundEvent;
  readonly toneCount: number;
  readonly noiseCount: number;
}

const PLAYER_EVENT_CASES: readonly PlayerEventCase[] = [
  {
    label: 'normal STEP',
    event: { type: SoundEventType.STEP, wrapped: false },
    toneCount: 1,
    noiseCount: 1,
  },
  {
    label: 'wrapped STEP',
    event: { type: SoundEventType.STEP, wrapped: true },
    toneCount: 1,
    noiseCount: 1,
  },
  {
    label: 'BLOCKED',
    event: { type: SoundEventType.BLOCKED },
    toneCount: 1,
    noiseCount: 1,
  },
  {
    label: 'CAPTURE (+1 wall)',
    event: {
      type: SoundEventType.CAPTURE,
      addedWallCount: 1,
      removedWallCount: 0,
    },
    toneCount: 2,
    noiseCount: 1,
  },
  {
    label: 'CAPTURE (-2 walls)',
    event: {
      type: SoundEventType.CAPTURE,
      addedWallCount: 0,
      removedWallCount: 2,
    },
    toneCount: 2,
    noiseCount: 2,
  },
  {
    label: 'ZERO_STEP_RESET',
    event: { type: SoundEventType.ZERO_STEP_RESET },
    toneCount: 1,
    noiseCount: 1,
  },
  {
    label: 'GAME_OVER',
    event: { type: SoundEventType.GAME_OVER },
    toneCount: 2,
    noiseCount: 1,
  },
  {
    label: 'TOGGLE_ON',
    event: { type: SoundEventType.TOGGLE_ON },
    toneCount: 1,
    noiseCount: 1,
  },
];

function assertScheduledToneVoice(
  osc: FakeOscillatorNode,
  voice: ToneVoiceRecipe | undefined,
  now: number,
): void {
  expect(voice).toBeDefined();
  if (!voice) {
    return;
  }
  expect(Number.isFinite(osc.startedAt)).toBe(true);
  expect(Number.isFinite(osc.stoppedAt)).toBe(true);
  expect(osc.startedAt).toBeCloseTo(now + voice.delaySec, /* numDigits= */ 4);
  expect(osc.stoppedAt).toBeGreaterThan(osc.startedAt ?? -1);
  expect(osc.disconnectCalls).toBe(1);
  expect(osc.onended).toBeNull();
}

function assertScheduledNoiseVoice(
  source: FakeBufferSourceNode,
  voice: NoiseVoiceRecipe | undefined,
  ctx: FakeAudioContext,
): void {
  expect(voice).toBeDefined();
  if (!voice) {
    return;
  }
  expect(source.buffer).toBe(ctx.buffers[0] ?? null);
  expect(source.loop).toBe(true);
  expect(Number.isFinite(source.startedAt)).toBe(true);
  expect(Number.isFinite(source.stoppedAt)).toBe(true);
  expect(source.startedAt).toBeCloseTo(
    ctx.currentTime + voice.delaySec,
    /* numDigits= */ 4,
  );
  expect(source.startedOffset).toBeCloseTo(
    voice.bufferOffsetSec,
    /* numDigits= */ 4,
  );
  expect(source.stoppedAt).toBeGreaterThan(source.startedAt ?? -1);
  expect(source.disconnectCalls).toBe(1);
  expect(source.onended).toBeNull();
}

describe('WebAudioSoundPlayer', () => {
  afterEach(() => {
    mock.restore();
  });

  it('lazily creates one singleton AudioContext only on unlock() while enabled', async () => {
    const harness = createPlayerHarness({ initialEnabled: false });

    expect(harness.createAudioContext).not.toHaveBeenCalled();
    expect(harness.player.isEnabled()).toBe(false);

    // Muted unlock must not instantiate AudioContext or mutate audioSession.
    await harness.player.unlock();
    expect(harness.createAudioContext).not.toHaveBeenCalled();
    expect(harness.audioSession?.type).toBe('auto');

    // Enabling alone does not construct AudioContext outside a gesture.
    harness.player.setEnabled(true);
    expect(harness.createAudioContext).not.toHaveBeenCalled();

    // First enabled unlock builds masterGain -> compressor -> destination once.
    await harness.player.unlock();
    await harness.player.unlock();
    expect(harness.createAudioContext).toHaveBeenCalledTimes(1);
    expect(harness.audioSession?.type).toBe('ambient');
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

    void harness.player.unlock();
    expect(harness.ctx.resumeCalls).toBe(1);
    expect(harness.ctx.state).toBe(AudioContextLifecycleState.SUSPENDED);

    // Cues played while suspended are dropped rather than queued.
    harness.player.play({ type: SoundEventType.STEP, wrapped: false });
    expect(harness.ctx.oscillators).toHaveLength(0);
    expect(harness.ctx.bufferSources).toHaveLength(0);

    // iOS Safari 'interrupted' state must also trigger resume() on next gesture.
    harness.ctx.state = AudioContextLifecycleState.INTERRUPTED;
    harness.player.play({ type: SoundEventType.BLOCKED });
    expect(harness.ctx.oscillators).toHaveLength(0);
    void harness.player.unlock();
    expect(harness.ctx.resumeCalls).toBe(2);

    // Once running, no further resume() calls occur and cues play immediately.
    harness.ctx.state = AudioContextLifecycleState.RUNNING;
    void harness.player.unlock();
    expect(harness.ctx.resumeCalls).toBe(2);

    harness.player.play({ type: SoundEventType.STEP, wrapped: false });
    expect(harness.ctx.oscillators).toHaveLength(1);
    expect(harness.ctx.bufferSources).toHaveLength(1);
  });

  it('plays deferred TOGGLE_ON once async resume() enters running, while dropping gameplay cues', async () => {
    const harness = createPlayerHarness({
      initialEnabled: false,
      contextOptions: {
        initialState: AudioContextLifecycleState.SUSPENDED,
        autoTransitionOnResume: false,
      },
    });
    const deferredResume = createDeferredVoid();
    spyOn(harness.ctx, 'resume').mockImplementationOnce(
      () => deferredResume.promise,
    );

    harness.player.setEnabled(true);
    const unlockDone = harness.player.unlock();
    // Gameplay cues still drop while suspended, but TOGGLE_ON defers cleanly.
    harness.player.play({ type: SoundEventType.STEP, wrapped: false });
    harness.player.play({ type: SoundEventType.TOGGLE_ON });
    expect(harness.ctx.oscillators).toHaveLength(0);

    harness.ctx.state = AudioContextLifecycleState.RUNNING;
    deferredResume.resolve();
    await unlockDone;

    expect(harness.ctx.oscillators).toHaveLength(1);
    expect(harness.ctx.bufferSources).toHaveLength(1);
  });

  it('cancels deferred TOGGLE_ON if muted before async resume() resolves', async () => {
    const harness = createPlayerHarness({
      contextOptions: {
        initialState: AudioContextLifecycleState.SUSPENDED,
        autoTransitionOnResume: false,
      },
    });
    const deferredResume = createDeferredVoid();
    spyOn(harness.ctx, 'resume').mockImplementationOnce(
      () => deferredResume.promise,
    );

    const unlockDone = harness.player.unlock();
    harness.player.play({ type: SoundEventType.TOGGLE_ON });
    harness.player.setEnabled(false);

    harness.ctx.state = AudioContextLifecycleState.RUNNING;
    deferredResume.resolve();
    await unlockDone;

    expect(harness.ctx.oscillators).toHaveLength(0);
    expect(harness.ctx.bufferSources).toHaveLength(0);
  });

  it('cancels deferred TOGGLE_ON if hidden before async resume() resolves', async () => {
    const harness = createPlayerHarness({
      contextOptions: {
        initialState: AudioContextLifecycleState.SUSPENDED,
        autoTransitionOnResume: false,
      },
    });
    const deferredResume = createDeferredVoid();
    spyOn(harness.ctx, 'resume').mockImplementationOnce(
      () => deferredResume.promise,
    );

    const unlockDone = harness.player.unlock();
    harness.player.play({ type: SoundEventType.TOGGLE_ON });
    // Hiding must clear pendingToggleOn even if the page returns visible
    // before the original resume() promise settles.
    harness.visibilityDocument.setVisibility('hidden');
    harness.visibilityDocument.setVisibility('visible');

    harness.ctx.state = AudioContextLifecycleState.RUNNING;
    deferredResume.resolve();
    await unlockDone;

    expect(harness.ctx.oscillators).toHaveLength(0);
    expect(harness.ctx.bufferSources).toHaveLength(0);
  });

  it('lets callers await unlock() before playing TOGGLE_ON and never rejects on resume failure', async () => {
    const harness = createPlayerHarness({
      contextOptions: {
        initialState: AudioContextLifecycleState.SUSPENDED,
        autoTransitionOnResume: false,
      },
    });
    const deferredResume = createDeferredVoid();
    spyOn(harness.ctx, 'resume').mockImplementationOnce(
      () => deferredResume.promise,
    );

    const unlockDone = harness.player.unlock();
    harness.ctx.state = AudioContextLifecycleState.RUNNING;
    deferredResume.resolve();
    await unlockDone;

    harness.player.play({ type: SoundEventType.TOGGLE_ON });
    expect(harness.ctx.oscillators).toHaveLength(1);
    expect(harness.ctx.bufferSources).toHaveLength(1);

    // Rejected resume() resolves unlock() cleanly and reports via onError.
    harness.ctx.state = AudioContextLifecycleState.INTERRUPTED;
    const resumeErr = new Error('resume blocked');
    spyOn(harness.ctx, 'resume').mockImplementationOnce(() =>
      Promise.reject(resumeErr),
    );
    await expect(harness.player.unlock()).resolves.toBeUndefined();
    expect(harness.onError).toHaveBeenCalledWith(resumeErr);
  });

  it('silences and flushes in-flight audio on setEnabled(false)', () => {
    const harness = createPlayerHarness();
    void harness.player.unlock();
    const masterGain = harness.ctx.gains[0];
    expect(masterGain).toBeDefined();
    if (!masterGain) {
      return;
    }

    harness.player.play({ type: SoundEventType.GAME_OVER });
    expect(masterGain.gain.value).toBe(1);
    expect(harness.ctx.oscillators[0]?.stopCalls).toBe(1);
    expect(harness.ctx.oscillators[0]?.disconnectCalls).toBe(0);

    harness.player.setEnabled(false);
    expect(harness.player.isEnabled()).toBe(false);
    expect(masterGain.gain.value).toBe(0);
    expect(
      masterGain.gain.calls.some(
        (call) => call.method === 'cancelScheduledValues',
      ),
    ).toBe(true);
    // Scheduled voices are stopped and disconnected so quick unmute stays clean.
    for (const osc of harness.ctx.oscillators) {
      expect(osc.stopCalls).toBe(2);
      expect(osc.disconnectCalls).toBe(1);
      expect(osc.onended).toBeNull();
    }
    for (const source of harness.ctx.bufferSources) {
      expect(source.stopCalls).toBe(2);
      expect(source.disconnectCalls).toBe(1);
      expect(source.onended).toBeNull();
    }

    // Playback while muted drops cues without creating new voices.
    harness.advanceMs(200);
    harness.player.play({ type: SoundEventType.BLOCKED });
    expect(harness.ctx.oscillators).toHaveLength(2);

    harness.player.setEnabled(true);
    expect(masterGain.gain.value).toBe(1);
  });

  for (const { label, event, toneCount, noiseCount } of PLAYER_EVENT_CASES) {
    it(`schedules ${label} with exact delays, offsets, safe ramps, and onended cleanup`, () => {
      const harness = createPlayerHarness();
      void harness.player.unlock();
      const recipe = buildSoundRecipe(event);
      const expectedTones = recipe.voices.filter(
        (voice): voice is ToneVoiceRecipe => voice.kind === SoundVoiceKind.TONE,
      );
      const expectedNoises = recipe.voices.filter(
        (voice): voice is NoiseVoiceRecipe =>
          voice.kind === SoundVoiceKind.NOISE,
      );

      harness.player.play(event);
      harness.ctx.triggerAllEnded();

      expect(harness.onError).not.toHaveBeenCalled();
      expect(harness.ctx.oscillators).toHaveLength(toneCount);
      expect(harness.ctx.bufferSources).toHaveLength(noiseCount);

      const voiceGains = harness.ctx.gains.slice(/* start= */ 1);
      expect(voiceGains).toHaveLength(toneCount + noiseCount);
      for (const gain of voiceGains) {
        const expRamps = gain.gain.calls.filter(
          (call) => call.method === 'exponentialRampToValueAtTime',
        );
        expect(expRamps).toHaveLength(1);
        expect(expRamps[0]?.value).toBeGreaterThanOrEqual(MIN_RAMP_GAIN);
        expect(gain.disconnectCalls).toBe(1);
      }

      for (const [index, osc] of harness.ctx.oscillators.entries()) {
        assertScheduledToneVoice(
          osc,
          expectedTones[index],
          harness.ctx.currentTime,
        );
      }

      for (const [index, source] of harness.ctx.bufferSources.entries()) {
        assertScheduledNoiseVoice(source, expectedNoises[index], harness.ctx);
      }

      for (const filter of harness.ctx.filters) {
        expect(filter.disconnectCalls).toBe(1);
      }
    });
  }

  it('evicts oldest active voices at MAX_ACTIVE_VOICES so new and GAME_OVER cues never truncate', () => {
    const harness = createPlayerHarness();
    void harness.player.unlock();

    // 4 STEP cues occupy all 8 slots without any premature eviction.
    for (let i = 0; i < 4; i += 1) {
      harness.advanceMs(100);
      harness.player.play({ type: SoundEventType.STEP, wrapped: false });
    }
    expect(harness.ctx.oscillators.map((n) => n.disconnectCalls)).toEqual([
      0, 0, 0, 0,
    ]);
    expect(harness.ctx.bufferSources.map((n) => n.disconnectCalls)).toEqual([
      0, 0, 0, 0,
    ]);

    // Playing BLOCKED (2 voices) evicts the oldest 2 voices (1st STEP) cleanly.
    harness.advanceMs(100);
    harness.player.play({ type: SoundEventType.BLOCKED });
    expect(harness.ctx.oscillators.map((n) => n.stopCalls)).toEqual([
      2, 1, 1, 1, 1,
    ]);
    expect(harness.ctx.oscillators.map((n) => n.disconnectCalls)).toEqual([
      1, 0, 0, 0, 0,
    ]);
    expect(harness.ctx.bufferSources.map((n) => n.stopCalls)).toEqual([
      2, 1, 1, 1, 1,
    ]);
    expect(harness.ctx.bufferSources.map((n) => n.disconnectCalls)).toEqual([
      1, 0, 0, 0, 0,
    ]);

    // Playing GAME_OVER (3 voices) evicts the next oldest 3 voices so all 3
    // resolving notes play in full while keeping active count <= MAX_ACTIVE_VOICES.
    harness.advanceMs(100);
    harness.player.play({ type: SoundEventType.GAME_OVER });
    expect(harness.ctx.oscillators.map((n) => n.disconnectCalls)).toEqual([
      1, 1, 1, 0, 0, 0, 0,
    ]);
    expect(harness.ctx.bufferSources.map((n) => n.disconnectCalls)).toEqual([
      1, 1, 0, 0, 0, 0,
    ]);
    const activeOscs = harness.ctx.oscillators.filter(
      (osc) => osc.disconnectCalls === 0,
    );
    const activeNoises = harness.ctx.bufferSources.filter(
      (source) => source.disconnectCalls === 0,
    );
    expect(activeOscs.length + activeNoises.length).toBe(MAX_ACTIVE_VOICES);
  });

  it('throttles rapid repeat cues per category while allowing distinct categories together', () => {
    const harness = createPlayerHarness();
    void harness.player.unlock();

    // Lethal step + trailing Game Over fire in the same tick; both must play.
    harness.player.play({ type: SoundEventType.STEP, wrapped: false });
    harness.player.play({ type: SoundEventType.GAME_OVER });
    expect(harness.ctx.oscillators).toHaveLength(3);
    expect(harness.ctx.bufferSources).toHaveLength(2);
    const [stepOsc, gameOverFirstOsc, gameOverSecondOsc] =
      harness.ctx.oscillators;
    expect(stepOsc?.startedAt).toBe(harness.ctx.currentTime);
    expect(gameOverFirstOsc?.startedAt).toBeCloseTo(
      harness.ctx.currentTime + 0.08,
      /* numDigits= */ 4,
    );
    expect(gameOverSecondOsc?.startedAt).toBeCloseTo(
      harness.ctx.currentTime + 0.19,
      /* numDigits= */ 4,
    );

    // Repeat STEP within its cooldown window is dropped.
    harness.advanceMs(CATEGORY_COOLDOWN_MS[SoundCategory.STEP] - 1);
    harness.player.play({ type: SoundEventType.STEP, wrapped: false });
    expect(harness.ctx.oscillators).toHaveLength(3);

    // Once cooldown elapses, STEP plays again.
    harness.ctx.triggerAllEnded();
    harness.advanceMs(1);
    harness.player.play({ type: SoundEventType.STEP, wrapped: false });
    expect(harness.ctx.oscillators).toHaveLength(4);

    // Backward clock jump does not permanently lock cooldowns.
    harness.ctx.triggerAllEnded();
    harness.setNowMs(500);
    harness.player.play({ type: SoundEventType.STEP, wrapped: false });
    expect(harness.ctx.oscillators).toHaveLength(5);
  });

  it('flushes active voices and suspends AudioContext on visibilitychange hidden', () => {
    const harness = createPlayerHarness();
    void harness.player.unlock();
    expect(harness.visibilityDocument.getListenerCount()).toBe(1);

    harness.visibilityDocument.setVisibility('visible');
    expect(harness.ctx.suspendCalls).toBe(0);

    // Voices scheduled right before backgrounding are stopped & disconnected
    // so they cannot replay minutes later on resume.
    harness.player.play({ type: SoundEventType.GAME_OVER });
    harness.visibilityDocument.setVisibility('hidden');
    expect(harness.ctx.suspendCalls).toBe(1);
    expect(harness.ctx.state).toBe(AudioContextLifecycleState.SUSPENDED);
    for (const osc of harness.ctx.oscillators) {
      expect(osc.stopCalls).toBe(2);
      expect(osc.disconnectCalls).toBe(1);
      expect(osc.onended).toBeNull();
    }
    for (const source of harness.ctx.bufferSources) {
      expect(source.stopCalls).toBe(2);
      expect(source.disconnectCalls).toBe(1);
      expect(source.onended).toBeNull();
    }

    // Returning to foreground resumes proactively so the first move plays SFX.
    harness.visibilityDocument.setVisibility('visible');
    expect(harness.ctx.state).toBe(AudioContextLifecycleState.RUNNING);

    // Start an in-flight sound before destroying.
    harness.player.play({ type: SoundEventType.STEP, wrapped: false });
    harness.player.destroy();
    harness.player.destroy();

    expect(harness.visibilityDocument.getListenerCount()).toBe(0);
    expect(harness.ctx.closeCalls).toBe(1);
    expect(harness.ctx.state).toBe(AudioContextLifecycleState.CLOSED);
    expect(harness.ctx.gains[0]?.disconnectCalls).toBe(1);
    expect(harness.ctx.compressors[0]?.disconnectCalls).toBe(1);
    expect(harness.ctx.oscillators[2]?.disconnectCalls).toBe(1);

    // Post-destroy calls are strict no-ops.
    harness.player.setEnabled(true);
    expect(harness.player.isEnabled()).toBe(false);
    void harness.player.unlock();
    harness.player.play({ type: SoundEventType.STEP, wrapped: false });
    expect(harness.createAudioContext).toHaveBeenCalledTimes(1);
  });

  it('suspends AudioContext when page hides while resume() is still pending', async () => {
    const harness = createPlayerHarness({
      contextOptions: {
        initialState: AudioContextLifecycleState.SUSPENDED,
        autoTransitionOnResume: false,
      },
    });
    const deferredResume = createDeferredVoid();
    spyOn(harness.ctx, 'resume').mockImplementationOnce(
      () => deferredResume.promise,
    );

    const unlockDone = harness.player.unlock();
    // Hide before resume() transitions state to running.
    harness.visibilityDocument.setVisibility('hidden');
    expect(harness.ctx.suspendCalls).toBe(1);

    // Even if the browser finishes pending resume() into running while hidden,
    // the resolution handler suspends again immediately.
    harness.ctx.state = AudioContextLifecycleState.RUNNING;
    deferredResume.resolve();
    await unlockDone;

    expect(harness.ctx.suspendCalls).toBe(2);
    expect<AudioContextStateLike>(harness.ctx.state).toBe(
      AudioContextLifecycleState.SUSPENDED,
    );
  });

  it('resumes a suspended unlocked context on visible while skipping muted/closed contexts and suppressing opportunistic resume errors', async () => {
    const harness = createPlayerHarness();
    void harness.player.unlock();
    harness.visibilityDocument.setVisibility('hidden');
    expect(harness.ctx.state).toBe(AudioContextLifecycleState.SUSPENDED);

    // Returning to visible resumes immediately so the first move plays audio.
    harness.visibilityDocument.setVisibility('visible');
    expect(harness.ctx.state).toBe(AudioContextLifecycleState.RUNNING);
    harness.player.play({ type: SoundEventType.STEP, wrapped: false });
    expect(harness.ctx.oscillators).toHaveLength(1);

    // Returning to visible while muted must not wake the AudioContext.
    harness.visibilityDocument.setVisibility('hidden');
    harness.player.setEnabled(false);
    const resumesBeforeVisible = harness.ctx.resumeCalls;
    harness.visibilityDocument.setVisibility('visible');
    expect(harness.ctx.resumeCalls).toBe(resumesBeforeVisible);
    expect(harness.ctx.state).toBe(AudioContextLifecycleState.SUSPENDED);

    // Returning to visible with a closed context must not create a new one.
    harness.player.setEnabled(true);
    harness.ctx.state = AudioContextLifecycleState.CLOSED;
    harness.visibilityDocument.setVisibility('visible');
    expect(harness.createAudioContext).toHaveBeenCalledTimes(1);

    // Opportunistic visibility resume rejection (e.g. strict iOS policy) must
    // not report a runtime error; the next user gesture unlock handles it.
    const strictHarness = createPlayerHarness();
    void strictHarness.player.unlock();
    strictHarness.visibilityDocument.setVisibility('hidden');
    spyOn(strictHarness.ctx, 'resume').mockImplementationOnce(() =>
      Promise.reject(new Error('gesture required')),
    );
    strictHarness.visibilityDocument.setVisibility('visible');
    await Promise.resolve();
    expect(strictHarness.onError).not.toHaveBeenCalled();
  });

  it('recreates the audio graph on unlock() after an external AudioContext close', () => {
    const firstCtx = new FakeAudioContext();
    const secondCtx = new FakeAudioContext();
    const visibilityDocument = new FakeVisibilityDocument();
    const contexts = [firstCtx, secondCtx];
    const createAudioContext = mock(() => contexts.shift() ?? null);
    const onError = mock(() => undefined);

    const player = createWebAudioSoundPlayer({
      createAudioContext,
      visibilityDocument,
      onError,
    });

    void player.unlock();
    expect(createAudioContext).toHaveBeenCalledTimes(1);
    player.play({ type: SoundEventType.STEP, wrapped: false });
    expect(firstCtx.oscillators).toHaveLength(1);

    // Simulate OS reclaiming the background AudioContext externally.
    firstCtx.state = AudioContextLifecycleState.CLOSED;
    void player.unlock();

    expect(createAudioContext).toHaveBeenCalledTimes(2);
    expect(firstCtx.gains[0]?.disconnectCalls).toBe(1);
    expect(firstCtx.compressors[0]?.disconnectCalls).toBe(1);
    expect(firstCtx.oscillators[0]?.disconnectCalls).toBe(1);
    expect(visibilityDocument.getListenerCount()).toBe(1);

    player.play({ type: SoundEventType.BLOCKED });
    expect(secondCtx.oscillators).toHaveLength(1);
    expect(onError).not.toHaveBeenCalled();
  });

  it('isolates pendingToggleOn and late rejections across externally closed graph replacement', async () => {
    const firstCtx = new FakeAudioContext({
      initialState: AudioContextLifecycleState.SUSPENDED,
      autoTransitionOnResume: false,
    });
    const secondCtx = new FakeAudioContext({
      initialState: AudioContextLifecycleState.SUSPENDED,
      autoTransitionOnResume: false,
    });
    const thirdCtx = new FakeAudioContext({
      initialState: AudioContextLifecycleState.SUSPENDED,
      autoTransitionOnResume: false,
    });
    const firstResume = createDeferredVoid();
    const secondResume = createDeferredVoid();
    const thirdResume = createDeferredVoid();
    spyOn(firstCtx, 'resume').mockImplementationOnce(() => firstResume.promise);
    spyOn(secondCtx, 'resume').mockImplementationOnce(
      () => secondResume.promise,
    );
    spyOn(thirdCtx, 'resume').mockImplementationOnce(() => thirdResume.promise);

    const contexts = [firstCtx, secondCtx, thirdCtx];
    const onError = mock(() => undefined);
    const player = createWebAudioSoundPlayer({
      createAudioContext: () => contexts.shift() ?? null,
      onError,
    });

    // Queue TOGGLE_ON on graph1, then close graph1 externally before resume settles.
    const firstUnlock = player.unlock();
    player.play({ type: SoundEventType.TOGGLE_ON });
    firstCtx.state = AudioContextLifecycleState.CLOSED;

    // Replacing with graph2 must clear graph1's stale TOGGLE_ON and ignore
    // graph1's late resume rejection.
    const secondUnlock = player.unlock();
    firstResume.reject(new Error('stale graph1 resume'));
    await firstUnlock;
    secondCtx.state = AudioContextLifecycleState.RUNNING;
    secondResume.resolve();
    await secondUnlock;

    expect(secondCtx.oscillators).toHaveLength(0);
    expect(onError).not.toHaveBeenCalled();

    // Conversely, a stale resolution from an old graph must not wipe a newer
    // graph's fresh pendingToggleOn.
    secondCtx.state = AudioContextLifecycleState.INTERRUPTED;
    const staleSecondResume = createDeferredVoid();
    spyOn(secondCtx, 'resume').mockImplementationOnce(
      () => staleSecondResume.promise,
    );
    const staleSecondUnlock = player.unlock();
    secondCtx.state = AudioContextLifecycleState.CLOSED;

    const thirdUnlock = player.unlock();
    player.play({ type: SoundEventType.TOGGLE_ON });
    staleSecondResume.resolve();
    await staleSecondUnlock;

    thirdCtx.state = AudioContextLifecycleState.RUNNING;
    thirdResume.resolve();
    await thirdUnlock;

    expect(thirdCtx.oscillators).toHaveLength(1);
    expect(thirdCtx.bufferSources).toHaveLength(1);
    expect(onError).not.toHaveBeenCalled();
  });

  it('suppresses late resume() and suspend() rejections after destroy() while reporting close() errors', async () => {
    const harness = createPlayerHarness({
      contextOptions: {
        initialState: AudioContextLifecycleState.SUSPENDED,
        autoTransitionOnResume: false,
      },
    });
    const pendingResume = createDeferredVoid();
    const pendingSuspend = createDeferredVoid();
    const closeErr = new Error('close failed');
    spyOn(harness.ctx, 'resume').mockImplementationOnce(
      () => pendingResume.promise,
    );
    spyOn(harness.ctx, 'suspend').mockImplementationOnce(
      () => pendingSuspend.promise,
    );
    spyOn(harness.ctx, 'close').mockImplementationOnce(() =>
      Promise.reject(closeErr),
    );

    const unlockDone = harness.player.unlock();
    harness.visibilityDocument.setVisibility('hidden');
    harness.player.destroy();

    pendingResume.reject(new Error('stale resume error'));
    pendingSuspend.reject(new Error('stale suspend error'));
    await unlockDone;
    await Promise.resolve();

    expect(harness.onError).toHaveBeenCalledTimes(1);
    expect(harness.onError).toHaveBeenCalledWith(closeErr);
  });

  it('fails silently when AudioContext is absent or throws, forwarding runtime errors to onError', () => {
    const absentOnError = mock(() => undefined);
    const absentFactory = mock(() => null);
    const absentPlayer = createWebAudioSoundPlayer({
      createAudioContext: absentFactory,
      onError: absentOnError,
    });

    expect(() => void absentPlayer.unlock()).not.toThrow();
    expect(() => void absentPlayer.unlock()).not.toThrow();
    expect(() =>
      absentPlayer.play({ type: SoundEventType.STEP, wrapped: false }),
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

    expect(() => void throwingPlayer.unlock()).not.toThrow();
    expect(() => void throwingPlayer.unlock()).not.toThrow();
    expect(throwingFactory).toHaveBeenCalledTimes(1);
    expect(throwingOnError).toHaveBeenCalledWith(ctorError);
  });

  it('tolerates a read-only or null audioSession without reporting errors', () => {
    const readOnlySession: AudioSessionLike = {
      get type(): string {
        return 'auto';
      },
      set type(_value: string) {
        throw new TypeError('read-only');
      },
    };
    const readOnlyHarness = createPlayerHarness({
      audioSession: readOnlySession,
    });
    expect(() => void readOnlyHarness.player.unlock()).not.toThrow();
    expect(readOnlyHarness.onError).not.toHaveBeenCalled();

    const nullSessionHarness = createPlayerHarness({ audioSession: null });
    expect(nullSessionHarness.audioSession).toBeNull();
    expect(() => void nullSessionHarness.player.unlock()).not.toThrow();
    expect(nullSessionHarness.onError).not.toHaveBeenCalled();
  });

  it('forwards rejected resume() errors to onError without throwing', async () => {
    const harness = createPlayerHarness();
    void harness.player.unlock();
    harness.ctx.state = AudioContextLifecycleState.INTERRUPTED;
    const resumeError = new Error('resume denied');
    spyOn(harness.ctx, 'resume').mockImplementationOnce(() =>
      Promise.reject(resumeError),
    );

    await harness.player.unlock();

    expect(harness.onError).toHaveBeenCalledWith(resumeError);
  });

  it('disconnects nodes once and releases the voice slot when start() throws', () => {
    const harness = createPlayerHarness();
    void harness.player.unlock();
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
    expect(harness.ctx.oscillators[0]?.disconnectCalls).toBe(1);
    expect(harness.ctx.oscillators[0]?.onended).toBeNull();

    // Once the surviving noise layer ends, all 8 voice slots are free so 4
    // full STEP cues (8 voices) fit without evicting any voice.
    harness.ctx.bufferSources[0]?.triggerEnded();
    for (let i = 0; i < 4; i += 1) {
      harness.advanceMs(100);
      harness.player.play({ type: SoundEventType.STEP, wrapped: false });
    }
    expect(harness.ctx.oscillators).toHaveLength(5);
    expect(harness.ctx.bufferSources).toHaveLength(5);
    for (const osc of harness.ctx.oscillators.slice(/* start= */ 1)) {
      expect(osc.disconnectCalls).toBe(0);
    }
    for (const source of harness.ctx.bufferSources.slice(/* start= */ 1)) {
      expect(source.disconnectCalls).toBe(0);
    }
  });

  it('cleans up, avoids storing graph, and reports close errors if setup throws', async () => {
    const ctx = new FakeAudioContext();
    const listenerError = new Error('listener blocked');
    const closeError = new Error('rollback close failed');
    const visibilityDocument = new FakeVisibilityDocument();
    spyOn(visibilityDocument, 'addEventListener').mockImplementationOnce(() => {
      throw listenerError;
    });
    spyOn(ctx, 'close').mockImplementationOnce(() =>
      Promise.reject(closeError),
    );
    const onError = mock(() => undefined);
    const player = createWebAudioSoundPlayer({
      createAudioContext: () => ctx,
      visibilityDocument,
      onError,
    });

    await player.unlock();
    expect(ctx.gains[0]?.disconnectCalls).toBe(1);
    expect(ctx.compressors[0]?.disconnectCalls).toBe(1);
    expect(ctx.closeCalls).toBe(0);
    expect(onError).toHaveBeenCalledWith(listenerError);
    expect(onError).toHaveBeenCalledWith(closeError);

    // Graph must not remain stored: later setEnabled/play must not touch torn-down nodes.
    const gainCallsBefore = ctx.gains[0]?.gain.calls.length ?? 0;
    player.setEnabled(false);
    player.play({ type: SoundEventType.STEP, wrapped: false });
    expect(ctx.gains[0]?.gain.calls.length).toBe(gainCallsBefore);
    expect(ctx.oscillators).toHaveLength(0);
  });
});
