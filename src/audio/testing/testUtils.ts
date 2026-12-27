/**
 * Pure, DOM-free fake Web Audio graph, visibility document, and key-value
 * storage doubles for `src/audio/` unit tests (`src/audio/testing/testUtils.ts`).
 */
import {
  type AudioBufferLike,
  type AudioBufferSourceNodeLike,
  AudioContextLifecycleState,
  type AudioContextLike,
  type AudioContextStateLike,
  type AudioEndedHandler,
  type AudioNodeLike,
  type AudioParamLike,
  type BiquadFilterNodeLike,
  type DynamicsCompressorNodeLike,
  type GainNodeLike,
  type KeyValueStorage,
  type OscillatorNodeLike,
  type VisibilityDocumentLike,
} from '../types';

/** Recorded `AudioParam` automation event for unit test assertions. */
export interface ParamAutomationCall {
  readonly method:
    | 'setValueAtTime'
    | 'linearRampToValueAtTime'
    | 'exponentialRampToValueAtTime'
    | 'cancelScheduledValues';
  readonly value?: number;
  readonly time: number;
}

/** Fake `AudioParam` that enforces Web Audio positive exponential ramp rules. */
export class FakeAudioParam implements AudioParamLike {
  value: number;
  readonly calls: ParamAutomationCall[] = [];

  /** Creates a fake audio param initialized to `initialValue`. */
  constructor(initialValue = 0) {
    this.value = initialValue;
  }

  /** Records `setValueAtTime` and mirrors `value`. */
  setValueAtTime(value: number, startTime: number): this {
    this.calls.push({ method: 'setValueAtTime', value, time: startTime });
    this.value = value;
    return this;
  }

  /** Records `linearRampToValueAtTime` and mirrors `value`. */
  linearRampToValueAtTime(value: number, endTime: number): this {
    this.calls.push({
      method: 'linearRampToValueAtTime',
      value,
      time: endTime,
    });
    this.value = value;
    return this;
  }

  /** Records `exponentialRampToValueAtTime`, throwing `RangeError` if <= 0. */
  exponentialRampToValueAtTime(value: number, endTime: number): this {
    if (!Number.isFinite(value) || value <= 0) {
      throw new RangeError(
        `exponentialRampToValueAtTime requires positive value, got ${value}`,
      );
    }
    this.calls.push({
      method: 'exponentialRampToValueAtTime',
      value,
      time: endTime,
    });
    this.value = value;
    return this;
  }

  /** Records `cancelScheduledValues`. */
  cancelScheduledValues(cancelTime: number): this {
    this.calls.push({ method: 'cancelScheduledValues', time: cancelTime });
    return this;
  }
}

/** Base fake `AudioNode` tracking outgoing connections and disconnections. */
export class FakeAudioNode implements AudioNodeLike {
  readonly connectedTo: AudioNodeLike[] = [];
  disconnectCalls = 0;

  /** Records a connection to `destination`. */
  connect(destination: AudioNodeLike): AudioNodeLike {
    this.connectedTo.push(destination);
    return destination;
  }

  /** Increments `disconnectCalls`. */
  disconnect(): void {
    this.disconnectCalls += 1;
  }
}

/** Fake `GainNode` exposing a `FakeAudioParam` gain control. */
export class FakeGainNode extends FakeAudioNode implements GainNodeLike {
  readonly gain = new FakeAudioParam(/* initialValue= */ 1);
}

/** Fake `BiquadFilterNode` exposing filter type, frequency, and Q params. */
export class FakeBiquadFilterNode
  extends FakeAudioNode
  implements BiquadFilterNodeLike
{
  type: BiquadFilterType = 'lowpass';
  readonly frequency = new FakeAudioParam(/* initialValue= */ 350);
  readonly Q = new FakeAudioParam(/* initialValue= */ 1);
}

/** Fake `DynamicsCompressorNode` exposing limiter parameters. */
export class FakeDynamicsCompressorNode
  extends FakeAudioNode
  implements DynamicsCompressorNodeLike
{
  readonly threshold = new FakeAudioParam(/* initialValue= */ -24);
  readonly knee = new FakeAudioParam(/* initialValue= */ 30);
  readonly ratio = new FakeAudioParam(/* initialValue= */ 12);
  readonly attack = new FakeAudioParam(/* initialValue= */ 0.003);
  readonly release = new FakeAudioParam(/* initialValue= */ 0.25);
}

