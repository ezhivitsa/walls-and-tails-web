/**
 * Unit tests for pure stationery SFX recipes and deterministic noise synthesis
 * (`src/audio/soundRecipes.ts`).
 */
import { describe, expect, it } from 'bun:test';

import {
  buildSoundRecipe,
  CATEGORY_COOLDOWN_MS,
  fillStationeryNoiseBuffer,
  MAX_ACTIVE_VOICES,
  MIN_RAMP_GAIN,
  NOISE_BUFFER_DURATION_SEC,
  type NoiseVoiceRecipe,
  SoundVoiceKind,
  type ToneVoiceRecipe,
} from './soundRecipes';
import { SoundCategory, type SoundEvent, SoundEventType } from './types';

function getToneVoices(event: SoundEvent): readonly ToneVoiceRecipe[] {
  return buildSoundRecipe(event).voices.filter(
    (voice): voice is ToneVoiceRecipe => voice.kind === SoundVoiceKind.TONE,
  );
}

function getNoiseVoices(event: SoundEvent): readonly NoiseVoiceRecipe[] {
  return buildSoundRecipe(event).voices.filter(
    (voice): voice is NoiseVoiceRecipe => voice.kind === SoundVoiceKind.NOISE,
  );
}

interface RecipeEventCase {
  readonly label: string;
  readonly event: SoundEvent;
  readonly toneCount: number;
  readonly noiseCount: number;
}

