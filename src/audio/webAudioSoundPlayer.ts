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
  SoundEventType,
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

interface ResumeFailure<TBuffer extends AudioBufferLike> {
  readonly token: number;
  readonly graph: AudioGraph<TBuffer>;
  readonly error: unknown;
  readonly reportErrors: boolean;
}

interface VoiceTiming {
  readonly startTime: number;
  readonly attackEnd: number;
  readonly endTime: number;
  readonly stopTime: number;
}

interface TrackedAudioSource {
  onended: AudioEndedHandler | null;
  stop(when?: number): void;
}

type VoiceCleanup = (stopSource?: boolean) => void;

/** Maps a recipe `FilterType` enum to its WebIDL `BiquadFilterType`. */
function toDomFilterType(type: FilterType): BiquadFilterType {
  switch (type) {
    case FilterType.LOWPASS:
      return 'lowpass';
    case FilterType.BANDPASS:
      return 'bandpass';
    default: {
      const unexpected: never = type;
      throw new RangeError(`Unexpected filter type: ${String(unexpected)}`);
    }
  }
}

/** Maps a recipe `OscillatorWaveform` enum to its WebIDL `OscillatorType`. */
function toDomOscillatorType(waveform: OscillatorWaveform): OscillatorType {
  switch (waveform) {
    case OscillatorWaveform.SINE:
      return 'sine';
    case OscillatorWaveform.TRIANGLE:
      return 'triangle';
    default: {
      const unexpected: never = waveform;
      throw new RangeError(`Unexpected waveform: ${String(unexpected)}`);
    }
  }
}