/** Fake mono/multi-channel `AudioBuffer` backed by `Float32Array` channels. */
export class FakeAudioBuffer implements AudioBufferLike {
  readonly length: number;
  readonly sampleRate: number;
  private readonly channels: Float32Array[];

  /** Allocates `numberOfChannels` zero-filled Float32Arrays of `length`. */
  constructor(numberOfChannels: number, length: number, sampleRate: number) {
    this.length = length;
    this.sampleRate = sampleRate;
    this.channels = Array.from(
      { length: numberOfChannels },
      () => new Float32Array(length),
    );
  }

  /** Returns the channel sample buffer or throws if out of bounds. */
  getChannelData(channel: number): Float32Array {
    const data = this.channels[channel];
    if (!data) {
      throw new RangeError(`Invalid channel index ${channel}`);
    }
    return data;
  }
}

/** Invokes an `onended` callback on a pure fake scheduled-source node. */
function invokeEndedHandler(
  node: FakeAudioNode,
  handler: AudioEndedHandler | null,
): void {
  if (!handler) {
    return;
  }
  // Partial fake audio node and event satisfy the DOM onended signature in
  // DOM-free unit tests where real AudioScheduledSourceNode/Event do not exist.
  handler.call(
    node as unknown as AudioScheduledSourceNode,
    {} as unknown as Event,
  );
}

/** Fake `OscillatorNode` tracking schedule timestamps and `onended`. */
export class FakeOscillatorNode
  extends FakeAudioNode
  implements OscillatorNodeLike
{
  type: OscillatorType = 'sine';
  readonly frequency = new FakeAudioParam(/* initialValue= */ 440);
  onended: AudioEndedHandler | null = null;
  startedAt: number | null = null;
  stoppedAt: number | null = null;
  stopCalls = 0;

  /** Records oscillator start time. */
  start(when = 0): void {
    this.startedAt = when;
  }

  /** Records oscillator stop time. */
  stop(when = 0): void {
    this.stopCalls += 1;
    this.stoppedAt = when;
  }

  /** Invokes the registered `onended` callback if present. */
  triggerEnded(): void {
    invokeEndedHandler(this, this.onended);
  }
}

/** Fake `AudioBufferSourceNode` tracking buffer, offset, timing, and `onended`. */
export class FakeBufferSourceNode
  extends FakeAudioNode
  implements AudioBufferSourceNodeLike<FakeAudioBuffer>
{
  buffer: FakeAudioBuffer | null = null;
  loop = false;
  readonly playbackRate = new FakeAudioParam(/* initialValue= */ 1);
  onended: AudioEndedHandler | null = null;
  startedAt: number | null = null;
  startedOffset: number | null = null;
  stoppedAt: number | null = null;
  stopCalls = 0;

  /** Records buffer playback start time and optional buffer offset. */
  start(when = 0, offset = 0): void {
    this.startedAt = when;
    this.startedOffset = offset;
  }

  /** Records buffer playback stop time. */
  stop(when = 0): void {
    this.stopCalls += 1;
    this.stoppedAt = when;
  }

  /** Invokes the registered `onended` callback if present. */
  triggerEnded(): void {
    invokeEndedHandler(this, this.onended);
  }
}

/** Configuration options for `FakeAudioContext`. */
export interface FakeAudioContextOptions {
  readonly initialState?: AudioContextStateLike;
  readonly sampleRate?: number;
  readonly autoTransitionOnResume?: boolean;
}

/** Pure in-memory `AudioContextLike` double recording full audio graph state. */
export class FakeAudioContext implements AudioContextLike<FakeAudioBuffer> {
  state: AudioContextStateLike;
  currentTime = 1.5;
  readonly sampleRate: number;
  readonly destination = new FakeAudioNode();
  readonly gains: FakeGainNode[] = [];
  readonly filters: FakeBiquadFilterNode[] = [];
  readonly compressors: FakeDynamicsCompressorNode[] = [];
  readonly oscillators: FakeOscillatorNode[] = [];
  readonly bufferSources: FakeBufferSourceNode[] = [];
  readonly buffers: FakeAudioBuffer[] = [];
  resumeCalls = 0;
  suspendCalls = 0;
  closeCalls = 0;
  private readonly autoTransitionOnResume: boolean;

