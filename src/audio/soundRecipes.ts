/**
 * Pure procedural stationery SFX recipes and deterministic pink/brown noise
 * synthesis (`src/audio/soundRecipes.ts`).
 *
 * Translates semantic gameplay `SoundEvent` values into declarative acoustic
 * voice descriptions (warm pen-on-paper transients, muted thuds, damped chimes,
 * wall scratches, and eraser swishes) with zero Web Audio or DOM globals.
 */
import {
  type CaptureSoundEvent,
  SoundCategory,
  type SoundEvent,
  SoundEventType,
} from './types';

/** Minimum positive gain target for Web Audio exponential ramps (never 0). */
export const MIN_RAMP_GAIN = 0.0001;

/** Maximum concurrently active Web Audio voices across all cues. */
export const MAX_ACTIVE_VOICES = 8;

/** Length of the pre-synthesized pink/brown paper-noise buffer in seconds. */
export const NOISE_BUFFER_DURATION_SEC = 1;

/** Post-envelope stop padding in seconds so exponential ramps finish cleanly. */
export const VOICE_STOP_PAD_SEC = 0.005;

/** Category-scoped cooldowns in milliseconds preventing identical-cue bursts. */
export const CATEGORY_COOLDOWN_MS: Readonly<Record<SoundCategory, number>> = {
  [SoundCategory.STEP]: 45,
  [SoundCategory.BLOCKED]: 55,
  [SoundCategory.CAPTURE]: 60,
  [SoundCategory.RESET]: 60,
  [SoundCategory.GAME_OVER]: 60,
  [SoundCategory.TOGGLE]: 45,
};

/** Discriminator for synthesized acoustic voice layers. */
export enum SoundVoiceKind {
  TONE = 'tone',
  NOISE = 'noise',
}

/** Supported biquad filter modes used by stationery SFX voices. */
export enum FilterType {
  LOWPASS = 'lowpass',
  BANDPASS = 'bandpass',
  HIGHPASS = 'highpass',
}

/** Supported damped acoustic oscillator waveforms. */
export enum OscillatorWaveform {
  SINE = 'sine',
  TRIANGLE = 'triangle',
}

/** Filter curve applied to a voice layer. */
export interface VoiceFilterSpec {
  readonly type: FilterType;
  readonly startFreqHz: number;
  readonly endFreqHz: number;
  readonly q: number;
}

/** Short damped acoustic oscillator voice description. */
export interface ToneVoiceRecipe {
  readonly kind: SoundVoiceKind.TONE;
  readonly delaySec: number;
  readonly durationSec: number;
  readonly attackSec: number;
  readonly waveform: OscillatorWaveform;
  readonly startFreqHz: number;
  readonly endFreqHz: number;
  readonly peakGain: number;
  readonly filter?: VoiceFilterSpec;
}

/** Filtered noise-burst voice sampled from the pre-synthesized paper buffer. */
export interface NoiseVoiceRecipe {
  readonly kind: SoundVoiceKind.NOISE;
  readonly delaySec: number;
  readonly durationSec: number;
  readonly attackSec: number;
  readonly bufferOffsetSec: number;
  readonly playbackRate: number;
  readonly peakGain: number;
  readonly filter: VoiceFilterSpec;
}

/** Union of all declarative voice layers supported by the synthesizer. */
export type SoundVoiceRecipe = ToneVoiceRecipe | NoiseVoiceRecipe;

/** Complete multi-layer recipe for one `SoundEvent`. */
export interface SoundCueRecipe {
  readonly category: SoundCategory;
  readonly cooldownMs: number;
  readonly voices: readonly SoundVoiceRecipe[];
}

const NOISE_SEED = 0x57414c4c;
const CAPTURE_WALL_STAGGER_SEC = 0.055;
const CAPTURE_SECOND_ERASE_STAGGER_SEC = 0.115;
const GAME_OVER_TRAIL_DELAY_SEC = 0.08;

/** Normalizes a possibly non-finite or negative wall delta count to >= 0. */
function normalizeWallCount(count: number): number {
  if (!Number.isFinite(count) || count <= 0) {
    return 0;
  }
  return Math.trunc(count);
}

