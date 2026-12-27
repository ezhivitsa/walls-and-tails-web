/**
 * Zero-asset Web Audio API stationery SFX player (`src/audio/webAudioSoundPlayer.ts`).
 *
 * Manages lazy singleton `AudioContext` creation on synchronous user gestures,
 * iOS Safari `'interrupted'` / `'suspended'` recovery, `audioSession = 'ambient'`,
 * master gain + limiter routing, voice capping, per-category cooldowns, safe
 * `>= 0.0001` gain ramps, `onended` node cleanup, `visibilitychange` suspend,
 * and `destroy()` teardown.
 */
import {
  buildSoundRecipe,
  fillStationeryNoiseBuffer,
  FilterType,
  MAX_ACTIVE_VOICES,
  MIN_RAMP_GAIN,
  NOISE_BUFFER_DURATION_SEC,
  type NoiseVoiceRecipe,
  OscillatorWaveform,
  SoundVoiceKind,
  type SoundVoiceRecipe,
  type ToneVoiceRecipe,
  VOICE_STOP_PAD_SEC,
  type VoiceFilterSpec,
} from './soundRecipes';
import {
  type AudioBufferLike,
  AudioContextLifecycleState,
  type AudioContextLike,
  type AudioEndedHandler,
  type AudioNodeLike,
  type AudioParamLike,
  type AudioSessionLike,
  type BiquadFilterNodeLike,
  type DynamicsCompressorNodeLike,
  type GainNodeLike,
  type SoundCategory,
  type SoundEvent,
  type SoundPlayer,
  type VisibilityDocumentLike,
  type WebAudioSoundPlayerOptions,
} from './types';

const AUDIO_SESSION_AMBIENT = 'ambient';
const VISIBILITY_EVENT = 'visibilitychange';
const VISIBILITY_HIDDEN = 'hidden';

interface AudioGraph<TBuffer extends AudioBufferLike> {
  readonly ctx: AudioContextLike<TBuffer>;
  readonly masterGain: GainNodeLike;
  readonly compressor: DynamicsCompressorNodeLike;
  readonly noiseBuffer: TBuffer;
}

interface VoiceTiming {
  readonly startTime: number;
  readonly attackEnd: number;
  readonly endTime: number;
  readonly stopTime: number;
}

/** Maps a recipe `FilterType` enum to its WebIDL `BiquadFilterType`. */
function toDomFilterType(type: FilterType): BiquadFilterType {
  switch (type) {
    case FilterType.LOWPASS:
      return 'lowpass';
    case FilterType.BANDPASS:
      return 'bandpass';
    case FilterType.HIGHPASS:
      return 'highpass';
  }
}

/** Maps a recipe `OscillatorWaveform` enum to its WebIDL `OscillatorType`. */
function toDomOscillatorType(waveform: OscillatorWaveform): OscillatorType {
  switch (waveform) {
    case OscillatorWaveform.SINE:
      return 'sine';
    case OscillatorWaveform.TRIANGLE:
      return 'triangle';
  }
}

/** Disconnects every Web Audio node in `nodes`, ignoring teardown errors. */
function disconnectAll(nodes: readonly AudioNodeLike[]): void {
  for (const node of nodes) {
    try {
      node.disconnect();
    } catch {
      // Best-effort node teardown.
    }
  }
}

/** Schedules a smooth attack and safe `>= 0.0001` exponential decay envelope. */
function scheduleGainEnvelope(
  gainParam: AudioParamLike,
  peakGain: number,
  timing: VoiceTiming,
): void {
  const safePeak = Math.max(MIN_RAMP_GAIN, peakGain);
  gainParam.setValueAtTime(MIN_RAMP_GAIN, timing.startTime);
  gainParam.linearRampToValueAtTime(safePeak, timing.attackEnd);
  gainParam.exponentialRampToValueAtTime(MIN_RAMP_GAIN, timing.endTime);
}

/** Schedules a static or exponentially swept positive frequency curve. */
function scheduleFrequencyCurve(
  freqParam: AudioParamLike,
  spec: { readonly startFreqHz: number; readonly endFreqHz: number },
  timing: VoiceTiming,
): void {
  const startHz = Math.max(1, spec.startFreqHz);
  const endHz = Math.max(1, spec.endFreqHz);
  freqParam.setValueAtTime(startHz, timing.startTime);
  if (startHz !== endHz) {
    freqParam.exponentialRampToValueAtTime(endHz, timing.endTime);
  }
}

