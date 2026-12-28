/**
 * Public contracts, sound event enums, and narrow injectable Web Audio /
 * browser storage interfaces for the zero-asset stationery SFX slice
 * (`src/audio/`).
 */

/** High-level gameplay and UI sound events synthesized by `SoundPlayer`. */
export enum SoundEventType {
  STEP = 'step',
  BLOCKED = 'blocked',
  CAPTURE = 'capture',
  ZERO_STEP_RESET = 'zero_step_reset',
  GAME_OVER = 'game_over',
  TOGGLE_ON = 'toggle_on',
}

/** Per-category cooldown buckets preventing overlapping bursts of identical cues. */
export enum SoundCategory {
  STEP = 'step',
  BLOCKED = 'blocked',
  CAPTURE = 'capture',
  RESET = 'reset',
  GAME_OVER = 'game_over',
  TOGGLE = 'toggle',
}

/** Standard and iOS Safari `AudioContext.state` lifecycle values. */
export enum AudioContextLifecycleState {
  SUSPENDED = 'suspended',
  RUNNING = 'running',
  CLOSED = 'closed',
  INTERRUPTED = 'interrupted',
}

/** Standard Web Audio `AudioContextState` plus Safari's `'interrupted'`. */
export type AudioContextStateLike = AudioContextState | 'interrupted';

/** Soft nib tap emitted on a normal countdown step. */
export interface StepSoundEvent {
  readonly type: SoundEventType.STEP;
  /** True when the step crossed the outer 6x6 torus border. */
  readonly wrapped: boolean;
}

/** Muted low thud emitted when a move is blocked by a wall, tail, or locked target. */
export interface BlockedSoundEvent {
  readonly type: SoundEventType.BLOCKED;
}

/** Composed capture chime plus staggered wall scratch or eraser swish. */
export interface CaptureSoundEvent {
  readonly type: SoundEventType.CAPTURE;
  /** Number of walls actually added by this capture (0 on saturation/no-op). */
  readonly addedWallCount: number;
  /** Number of walls actually removed by this capture (0..2). */
  readonly removedWallCount: number;
}

/** Distinct neutral page-clear brush cue emitted on a 0-step reset. */
export interface ZeroStepResetSoundEvent {
  readonly type: SoundEventType.ZERO_STEP_RESET;
}

/** Short resolving cadence trailing the final lethal move by ~80ms. */
export interface GameOverSoundEvent {
  readonly type: SoundEventType.GAME_OVER;
}

/** Single soft confirmation tick emitted on an OFF -> ON toggle. */
export interface ToggleOnSoundEvent {
  readonly type: SoundEventType.TOGGLE_ON;
}

/** Discriminated union of all gameplay and UI sound events. */
export type SoundEvent =
  | StepSoundEvent
  | BlockedSoundEvent
  | CaptureSoundEvent
  | ZeroStepResetSoundEvent
  | GameOverSoundEvent
  | ToggleOnSoundEvent;

/** Swappable sound-effects player contract used by app orchestration. */
export interface SoundPlayer {
  /**
   * Synchronously allocates `AudioContext` (when enabled) and requests
   * `resume()` inside a user gesture. Returns a never-rejecting promise that
   * settles when the resume attempt finishes (or immediately when already
   * running, muted, unavailable, or destroyed). Browsers may leave `resume()`
   * pending without user activation, so callers must not block UI work on it.
   */
  unlock(): Promise<void>;
  /**
   * Enables or disables sound output, immediately silencing and flushing
   * in-flight audio when disabling. Enabling does not create or resume
   * `AudioContext`; interactive toggles should call `unlock()` after enabling.
   */
  setEnabled(enabled: boolean): void;
  /** Reports whether sound output is currently enabled. */
  isEnabled(): boolean;
  /**
   * Plays a synthesized cue when enabled and `AudioContext` is `'running'`.
   * Gameplay cues are dropped while not `'running'`; a `TOGGLE_ON` cue issued
   * during an in-flight `resume()` plays once that resume enters `'running'`.
   */
  play(event: SoundEvent): void;
  /** Detaches listeners, releases audio resources, and disables further playback. */
  destroy(): void;
}

/** Minimal synchronous key-value storage contract satisfied by `localStorage`. */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Synchronous boolean sound preference store with in-memory fallback. */
export interface SoundPreferenceStore {
  /** Synchronously reads the persisted sound-enabled flag (default `true`). */
  isEnabled(): boolean;
  /** Synchronously writes the sound-enabled flag, falling back to memory on error. */
  setEnabled(enabled: boolean): void;
}

/** Narrow Web Audio `AudioParam` contract for gain and frequency envelopes. */
export interface AudioParamLike {
  value: number;
  setValueAtTime(value: number, startTime: number): unknown;
  linearRampToValueAtTime(value: number, endTime: number): unknown;
  exponentialRampToValueAtTime(value: number, endTime: number): unknown;
  cancelScheduledValues(cancelTime: number): unknown;
}