const NORMAL_STEP_VOICES: readonly SoundVoiceRecipe[] = [
  {
    kind: SoundVoiceKind.NOISE,
    delaySec: 0,
    durationSec: 0.028,
    attackSec: 0.002,
    bufferOffsetSec: 0.05,
    playbackRate: 1,
    peakGain: 0.14,
    filter: {
      type: FilterType.BANDPASS,
      startFreqHz: 1800,
      endFreqHz: 1200,
      q: 2.2,
    },
  },
  {
    kind: SoundVoiceKind.TONE,
    delaySec: 0,
    durationSec: 0.042,
    attackSec: 0.003,
    waveform: OscillatorWaveform.TRIANGLE,
    startFreqHz: 290,
    endFreqHz: 210,
    peakGain: 0.11,
    filter: {
      type: FilterType.LOWPASS,
      startFreqHz: 900,
      endFreqHz: 580,
      q: 0.8,
    },
  },
];

const WRAPPED_STEP_VOICES: readonly SoundVoiceRecipe[] = [
  {
    kind: SoundVoiceKind.NOISE,
    delaySec: 0,
    durationSec: 0.032,
    attackSec: 0.002,
    bufferOffsetSec: 0.27,
    playbackRate: 1.12,
    peakGain: 0.15,
    filter: {
      type: FilterType.BANDPASS,
      startFreqHz: 2150,
      endFreqHz: 1500,
      q: 2.2,
    },
  },
  {
    kind: SoundVoiceKind.TONE,
    delaySec: 0,
    durationSec: 0.048,
    attackSec: 0.003,
    waveform: OscillatorWaveform.TRIANGLE,
    startFreqHz: 345,
    endFreqHz: 265,
    peakGain: 0.12,
    filter: {
      type: FilterType.LOWPASS,
      startFreqHz: 1100,
      endFreqHz: 700,
      q: 0.8,
    },
  },
];

/** Builds a soft pen-nib tap recipe with subtle pitch lift on torus wraps. */
function buildStepRecipe(wrapped: boolean): SoundCueRecipe {
  return {
    category: SoundCategory.STEP,
    cooldownMs: CATEGORY_COOLDOWN_MS[SoundCategory.STEP],
    voices: wrapped ? WRAPPED_STEP_VOICES : NORMAL_STEP_VOICES,
  };
}

const BLOCKED_VOICES: readonly SoundVoiceRecipe[] = [
  {
    kind: SoundVoiceKind.TONE,
    delaySec: 0,
    durationSec: 0.085,
    attackSec: 0.003,
    waveform: OscillatorWaveform.SINE,
    startFreqHz: 135,
    endFreqHz: 72,
    peakGain: 0.24,
    filter: {
      type: FilterType.LOWPASS,
      startFreqHz: 320,
      endFreqHz: 180,
      q: 0.7,
    },
  },
  {
    kind: SoundVoiceKind.NOISE,
    delaySec: 0,
    durationSec: 0.045,
    attackSec: 0.002,
    bufferOffsetSec: 0.41,
    playbackRate: 0.85,
    peakGain: 0.12,
    filter: {
      type: FilterType.LOWPASS,
      startFreqHz: 420,
      endFreqHz: 220,
      q: 0.9,
    },
  },
];

const ZERO_STEP_RESET_VOICES: readonly SoundVoiceRecipe[] = [
  {
    kind: SoundVoiceKind.NOISE,
    delaySec: 0,
    durationSec: 0.15,
    attackSec: 0.014,
    bufferOffsetSec: 0.31,
    playbackRate: 1,
    peakGain: 0.17,
    filter: {
      type: FilterType.BANDPASS,
      startFreqHz: 900,
      endFreqHz: 1750,
      q: 0.9,
    },
  },
  {
    kind: SoundVoiceKind.TONE,
    delaySec: 0.02,
    durationSec: 0.09,
    attackSec: 0.006,
    waveform: OscillatorWaveform.SINE,
    startFreqHz: 240,
    endFreqHz: 310,
    peakGain: 0.08,
    filter: {
      type: FilterType.LOWPASS,
      startFreqHz: 800,
      endFreqHz: 600,
      q: 0.7,
    },
  },
];

/** Builds a distinct low muted thud recipe for blocked moves. */
function buildBlockedRecipe(): SoundCueRecipe {
  return {
    category: SoundCategory.BLOCKED,
    cooldownMs: CATEGORY_COOLDOWN_MS[SoundCategory.BLOCKED],
    voices: BLOCKED_VOICES,
  };
}

const WALL_SCRATCH_VOICE: NoiseVoiceRecipe = {
  kind: SoundVoiceKind.NOISE,
  delaySec: CAPTURE_WALL_STAGGER_SEC,
  durationSec: 0.095,
  attackSec: 0.008,
  bufferOffsetSec: 0.16,
  playbackRate: 1.15,
  peakGain: 0.19,
  filter: {
    type: FilterType.BANDPASS,
    startFreqHz: 2400,
    endFreqHz: 3400,
    q: 3.2,
  },
};