  /** Creates a fake audio context starting in `SUSPENDED` by default. */
  constructor(options: FakeAudioContextOptions = {}) {
    this.state = options.initialState ?? AudioContextLifecycleState.SUSPENDED;
    this.sampleRate = options.sampleRate ?? 48000;
    this.autoTransitionOnResume = options.autoTransitionOnResume ?? true;
  }

  /** Records `resume()` and optionally transitions `state` to `'running'`. */
  resume(): Promise<void> {
    this.resumeCalls += 1;
    if (
      this.autoTransitionOnResume &&
      this.state !== AudioContextLifecycleState.CLOSED
    ) {
      this.state = AudioContextLifecycleState.RUNNING;
    }
    return Promise.resolve();
  }

  /** Records `suspend()` and transitions `'running'` to `'suspended'`. */
  suspend(): Promise<void> {
    this.suspendCalls += 1;
    if (this.state === AudioContextLifecycleState.RUNNING) {
      this.state = AudioContextLifecycleState.SUSPENDED;
    }
    return Promise.resolve();
  }

  /** Records `close()` and transitions `state` to `'closed'`. */
  close(): Promise<void> {
    this.closeCalls += 1;
    this.state = AudioContextLifecycleState.CLOSED;
    return Promise.resolve();
  }

  /** Allocates and records a `FakeGainNode`. */
  createGain(): FakeGainNode {
    const node = new FakeGainNode();
    this.gains.push(node);
    return node;
  }

  /** Allocates and records a `FakeBiquadFilterNode`. */
  createBiquadFilter(): FakeBiquadFilterNode {
    const node = new FakeBiquadFilterNode();
    this.filters.push(node);
    return node;
  }

  /** Allocates and records a `FakeDynamicsCompressorNode`. */
  createDynamicsCompressor(): FakeDynamicsCompressorNode {
    const node = new FakeDynamicsCompressorNode();
    this.compressors.push(node);
    return node;
  }

  /** Allocates and records a `FakeOscillatorNode`. */
  createOscillator(): FakeOscillatorNode {
    const node = new FakeOscillatorNode();
    this.oscillators.push(node);
    return node;
  }

  /** Allocates and records a `FakeBufferSourceNode`. */
  createBufferSource(): FakeBufferSourceNode {
    const node = new FakeBufferSourceNode();
    this.bufferSources.push(node);
    return node;
  }

  /** Allocates and records a `FakeAudioBuffer`. */
  createBuffer(
    numberOfChannels: number,
    length: number,
    sampleRate: number,
  ): FakeAudioBuffer {
    const buffer = new FakeAudioBuffer(numberOfChannels, length, sampleRate);
    this.buffers.push(buffer);
    return buffer;
  }

  /** Fires `onended` on every currently allocated oscillator and buffer source. */
  triggerAllEnded(): void {
    for (const osc of this.oscillators) {
      osc.triggerEnded();
    }
    for (const source of this.bufferSources) {
      source.triggerEnded();
    }
  }
}

/** Controllable fake `VisibilityDocumentLike` tracking listener registration. */
export class FakeVisibilityDocument implements VisibilityDocumentLike {
  visibilityState: DocumentVisibilityState = 'visible';
  private readonly listeners = new Set<() => void>();

  /** Registers a visibility change listener. */
  addEventListener(_type: 'visibilitychange', listener: () => void): void {
    this.listeners.add(listener);
  }

  /** Removes a visibility change listener. */
  removeEventListener(_type: 'visibilitychange', listener: () => void): void {
    this.listeners.delete(listener);
  }

  /** Reports how many visibilitychange listeners are currently attached. */
  getListenerCount(): number {
    return this.listeners.size;
  }

  /** Updates `visibilityState` and notifies all attached listeners. */
  setVisibility(state: DocumentVisibilityState): void {
    this.visibilityState = state;
    for (const listener of [...this.listeners]) {
      listener();
    }
  }
}

/** Simple in-memory `KeyValueStorage` double for preference unit tests. */
export class FakeKeyValueStorage implements KeyValueStorage {
  private readonly entries = new Map<string, string>();

  /** Creates a fake storage optionally pre-seeded with key/value entries. */
  constructor(initial: Readonly<Record<string, string>> = {}) {
    for (const [key, value] of Object.entries(initial)) {
      this.entries.set(key, value);
    }
  }

  /** Reads a raw string value or `null` if absent. */
  getItem(key: string): string | null {
    return this.entries.get(key) ?? null;
  }

  /** Stores a raw string value. */
  setItem(key: string, value: string): void {
    this.entries.set(key, value);
  }
}