const RECIPE_EVENT_CASES: readonly RecipeEventCase[] = [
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
    label: 'CAPTURE (-1 wall)',
    event: {
      type: SoundEventType.CAPTURE,
      addedWallCount: 0,
      removedWallCount: 1,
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
    label: 'CAPTURE (wallAddNoOp)',
    event: {
      type: SoundEventType.CAPTURE,
      addedWallCount: 0,
      removedWallCount: 0,
    },
    toneCount: 2,
    noiseCount: 0,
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

function assertFiniteVoiceBounds(voice: ToneVoiceRecipe | NoiseVoiceRecipe) {
  expect(Number.isFinite(voice.delaySec)).toBe(true);
  expect(voice.delaySec).toBeGreaterThanOrEqual(0);
  expect(Number.isFinite(voice.durationSec)).toBe(true);
  expect(voice.durationSec).toBeGreaterThan(0);
  expect(Number.isFinite(voice.attackSec)).toBe(true);
  expect(voice.attackSec).toBeGreaterThan(0);
  expect(Number.isFinite(voice.peakGain)).toBe(true);
  expect(voice.peakGain).toBeGreaterThan(MIN_RAMP_GAIN);
  expect(voice.peakGain).toBeLessThanOrEqual(1);
}

function assertToneVoiceBounds(tone: ToneVoiceRecipe) {
  assertFiniteVoiceBounds(tone);
  expect(Number.isFinite(tone.startFreqHz)).toBe(true);
  expect(tone.startFreqHz).toBeGreaterThan(0);
  expect(Number.isFinite(tone.endFreqHz)).toBe(true);
  expect(tone.endFreqHz).toBeGreaterThan(0);
  if (tone.filter) {
    expect(Number.isFinite(tone.filter.startFreqHz)).toBe(true);
    expect(tone.filter.startFreqHz).toBeGreaterThan(0);
    expect(Number.isFinite(tone.filter.endFreqHz)).toBe(true);
    expect(tone.filter.endFreqHz).toBeGreaterThan(0);
    expect(Number.isFinite(tone.filter.q)).toBe(true);
    expect(tone.filter.q).toBeGreaterThan(0);
  }
}

function assertNoiseVoiceBounds(noise: NoiseVoiceRecipe) {
  assertFiniteVoiceBounds(noise);
  expect(Number.isFinite(noise.bufferOffsetSec)).toBe(true);
  expect(noise.bufferOffsetSec).toBeGreaterThanOrEqual(0);
  expect(noise.bufferOffsetSec).toBeLessThan(NOISE_BUFFER_DURATION_SEC);
  expect(Number.isFinite(noise.playbackRate)).toBe(true);
  expect(noise.playbackRate).toBeGreaterThan(0);
  expect(Number.isFinite(noise.filter.startFreqHz)).toBe(true);
  expect(noise.filter.startFreqHz).toBeGreaterThan(0);
  expect(Number.isFinite(noise.filter.endFreqHz)).toBe(true);
  expect(noise.filter.endFreqHz).toBeGreaterThan(0);
  expect(Number.isFinite(noise.filter.q)).toBe(true);
  expect(noise.filter.q).toBeGreaterThan(0);
}

describe('buildSoundRecipe', () => {
  for (const { label, event, toneCount, noiseCount } of RECIPE_EVENT_CASES) {
    it(`maps ${label} to expected positive-gain, finite, bounded voice layers`, () => {
      const recipe = buildSoundRecipe(event);
      const tones = getToneVoices(event);
      const noises = getNoiseVoices(event);

      expect(recipe.voices).toHaveLength(toneCount + noiseCount);
      expect(recipe.voices.length).toBeLessThanOrEqual(MAX_ACTIVE_VOICES);
      expect(recipe.cooldownMs).toBeGreaterThanOrEqual(40);
      expect(recipe.cooldownMs).toBeLessThanOrEqual(65);
      expect(tones).toHaveLength(toneCount);
      expect(noises).toHaveLength(noiseCount);

      for (const tone of tones) {
        assertToneVoiceBounds(tone);
      }
      for (const noise of noises) {
        assertNoiseVoiceBounds(noise);
      }
    });
  }

  it('gives wrapped steps a distinct pitch nuance over ordinary steps', () => {
    const normalTone = getToneVoices({
      type: SoundEventType.STEP,
      wrapped: false,
    })[0];
    const wrappedTone = getToneVoices({
      type: SoundEventType.STEP,
      wrapped: true,
    })[0];
    const normalNoise = getNoiseVoices({
      type: SoundEventType.STEP,
      wrapped: false,
    })[0];
    const wrappedNoise = getNoiseVoices({
      type: SoundEventType.STEP,
      wrapped: true,
    })[0];

    expect(normalTone).toBeDefined();
    expect(wrappedTone).toBeDefined();
    expect(normalNoise).toBeDefined();
    expect(wrappedNoise).toBeDefined();
    if (!normalTone || !wrappedTone || !normalNoise || !wrappedNoise) {
      return;
    }

    expect(wrappedTone.startFreqHz).toBeGreaterThan(normalTone.startFreqHz);
    expect(wrappedNoise.filter.startFreqHz).toBeGreaterThan(
      normalNoise.filter.startFreqHz,
    );
  });

  it('keeps blocked moves audibly lower and muted compared to normal steps', () => {
    const stepEvent: SoundEvent = { type: SoundEventType.STEP, wrapped: false };
    const stepRecipe = buildSoundRecipe(stepEvent);
    const blockedRecipe = buildSoundRecipe({ type: SoundEventType.BLOCKED });
    const stepTone = getToneVoices(stepEvent)[0];
    const blockedTone = getToneVoices({ type: SoundEventType.BLOCKED })[0];

    expect(stepRecipe.category).toBe(SoundCategory.STEP);
    expect(blockedRecipe.category).toBe(SoundCategory.BLOCKED);
    expect(stepTone).toBeDefined();
    expect(blockedTone).toBeDefined();
    if (!stepTone || !blockedTone) {
      return;
    }

    expect(blockedTone.startFreqHz).toBeLessThan(stepTone.startFreqHz);
    expect(blockedTone.endFreqHz).toBeLessThan(stepTone.endFreqHz);
  });

  it('adds a micro-staggered wall scratch for +1 wall capture', () => {
    const event: SoundEvent = {
      type: SoundEventType.CAPTURE,
      addedWallCount: 1,
      removedWallCount: 0,
    };
    const tones = getToneVoices(event);
    const noises = getNoiseVoices(event);

    expect(tones).toHaveLength(2);
    expect(noises).toHaveLength(1);
    const scratch = noises[0];
    expect(scratch).toBeDefined();
    if (!scratch) {
      return;
    }
    expect(scratch.delaySec).toBeGreaterThanOrEqual(0.05);
    expect(scratch.delaySec).toBeLessThanOrEqual(0.07);
    expect(scratch.filter.endFreqHz).toBeGreaterThan(
      scratch.filter.startFreqHz,
    );
  });

  it('adds one or two staggered eraser swishes for -1 and -2 wall captures', () => {
    const singleRemoveNoises = getNoiseVoices({
      type: SoundEventType.CAPTURE,
      addedWallCount: 0,
      removedWallCount: 1,
    });
    const doubleRemoveNoises = getNoiseVoices({
      type: SoundEventType.CAPTURE,
      addedWallCount: 0,
      removedWallCount: 2,
    });

    expect(singleRemoveNoises).toHaveLength(1);
    expect(doubleRemoveNoises).toHaveLength(2);
    const primary = singleRemoveNoises[0];
    const secondary = doubleRemoveNoises[1];
    expect(primary).toBeDefined();
    expect(secondary).toBeDefined();
    if (!primary || !secondary) {
      return;
    }
    expect(primary.delaySec).toBeGreaterThanOrEqual(0.05);
    expect(primary.delaySec).toBeLessThanOrEqual(0.07);
    // Eraser sweeps downward in pitch, distinguishing it from an upward pen scratch.
    expect(primary.filter.endFreqHz).toBeLessThan(primary.filter.startFreqHz);
    expect(secondary.delaySec).toBeGreaterThan(primary.delaySec);
  });

  it('omits wall scratch and eraser swish on wallAddNoOp captures (0 added, 0 removed)', () => {
    const noOpEvent: SoundEvent = {
      type: SoundEventType.CAPTURE,
      addedWallCount: 0,
      removedWallCount: 0,
    };
    const invalidCountEvent: SoundEvent = {
      type: SoundEventType.CAPTURE,
      addedWallCount: -2,
      removedWallCount: Number.NaN,
    };

    expect(getToneVoices(noOpEvent)).toHaveLength(2);
    expect(getNoiseVoices(noOpEvent)).toHaveLength(0);
    expect(getToneVoices(invalidCountEvent)).toHaveLength(2);
    expect(getNoiseVoices(invalidCountEvent)).toHaveLength(0);
  });

  it('keeps 0-step reset distinct from capture with a neutral brush sweep', () => {
    const resetRecipe = buildSoundRecipe({
      type: SoundEventType.ZERO_STEP_RESET,
    });
    const captureTones = getToneVoices({
      type: SoundEventType.CAPTURE,
      addedWallCount: 0,
      removedWallCount: 0,
    });
    const resetTones = getToneVoices({ type: SoundEventType.ZERO_STEP_RESET });
    const resetNoises = getNoiseVoices({
      type: SoundEventType.ZERO_STEP_RESET,
    });

    expect(resetRecipe.category).toBe(SoundCategory.RESET);
    expect(resetNoises).toHaveLength(1);
    expect(resetTones).toHaveLength(1);
    expect(resetTones[0]?.startFreqHz).toBeLessThan(
      captureTones[0]?.startFreqHz ?? 0,
    );
  });

  it('trails the Game Over resolving cadence by ~80ms behind the final step', () => {
    const recipe = buildSoundRecipe({ type: SoundEventType.GAME_OVER });
    const tones = getToneVoices({ type: SoundEventType.GAME_OVER });

    expect(recipe.category).toBe(SoundCategory.GAME_OVER);
    expect(tones).toHaveLength(2);
    expect(tones[0]?.delaySec).toBeCloseTo(0.08, /* numDigits= */ 4);
    expect(tones[1]?.delaySec).toBeGreaterThan(tones[0]?.delaySec ?? 0);
    // Descending cadence resolves downward.
    expect(tones[1]?.startFreqHz).toBeLessThan(tones[0]?.startFreqHz ?? 0);
  });

  it('defines a short toggle-on confirmation tick in its own category', () => {
    const recipe = buildSoundRecipe({ type: SoundEventType.TOGGLE_ON });

    expect(recipe.category).toBe(SoundCategory.TOGGLE);
    expect(recipe.cooldownMs).toBe(CATEGORY_COOLDOWN_MS[SoundCategory.TOGGLE]);
    expect(recipe.voices).toHaveLength(2);
  });
});

describe('fillStationeryNoiseBuffer', () => {
  it('generates deterministic, non-silent pink/brown noise normalized within [-1, 1]', () => {
    const first = new Float32Array(2048);
    const second = new Float32Array(2048);

    fillStationeryNoiseBuffer(first);
    fillStationeryNoiseBuffer(second);

    expect(Array.from(first)).toEqual(Array.from(second));

    let maxAbs = 0;
    let sumSq = 0;
    for (const sample of first) {
      expect(Number.isFinite(sample)).toBe(true);
      maxAbs = Math.max(maxAbs, Math.abs(sample));
      sumSq += sample * sample;
    }
    expect(maxAbs).toBeGreaterThan(0.9);
    expect(maxAbs).toBeLessThanOrEqual(1);
    expect(Math.sqrt(sumSq / first.length)).toBeGreaterThan(0.05);
  });

  it('handles an empty buffer cleanly without throwing', () => {
    const empty = new Float32Array(0);
    expect(() => fillStationeryNoiseBuffer(empty)).not.toThrow();
  });
});