const ERASER_SWISH_PRIMARY_VOICE: NoiseVoiceRecipe = {
  kind: SoundVoiceKind.NOISE,
  delaySec: CAPTURE_WALL_STAGGER_SEC,
  durationSec: 0.105,
  attackSec: 0.012,
  bufferOffsetSec: 0.54,
  playbackRate: 0.95,
  peakGain: 0.18,
  filter: {
    type: FilterType.BANDPASS,
    startFreqHz: 1150,
    endFreqHz: 620,
    q: 1.4,
  },
};

const ERASER_SWISH_SECONDARY_VOICE: NoiseVoiceRecipe = {
  kind: SoundVoiceKind.NOISE,
  delaySec: CAPTURE_SECOND_ERASE_STAGGER_SEC,
  durationSec: 0.095,
  attackSec: 0.01,
  bufferOffsetSec: 0.72,
  playbackRate: 0.9,
  peakGain: 0.14,
  filter: {
    type: FilterType.BANDPASS,
    startFreqHz: 980,
    endFreqHz: 540,
    q: 1.4,
  },
};

const CAPTURE_RESONATOR_VOICES: readonly SoundVoiceRecipe[] = [
  {
    kind: SoundVoiceKind.TONE,
    delaySec: 0,
    durationSec: 0.17,
    attackSec: 0.004,
    waveform: OscillatorWaveform.TRIANGLE,
    startFreqHz: 523.25,
    endFreqHz: 528,
    peakGain: 0.18,
    filter: {
      type: FilterType.LOWPASS,
      startFreqHz: 2400,
      endFreqHz: 1400,
      q: 0.7,
    },
  },
  {
    kind: SoundVoiceKind.TONE,
    delaySec: 0.018,
    durationSec: 0.16,
    attackSec: 0.004,
    waveform: OscillatorWaveform.SINE,
    startFreqHz: 783.99,
    endFreqHz: 784,
    peakGain: 0.11,
  },
];

const GAME_OVER_VOICES: readonly SoundVoiceRecipe[] = [
  {
    kind: SoundVoiceKind.TONE,
    delaySec: GAME_OVER_TRAIL_DELAY_SEC,
    durationSec: 0.19,
    attackSec: 0.006,
    waveform: OscillatorWaveform.TRIANGLE,
    startFreqHz: 392,
    endFreqHz: 388,
    peakGain: 0.16,
    filter: {
      type: FilterType.LOWPASS,
      startFreqHz: 1500,
      endFreqHz: 900,
      q: 0.7,
    },
  },
  {
    kind: SoundVoiceKind.TONE,
    delaySec: GAME_OVER_TRAIL_DELAY_SEC + 0.11,
    durationSec: 0.28,
    attackSec: 0.008,
    waveform: OscillatorWaveform.TRIANGLE,
    startFreqHz: 293.66,
    endFreqHz: 290,
    peakGain: 0.15,
    filter: {
      type: FilterType.LOWPASS,
      startFreqHz: 1100,
      endFreqHz: 680,
      q: 0.7,
    },
  },
  {
    kind: SoundVoiceKind.NOISE,
    delaySec: GAME_OVER_TRAIL_DELAY_SEC + 0.11,
    durationSec: 0.14,
    attackSec: 0.012,
    bufferOffsetSec: 0.63,
    playbackRate: 0.85,
    peakGain: 0.07,
    filter: {
      type: FilterType.LOWPASS,
      startFreqHz: 650,
      endFreqHz: 320,
      q: 0.8,
    },
  },
];

/** Builds the micro-staggered wall scratch or eraser swish layers for capture. */
function buildCaptureWallLayers(
  addedCount: number,
  removedCount: number,
): readonly SoundVoiceRecipe[] {
  const layers: SoundVoiceRecipe[] = [];
  if (addedCount > 0) {
    // Crisp red-pen line scratch across paper ~55ms after the capture chime.
    layers.push(WALL_SCRATCH_VOICE);
  }
  if (removedCount > 0) {
    // Soft rubber-eraser sweep ~55ms after the capture chime.
    layers.push(ERASER_SWISH_PRIMARY_VOICE);
  }
  if (removedCount >= 2) {
    // Second lighter swish for two-wall removals (`AddTailRemoveTwoWall`).
    layers.push(ERASER_SWISH_SECONDARY_VOICE);
  }
  return layers;
}