/** Narrow Web Audio `AudioNode` graph connection contract. */
export interface AudioNodeLike {
  connect(destination: AudioNodeLike): unknown;
  disconnect(): void;
}

/** Narrow Web Audio `GainNode` contract. */
export interface GainNodeLike extends AudioNodeLike {
  readonly gain: AudioParamLike;
}

/** Narrow Web Audio `BiquadFilterNode` contract. */
export interface BiquadFilterNodeLike extends AudioNodeLike {
  type: BiquadFilterType;
  readonly frequency: AudioParamLike;
  readonly Q: AudioParamLike;
}

/** Narrow Web Audio `DynamicsCompressorNode` contract. */
export interface DynamicsCompressorNodeLike extends AudioNodeLike {
  readonly threshold: AudioParamLike;
  readonly knee: AudioParamLike;
  readonly ratio: AudioParamLike;
  readonly attack: AudioParamLike;
  readonly release: AudioParamLike;
}

/** Standard `onended` callback signature shared by Web Audio scheduled sources. */
export type AudioEndedHandler = (
  this: AudioScheduledSourceNode,
  ev: Event,
) => unknown;

/** Narrow Web Audio `OscillatorNode` contract. */
export interface OscillatorNodeLike extends AudioNodeLike {
  type: OscillatorType;
  readonly frequency: AudioParamLike;
  onended: AudioEndedHandler | null;
  start(when?: number): void;
  stop(when?: number): void;
}

/** Narrow Web Audio `AudioBuffer` contract for pre-synthesized noise samples. */
export interface AudioBufferLike {
  readonly length: number;
  readonly sampleRate: number;
  getChannelData(channel: number): Float32Array;
}

/** Narrow Web Audio `AudioBufferSourceNode` contract. */
export interface AudioBufferSourceNodeLike<
  TBuffer extends AudioBufferLike = AudioBufferLike,
> extends AudioNodeLike {
  buffer: TBuffer | null;
  loop: boolean;
  readonly playbackRate: AudioParamLike;
  onended: AudioEndedHandler | null;
  start(when?: number, offset?: number, duration?: number): void;
  stop(when?: number): void;
}

/** Narrow Web Audio `AudioContext` contract satisfied by browser `AudioContext`. */
export interface AudioContextLike<
  TBuffer extends AudioBufferLike = AudioBufferLike,
> {
  readonly state: AudioContextStateLike;
  readonly currentTime: number;
  readonly sampleRate: number;
  readonly destination: AudioNodeLike;
  resume(): Promise<void>;
  suspend(): Promise<void>;
  close(): Promise<void>;
  createGain(): GainNodeLike;
  createBiquadFilter(): BiquadFilterNodeLike;
  createDynamicsCompressor(): DynamicsCompressorNodeLike;
  createOscillator(): OscillatorNodeLike;
  createBufferSource(): AudioBufferSourceNodeLike<TBuffer>;
  createBuffer(
    numberOfChannels: number,
    length: number,
    sampleRate: number,
  ): TBuffer;
}

/** Narrow Safari/iOS `navigator.audioSession` contract. */
export interface AudioSessionLike {
  type: string;
}

/** Narrow `document` visibility surface used to suspend audio in background tabs. */
export interface VisibilityDocumentLike {
  readonly visibilityState: DocumentVisibilityState;
  addEventListener(type: 'visibilitychange', listener: () => void): void;
  removeEventListener(type: 'visibilitychange', listener: () => void): void;
}

/** Injectable dependencies and options for `WebAudioSoundPlayer`. */
export interface WebAudioSoundPlayerOptions<
  TBuffer extends AudioBufferLike = AudioBufferLike,
> {
  readonly initialEnabled?: boolean;
  readonly createAudioContext: () => AudioContextLike<TBuffer> | null;
  readonly audioSession?: AudioSessionLike | null;
  readonly visibilityDocument?: VisibilityDocumentLike | null;
  readonly nowMs?: () => number;
  readonly onError?: (error: unknown) => void;
}

/** Browser-facing options for `createBrowserSoundPlayer`. */
export interface CreateBrowserSoundPlayerOptions {
  readonly initialEnabled?: boolean;
  readonly onError?: (error: unknown) => void;
}

/** Capture-phase gesture events used to unlock Web Audio on first input. */
export type GestureUnlockEventType = 'pointerdown' | 'keydown' | 'click';

/** Options passed when registering capture-phase audio unlock listeners. */
export interface GestureUnlockListenerOptions {
  readonly capture: boolean;
  readonly passive?: boolean;
}

/** Narrow event-target surface satisfied by `window` for gesture unlock. */
export interface GestureUnlockTarget {
  addEventListener(
    type: GestureUnlockEventType,
    listener: () => void,
    options: GestureUnlockListenerOptions,
  ): void;
  removeEventListener(
    type: GestureUnlockEventType,
    listener: () => void,
    options: GestureUnlockListenerOptions,
  ): void;
}