/** Connects a sequential chain of Web Audio nodes from source to output. */
function connectChain(nodes: readonly AudioNodeLike[]): void {
  for (let i = 0; i < nodes.length - 1; i += 1) {
    const current = nodes[i];
    const next = nodes[i + 1];
    if (current && next) {
      current.connect(next);
    }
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
  private readonly activeVoiceCleanups = new Set<VoiceCleanup>();
  private readonly handleVisibilityChange: () => void;
  private graph: AudioGraph<TBuffer> | null = null;
  private enabled: boolean;
  private audioUnavailable = false;
  private audioSessionConfigured = false;
  private visibilityAttached = false;
  private destroyed = false;
  private resumeToken = 0;
  private pendingResumeToken: number | null = null;
  private pendingToggleOn = false;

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
      this.resumeIfVisible();
    };
  }

  /**
   * Lazily allocates the singleton `AudioContext` on first gesture while sound
   * is enabled and re-attempts `resume()` whenever `state` is neither
   * `'running'` nor `'closed'` (covering `'suspended'` and iOS `'interrupted'`).
   * Returns a never-rejecting promise that settles once `resume()` finishes.
   */
  unlock(): Promise<void> {
    if (this.destroyed || !this.enabled || this.audioUnavailable) {
      return Promise.resolve();
    }
    this.configureAudioSession();
    const graph = this.ensureGraph();
    if (!graph) {
      return Promise.resolve();
    }
    const { state } = graph.ctx;
    if (
      state !== AudioContextLifecycleState.RUNNING &&
      state !== AudioContextLifecycleState.CLOSED
    ) {
      return this.resumeGraph(graph);
    }
    return Promise.resolve();
  }

  /** Toggles playback, updates `masterGain`, and flushes voices when muting. */
  setEnabled(enabled: boolean): void {
    if (this.destroyed) {
      return;
    }
    this.enabled = enabled;
    if (!enabled) {
      this.pendingToggleOn = false;
    }
    const graph = this.graph;
    if (graph && graph.ctx.state !== AudioContextLifecycleState.CLOSED) {
      this.applyMasterGain(graph, enabled ? 1 : 0);
    }
    if (!enabled) {
      this.cleanupAllActiveVoices();
    }
  }

  /** Reports whether sound output is currently enabled. */
  isEnabled(): boolean {
    return this.enabled;
  }

  /** Synthesizes `event` when enabled, running, off cooldown, and under cap. */
  play(event: SoundEvent): void {
    if (this.destroyed || !this.enabled || !this.graph) {
      return;
    }
    if (this.graph.ctx.state !== AudioContextLifecycleState.RUNNING) {
      if (
        event.type === SoundEventType.TOGGLE_ON &&
        this.pendingResumeToken !== null
      ) {
        this.pendingToggleOn = true;
      }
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
    this.pendingToggleOn = false;
    this.pendingResumeToken = null;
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

  /** Updates `masterGain` immediately, isolating any AudioParam error. */
  private applyMasterGain(graph: AudioGraph<TBuffer>, gainValue: number): void {
    try {
      const now = graph.ctx.currentTime;
      graph.masterGain.gain.cancelScheduledValues(now);
      graph.masterGain.gain.setValueAtTime(gainValue, now);
      graph.masterGain.gain.value = gainValue;
    } catch (error: unknown) {
      this.reportError(error);
    }
  }

  /** Invokes `ctx.resume()` synchronously and returns a never-rejecting promise. */
  private resumeGraph(
    graph: AudioGraph<TBuffer>,
    reportErrors = true,
  ): Promise<void> {
    const token = ++this.resumeToken;
    this.pendingResumeToken = token;
    let resumePromise: Promise<void>;
    try {
      resumePromise = Promise.resolve(graph.ctx.resume());
    } catch (error: unknown) {
      this.handleResumeFailure({ token, graph, error, reportErrors });
      return Promise.resolve();
    }
    return resumePromise.then(
      () => {
        this.handleResumeSuccess(token, graph);
      },
      (error: unknown) => {
        this.handleResumeFailure({ token, graph, error, reportErrors });
      },
    );
  }

  /** Handles a resolved `ctx.resume()`, suspending if hidden or flushing tick. */
  private handleResumeSuccess(token: number, graph: AudioGraph<TBuffer>): void {
    if (this.pendingResumeToken === token) {
      this.pendingResumeToken = null;
    }
    if (this.destroyed || this.graph !== graph) {
      return;
    }
    if (this.isPageHidden()) {
      this.pendingToggleOn = false;
      if (graph.ctx.state === AudioContextLifecycleState.RUNNING) {
        this.suspendIfHidden();
      }
      return;
    }
    this.flushPendingToggleOn(graph);
  }

  /** Plays a single deferred `TOGGLE_ON` tick if resume reached `'running'`. */
  private flushPendingToggleOn(graph: AudioGraph<TBuffer>): void {
    if (!this.pendingToggleOn) {
      return;
    }
    if (
      this.enabled &&
      graph.ctx.state === AudioContextLifecycleState.RUNNING
    ) {
      this.pendingToggleOn = false;
      this.play({ type: SoundEventType.TOGGLE_ON });
      return;
    }
    if (this.pendingResumeToken === null) {
      this.pendingToggleOn = false;
    }
  }

  /** Handles a failed `ctx.resume()`, ignoring stale or post-destroy graphs. */
  private handleResumeFailure(failure: ResumeFailure<TBuffer>): void {
    if (this.pendingResumeToken === failure.token) {
      this.pendingResumeToken = null;
      this.pendingToggleOn = false;
    }
    if (failure.reportErrors) {
      this.reportIfCurrentGraph(failure.graph, failure.error);
    }
  }

  /** Reports whether the page is currently hidden via `visibilityDocument`. */
  private isPageHidden(): boolean {
    return this.visibilityDocument?.visibilityState === VISIBILITY_HIDDEN;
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

  /** Lazily constructs the singleton audio graph, recreating if externally closed. */
  private ensureGraph(): AudioGraph<TBuffer> | null {
    if (this.graph) {
      if (this.graph.ctx.state !== AudioContextLifecycleState.CLOSED) {
        return this.graph;
      }
      this.releaseClosedGraph(this.graph);
    }
    let ctx: AudioContextLike<TBuffer> | null;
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

  /** Clears stale references to an externally closed `AudioContext` graph. */
  private releaseClosedGraph(graph: AudioGraph<TBuffer>): void {
    this.cleanupAllActiveVoices();
    disconnectAll([graph.masterGain, graph.compressor]);
    this.graph = null;
    this.pendingResumeToken = null;
    this.pendingToggleOn = false;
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

      this.attachVisibilityListener();
      this.graph = { ctx, masterGain, compressor, noiseBuffer };
      return this.graph;
    } catch (error: unknown) {
      disconnectAll(createdNodes);
      this.audioUnavailable = true;
      if (ctx.state !== AudioContextLifecycleState.CLOSED) {
        invokeLifecycleMethod(
          () => ctx.close(),
          (closeError) => this.reportError(closeError),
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

  /** Opportunistically resumes a previously unlocked context when visible. */
  private resumeIfVisible(): void {
    if (this.destroyed || !this.enabled || this.isPageHidden() || !this.graph) {
      return;
    }
    const { state } = this.graph.ctx;
    if (
      state !== AudioContextLifecycleState.RUNNING &&
      state !== AudioContextLifecycleState.CLOSED
    ) {
      void this.resumeGraph(this.graph, /* reportErrors= */ false);
    }
  }

  /** Flushes active voices and suspends `AudioContext` when page is hidden. */
  private suspendIfHidden(): void {
    if (this.destroyed || !this.isPageHidden()) {
      return;
    }
    this.pendingToggleOn = false;
    if (!this.graph) {
      return;
    }
    // suspend() freezes scheduled voices, so drop them or they replay later.
    this.cleanupAllActiveVoices();
    const graph = this.graph;
    if (graph.ctx.state === AudioContextLifecycleState.CLOSED) {
      return;
    }
    invokeLifecycleMethod(
      () => graph.ctx.suspend(),
      (error) => this.reportIfCurrentGraph(graph, error),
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

  /** Evicts oldest active voices so `voices` fit within `MAX_ACTIVE_VOICES`. */
  private evictOldestVoicesFor(neededSlots: number): void {
    while (
      this.activeVoiceCleanups.size + neededSlots > MAX_ACTIVE_VOICES &&
      this.activeVoiceCleanups.size > 0
    ) {
      const oldest = this.activeVoiceCleanups.values().next().value;
      if (!oldest) {
        break;
      }
      oldest(/* stopSource= */ true);
    }
  }

  /** Schedules all `voices`, stealing oldest slots if needed to stay in cap. */
  private scheduleRecipeVoices(
    graph: AudioGraph<TBuffer>,
    voices: readonly SoundVoiceRecipe[],
  ): number {
    this.evictOldestVoicesFor(voices.length);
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
      connectChain([osc, ...(filter ? [filter] : []), gain, graph.masterGain]);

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
      connectChain([source, filter, gain, graph.masterGain]);

      return this.startTrackedSource(source, nodes, () => {
        source.start(timing.startTime, voice.bufferOffsetSec);
        source.stop(timing.stopTime);
      });
    } catch (error: unknown) {
      disconnectAll(nodes);
      this.reportError(error);
      return false;
    }
  }

  /** Registers `onended` cleanup and runs `startAndStop`, cleaning up once on throw. */
  private startTrackedSource(
    source: TrackedAudioSource,
    nodes: readonly AudioNodeLike[],
    startAndStop: () => void,
  ): boolean {
    const cleanup = this.registerVoiceCleanup(source, nodes);
    try {
      startAndStop();
      return true;
    } catch (error: unknown) {
      cleanup(/* stopSource= */ true);
      this.reportError(error);
      return false;
    }
  }

  /** Registers an idempotent `onended` cleanup callback for one active voice. */
  private registerVoiceCleanup(
    source: TrackedAudioSource,
    nodes: readonly AudioNodeLike[],
  ): VoiceCleanup {
    let cleaned = false;
    const cleanup: VoiceCleanup = (stopSource = false): void => {
      if (cleaned) {
        return;
      }
      cleaned = true;
      source.onended = null;
      this.activeVoiceCleanups.delete(cleanup);
      if (stopSource) {
        try {
          source.stop();
        } catch {
          // Source may not have started or may already have stopped.
        }
      }
      disconnectAll(nodes);
    };
    this.activeVoiceCleanups.add(cleanup);
    source.onended = () => {
      cleanup(/* stopSource= */ false);
    };
    return cleanup;
  }

  /** Stops and disconnects all pending active voices. */
  private cleanupAllActiveVoices(): void {
    for (const cleanup of [...this.activeVoiceCleanups]) {
      cleanup(/* stopSource= */ true);
    }
    this.activeVoiceCleanups.clear();
  }

  /** Forwards runtime errors only while `graph` is still active on the player. */
  private reportIfCurrentGraph(
    graph: AudioGraph<TBuffer>,
    error: unknown,
  ): void {
    if (!this.destroyed && this.graph === graph) {
      this.reportError(error);
    }
  }

  /** Forwards unexpected runtime errors to the optional `onError` callback. */
  private reportError(error: unknown): void {
    this.onError?.(error);
  }
}

/**
 * Creates a `SoundPlayer` backed by the procedural Web Audio synthesizer.
 *
 * Initialization is attempted once per player: if `createAudioContext()`
 * returns `null` or graph construction throws, the player permanently becomes
 * a silent no-op (after reporting any thrown error via `onError`). If an
 * active `AudioContext` is later closed externally, the next `unlock()`
 * transparently allocates a fresh graph.
 */
export function createWebAudioSoundPlayer<
  TBuffer extends AudioBufferLike = AudioBufferLike,
>(options: WebAudioSoundPlayerOptions<TBuffer>): SoundPlayer {
  return new WebAudioSoundPlayer(options);
}