/** Builds and configures a `BiquadFilterNode` for one voice layer. */
function createConfiguredFilter<TBuffer extends AudioBufferLike>(
  ctx: AudioContextLike<TBuffer>,
  spec: VoiceFilterSpec,
  timing: VoiceTiming,
): BiquadFilterNodeLike {
  const filter = ctx.createBiquadFilter();
  filter.type = toDomFilterType(spec.type);
  filter.Q.setValueAtTime(spec.q, timing.startTime);
  scheduleFrequencyCurve(filter.frequency, spec, timing);
  return filter;
}

/** Configures protective limiter parameters on the master compressor node. */
function configureMasterCompressor(
  compressor: DynamicsCompressorNodeLike,
  now: number,
): void {
  compressor.threshold.setValueAtTime(-10, now);
  compressor.knee.setValueAtTime(12, now);
  compressor.ratio.setValueAtTime(6, now);
  compressor.attack.setValueAtTime(0.003, now);
  compressor.release.setValueAtTime(0.08, now);
}

/** Pre-synthesizes a 1-second mono pink/brown stationery noise buffer. */
function createNoiseBuffer<TBuffer extends AudioBufferLike>(
  ctx: AudioContextLike<TBuffer>,
): TBuffer {
  const sampleRate =
    Number.isFinite(ctx.sampleRate) && ctx.sampleRate > 0
      ? ctx.sampleRate
      : 44100;
  const frameCount = Math.max(
    1,
    Math.round(sampleRate * NOISE_BUFFER_DURATION_SEC),
  );
  const buffer = ctx.createBuffer(
    /* numberOfChannels= */ 1,
    frameCount,
    sampleRate,
  );
  fillStationeryNoiseBuffer(buffer.getChannelData(/* channel= */ 0));
  return buffer;
}

/** Computes safe positive start, attack, decay, and stop timestamps. */
function computeVoiceTiming(
  now: number,
  voice: {
    readonly delaySec: number;
    readonly attackSec: number;
    readonly durationSec: number;
  },
): VoiceTiming {
  const startTime = now + Math.max(0, voice.delaySec);
  const duration = Math.max(0.005, voice.durationSec);
  const attack = Math.min(Math.max(0.001, voice.attackSec), duration * 0.5);
  const endTime = startTime + duration;
  return {
    startTime,
    attackEnd: startTime + attack,
    endTime,
    stopTime: endTime + VOICE_STOP_PAD_SEC,
  };
}

/** Invokes a Promise-returning AudioContext lifecycle method safely. */
function invokeLifecycleMethod(
  action: () => Promise<void>,
  onError: (error: unknown) => void,
): void {
  try {
    void Promise.resolve(action()).catch(onError);
  } catch (error: unknown) {
    onError(error);
  }
}

/**
 * Procedural Web Audio stationery SFX player with synchronous gesture unlock,
 * iOS Safari lifecycle hardening, master limiter, and automatic node cleanup.
 */
export class WebAudioSoundPlayer<
  TBuffer extends AudioBufferLike = AudioBufferLike,