/** Builds a positive capture resonator plus any actual wall-delta cues. */
function buildCaptureRecipe(event: CaptureSoundEvent): SoundCueRecipe {
  const added = normalizeWallCount(event.addedWallCount);
  const removed = normalizeWallCount(event.removedWallCount);
  return {
    category: SoundCategory.CAPTURE,
    cooldownMs: CATEGORY_COOLDOWN_MS[SoundCategory.CAPTURE],
    voices: [
      ...CAPTURE_RESONATOR_VOICES,
      ...buildCaptureWallLayers(added, removed),
    ],
  };
}

/** Builds a neutral page-clear brush cue distinct from target captures. */
function buildZeroStepResetRecipe(): SoundCueRecipe {
  return {
    category: SoundCategory.RESET,
    cooldownMs: CATEGORY_COOLDOWN_MS[SoundCategory.RESET],
    voices: ZERO_STEP_RESET_VOICES,
  };
}

/** Builds a short resolving cadence trailing the lethal step by ~80ms. */
function buildGameOverRecipe(): SoundCueRecipe {
  return {
    category: SoundCategory.GAME_OVER,
    cooldownMs: CATEGORY_COOLDOWN_MS[SoundCategory.GAME_OVER],
    voices: GAME_OVER_VOICES,
  };
}

/** Builds a single soft confirmation tick for OFF -> ON sound toggling. */
function buildToggleOnRecipe(): SoundCueRecipe {
  return {
    category: SoundCategory.TOGGLE,
    cooldownMs: CATEGORY_COOLDOWN_MS[SoundCategory.TOGGLE],
    voices: [
      {
        kind: SoundVoiceKind.NOISE,
        delaySec: 0,
        durationSec: 0.024,
        attackSec: 0.002,
        bufferOffsetSec: 0.09,
        playbackRate: 1.08,
        peakGain: 0.12,
        filter: {
          type: FilterType.BANDPASS,
          startFreqHz: 2100,
          endFreqHz: 1500,
          q: 2.6,
        },
      },
      {
        kind: SoundVoiceKind.TONE,
        delaySec: 0,
        durationSec: 0.055,
        attackSec: 0.003,
        waveform: OscillatorWaveform.SINE,
        startFreqHz: 587.33,
        endFreqHz: 622,
        peakGain: 0.1,
      },
    ],
  };
}

/** Resolves a semantic `SoundEvent` into its pure declarative SFX recipe. */
export function buildSoundRecipe(event: SoundEvent): SoundCueRecipe {
  switch (event.type) {
    case SoundEventType.STEP:
      return buildStepRecipe(event.wrapped === true);
    case SoundEventType.BLOCKED:
      return buildBlockedRecipe();
    case SoundEventType.CAPTURE:
      return buildCaptureRecipe(event);
    case SoundEventType.ZERO_STEP_RESET:
      return buildZeroStepResetRecipe();
    case SoundEventType.GAME_OVER:
      return buildGameOverRecipe();
    case SoundEventType.TOGGLE_ON:
      return buildToggleOnRecipe();
    default: {
      const unexpected: never = event;
      throw new RangeError(`Unexpected sound event: ${String(unexpected)}`);
    }
  }
}

/** Mulberry32 deterministic PRNG returning uniform values in `[0, 1)`. */
function createDeterministicRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Fills `samples` with deterministic filtered pink/brown noise normalized to
 * `[-1, 1]` for warm paper-grain and pen-nib transient synthesis.
 */
export function fillStationeryNoiseBuffer(samples: Float32Array): void {
  if (samples.length === 0) {
    return;
  }
  const nextRandom = createDeterministicRandom(NOISE_SEED);
  // 3-pole Kellet pink-noise approximation blended with 1-pole brown noise.
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let brown = 0;
  let peak = 0;

  for (let i = 0; i < samples.length; i += 1) {
    const white = nextRandom() * 2 - 1;
    b0 = 0.99765 * b0 + white * 0.099046;
    b1 = 0.963 * b1 + white * 0.2965164;
    b2 = 0.57 * b2 + white * 1.0526913;
    const pink = b0 + b1 + b2 + white * 0.1848;
    brown = (brown + 0.02 * white) / 1.02;
    const blended = pink * 0.18 + brown * 1.2;
    samples[i] = blended;
    peak = Math.max(peak, Math.abs(blended));
  }

  if (peak > 0) {
    const scale = 0.95 / peak;
    for (let i = 0; i < samples.length; i += 1) {
      samples[i] = (samples[i] ?? 0) * scale;
    }
  }
}