> implements SoundPlayer {
  private readonly createAudioContext: () => AudioContextLike<TBuffer> | null;
  private readonly audioSession: AudioSessionLike | null;
  private readonly visibilityDocument: VisibilityDocumentLike | null;
  private readonly nowMs: () => number;
  private readonly onError?: (error: unknown) => void;
  private readonly lastPlayedByCategory = new Map<SoundCategory, number>();
  private readonly activeVoiceCleanups = new Set<() => void>();
  private readonly handleVisibilityChange: () => void;
  private graph: AudioGraph<TBuffer> | null = null;
  private enabled: boolean;
  private audioUnavailable = false;
  private audioSessionConfigured = false;
  private visibilityAttached = false;
  private destroyed = false;

  /** Creates a lazily initialized Web Audio sound player. */
  constructor(options: WebAudioSoundPlayerOptions<TBuffer>) {
    this.enabled = options.initialEnabled ?? true;
    this.createAudioContext = options.createAudioContext;
    this.audioSession = options.audioSession ?? null;
    this.visibilityDocument = options.visibilityDocument ?? null;
    this.nowMs = options.nowMs ?? (() => Date.now());
    this.onError = options.onError;
    this.handleVisibilityChange = () => {
      this.suspendIfHidden();
    };
  }

  /**
   * Lazily allocates the singleton `AudioContext` on first gesture while sound
   * is enabled and re-attempts `resume()` whenever `state` is neither
   * `'running'` nor `'closed'` (covering `'suspended'` and iOS `'interrupted'`).
   */
  unlock(): void {
    if (this.destroyed || !this.enabled || this.audioUnavailable) {
      return;
    }
    this.configureAudioSession();
    const graph = this.ensureGraph();
    if (!graph) {
      return;
    }
    const { state } = graph.ctx;
    if (
      state !== AudioContextLifecycleState.RUNNING &&
      state !== AudioContextLifecycleState.CLOSED
    ) {
      invokeLifecycleMethod(
        () => graph.ctx.resume(),
        (error) => this.reportError(error),
      );
    }
  }

  /** Toggles playback and immediately updates `masterGain` for in-flight cues. */
  setEnabled(enabled: boolean): void {
    if (this.destroyed) {
      return;
    }
    this.enabled = enabled;
    const graph = this.graph;
    if (!graph || graph.ctx.state === AudioContextLifecycleState.CLOSED) {
      return;
    }
    try {
      const now = graph.ctx.currentTime;
      const gainValue = enabled ? 1 : 0;
      graph.masterGain.gain.cancelScheduledValues(now);
      graph.masterGain.gain.setValueAtTime(gainValue, now);
      graph.masterGain.gain.value = gainValue;
    } catch (error: unknown) {
      this.reportError(error);
    }
  }

  /** Reports whether sound output is currently enabled. */
  isEnabled(): boolean {
    return this.enabled;
  }

  /** Synthesizes `event` when enabled, running, off cooldown, and under voice cap. */
  play(event: SoundEvent): void {
    if (this.destroyed || !this.enabled || !this.graph) {
      return;
    }
    if (this.graph.ctx.state !== AudioContextLifecycleState.RUNNING) {
      return;
    }
    const recipe = buildSoundRecipe(event);
    const nowMs = this.nowMs();
    if (this.isOnCooldown(recipe.category, recipe.cooldownMs, nowMs)) {
      return;
    }
    const scheduled = this.scheduleRecipeVoices(this.graph, recipe.voices);
    if (scheduled > 0) {
      this.lastPlayedByCategory.set(recipe.category, nowMs);
    }
  }

  /** Detaches listeners, disconnects nodes, closes `AudioContext`, and stops playback. */
  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.enabled = false;
    this.detachVisibilityListener();
    this.cleanupAllActiveVoices();
    this.lastPlayedByCategory.clear();

    const graph = this.graph;
    this.graph = null;
    if (!graph) {
      return;
    }
    disconnectAll([graph.masterGain, graph.compressor]);
    if (graph.ctx.state !== AudioContextLifecycleState.CLOSED) {
      invokeLifecycleMethod(
        () => graph.ctx.close(),
        (error) => this.reportError(error),
      );
    }
  }

  /** Sets `navigator.audioSession.type = 'ambient'` best-effort once per session. */
  private configureAudioSession(): void {
    if (this.audioSessionConfigured || !this.audioSession) {
      return;
    }
    this.audioSessionConfigured = true;
    try {
      this.audioSession.type = AUDIO_SESSION_AMBIENT;
    } catch {
      // Ignore browsers where audioSession.type is read-only or unsupported.
    }
  }

  /** Lazily constructs the singleton audio graph and attaches visibility suspend. */
  private ensureGraph(): AudioGraph<TBuffer> | null {
    if (this.graph) {
      return this.graph;
    }
    let ctx: AudioContextLike<TBuffer> | null = null;
    try {
      ctx = this.createAudioContext();
    } catch (error: unknown) {
      this.audioUnavailable = true;
      this.reportError(error);
      return null;
    }
    if (!ctx) {
      this.audioUnavailable = true;
      return null;
    }
    return this.initializeGraph(ctx);
  }

  /** Builds `masterGain -> compressor -> destination` and the noise buffer. */
  private initializeGraph(
    ctx: AudioContextLike<TBuffer>,
  ): AudioGraph<TBuffer> | null {
    const createdNodes: AudioNodeLike[] = [];
    try {
      const now = ctx.currentTime;
      const masterGain = ctx.createGain();
      createdNodes.push(masterGain);
      const initialGain = this.enabled ? 1 : 0;
      masterGain.gain.setValueAtTime(initialGain, now);
      masterGain.gain.value = initialGain;

      const compressor = ctx.createDynamicsCompressor();
      createdNodes.push(compressor);
      configureMasterCompressor(compressor, now);

      masterGain.connect(compressor);
      compressor.connect(ctx.destination);
      const noiseBuffer = createNoiseBuffer(ctx);

      this.graph = { ctx, masterGain, compressor, noiseBuffer };
      this.attachVisibilityListener();
      return this.graph;
    } catch (error: unknown) {
      disconnectAll(createdNodes);
      this.audioUnavailable = true;
      if (ctx.state !== AudioContextLifecycleState.CLOSED) {
        invokeLifecycleMethod(
          () => ctx.close(),
          () => undefined,
        );
      }
      this.reportError(error);
      return null;
    }
  }

  /** Attaches the `visibilitychange` suspend listener once per player instance. */
  private attachVisibilityListener(): void {
    if (this.visibilityAttached || !this.visibilityDocument) {
      return;
    }
    this.visibilityDocument.addEventListener(
      VISIBILITY_EVENT,
      this.handleVisibilityChange,
    );
    this.visibilityAttached = true;
  }

  /** Removes the `visibilitychange` listener if currently attached. */
  private detachVisibilityListener(): void {
    if (!this.visibilityAttached || !this.visibilityDocument) {
      return;
    }
    this.visibilityDocument.removeEventListener(
      VISIBILITY_EVENT,
      this.handleVisibilityChange,
    );
    this.visibilityAttached = false;
  }

  /** Suspends the active `AudioContext` when the page enters the background. */
  private suspendIfHidden(): void {
    if (
      this.destroyed ||
      !this.graph ||
      this.visibilityDocument?.visibilityState !== VISIBILITY_HIDDEN
    ) {
      return;
    }
    if (this.graph.ctx.state !== AudioContextLifecycleState.RUNNING) {
      return;
    }
    const { ctx } = this.graph;
    invokeLifecycleMethod(
      () => ctx.suspend(),
      (error) => this.reportError(error),
    );
  }

  /** Reports whether `category` was played within its cooldown window. */
  private isOnCooldown(
    category: SoundCategory,
    cooldownMs: number,
    nowMs: number,
  ): boolean {
    const lastMs = this.lastPlayedByCategory.get(category);
    return (
      lastMs !== undefined && nowMs >= lastMs && nowMs - lastMs < cooldownMs
    );
  }

  /** Schedules up to the remaining voice cap and returns how many started. */
  private scheduleRecipeVoices(
    graph: AudioGraph<TBuffer>,
    voices: readonly SoundVoiceRecipe[],
  ): number {
    const now = graph.ctx.currentTime;
    let started = 0;
    for (const voice of voices) {
      if (this.activeVoiceCleanups.size >= MAX_ACTIVE_VOICES) {
        break;
      }
      if (this.scheduleSingleVoice(graph, voice, now)) {
        started += 1;
      }
    }
    return started;
  }

  /** Schedules one tone or noise voice, returning true if playback started. */
  private scheduleSingleVoice(
    graph: AudioGraph<TBuffer>,
    voice: SoundVoiceRecipe,
    now: number,
  ): boolean {
    const timing = computeVoiceTiming(now, voice);
    if (voice.kind === SoundVoiceKind.TONE) {
      return this.scheduleToneVoice(graph, voice, timing);
    }
    return this.scheduleNoiseVoice(graph, voice, timing);
  }

  /** Connects an optional filter chain into `gain -> masterGain`. */
  private connectVoiceOutput(
    source: AudioNodeLike,
    gain: GainNodeLike,
    filter: BiquadFilterNodeLike | null,
  ): void {
    if (filter) {
      source.connect(filter);
      filter.connect(gain);
    } else {
      source.connect(gain);
    }
    if (this.graph) {
      gain.connect(this.graph.masterGain);
    }
  }

  /** Schedules a damped acoustic oscillator voice with automatic cleanup. */
  private scheduleToneVoice(
    graph: AudioGraph<TBuffer>,
    voice: ToneVoiceRecipe,
    timing: VoiceTiming,
  ): boolean {
    const nodes: AudioNodeLike[] = [];
    try {
      const osc = graph.ctx.createOscillator();
      const gain = graph.ctx.createGain();
      const filter = voice.filter
        ? createConfiguredFilter(graph.ctx, voice.filter, timing)
        : null;
      nodes.push(osc, gain);
      if (filter) {
        nodes.push(filter);
      }
      osc.type = toDomOscillatorType(voice.waveform);
      scheduleFrequencyCurve(osc.frequency, voice, timing);
      scheduleGainEnvelope(gain.gain, voice.peakGain, timing);
      this.connectVoiceOutput(osc, gain, filter);

      return this.startTrackedSource(osc, nodes, () => {
        osc.start(timing.startTime);
        osc.stop(timing.stopTime);
      });
    } catch (error: unknown) {
      disconnectAll(nodes);
      this.reportError(error);
      return false;
    }
  }

  /** Computes a normalized `[0, NOISE_BUFFER_DURATION_SEC)` noise offset. */
  private normalizeNoiseOffset(rawOffset: number): number {
    return (
      ((rawOffset % NOISE_BUFFER_DURATION_SEC) + NOISE_BUFFER_DURATION_SEC) %
      NOISE_BUFFER_DURATION_SEC
    );
  }

  /** Schedules a filtered pink/brown noise burst from the session buffer. */
  private scheduleNoiseVoice(
    graph: AudioGraph<TBuffer>,
    voice: NoiseVoiceRecipe,
    timing: VoiceTiming,
  ): boolean {
    const nodes: AudioNodeLike[] = [];
    try {
      const source = graph.ctx.createBufferSource();
      const filter = createConfiguredFilter(graph.ctx, voice.filter, timing);
      const gain = graph.ctx.createGain();
      nodes.push(source, filter, gain);

      source.buffer = graph.noiseBuffer;
      source.loop = true;
      source.playbackRate.setValueAtTime(voice.playbackRate, timing.startTime);
      scheduleGainEnvelope(gain.gain, voice.peakGain, timing);
      this.connectVoiceOutput(source, gain, filter);

      const offset = this.normalizeNoiseOffset(voice.bufferOffsetSec);
      return this.startTrackedSource(source, nodes, () => {
        source.start(timing.startTime, offset);
        source.stop(timing.stopTime);
      });
    } catch (error: unknown) {
      disconnectAll(nodes);
      this.reportError(error);
      return false;
    }
  }

  /** Registers `onended` cleanup and runs `startAndStop`, cleaning up on throw. */
  private startTrackedSource(
    source: { onended: AudioEndedHandler | null },
    nodes: readonly AudioNodeLike[],
    startAndStop: () => void,
  ): boolean {
    const cleanup = this.registerVoiceCleanup(source, nodes);
    try {
      startAndStop();
      return true;
    } catch (error: unknown) {
      cleanup();
      throw error;
    }
  }

  /** Registers an idempotent `onended` cleanup callback for one active voice. */
  private registerVoiceCleanup(
    source: { onended: AudioEndedHandler | null },
    nodes: readonly AudioNodeLike[],
  ): () => void {
    let cleaned = false;
    const cleanup = (): void => {
      if (cleaned) {
        return;
      }
      cleaned = true;
      source.onended = null;
      this.activeVoiceCleanups.delete(cleanup);
      disconnectAll(nodes);
    };
    this.activeVoiceCleanups.add(cleanup);
    source.onended = cleanup;
    return cleanup;
  }

  /** Runs all pending voice cleanups during player teardown. */
  private cleanupAllActiveVoices(): void {
    for (const cleanup of [...this.activeVoiceCleanups]) {
      cleanup();
    }
    this.activeVoiceCleanups.clear();
  }

  /** Forwards unexpected runtime errors to the optional `onError` callback. */
  private reportError(error: unknown): void {
    this.onError?.(error);
  }
}

/** Creates a `SoundPlayer` backed by the procedural Web Audio synthesizer. */
export function createWebAudioSoundPlayer<
  TBuffer extends AudioBufferLike = AudioBufferLike,
>(options: WebAudioSoundPlayerOptions<TBuffer>): SoundPlayer {
  return new WebAudioSoundPlayer(options);
}
