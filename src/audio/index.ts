/**
 * Narrow public barrel for the zero-asset Web Audio stationery SFX synthesizer
 * and synchronous sound preference slice (`src/audio/`).
 */
export {
  createBrowserAudioContext,
  createBrowserSoundPlayer,
  createBrowserSoundPreferenceStore,
  resolveBrowserAudioSession,
  resolveBrowserLocalStorage,
  resolveBrowserVisibilityDocument,
} from './browserAudioAdapter';
export {
  createSoundPreferenceStore,
  SOUND_PREFERENCE_STORAGE_KEY,
} from './soundPreference';
export {
  buildSoundRecipe,
  CATEGORY_COOLDOWN_MS,
  fillStationeryNoiseBuffer,
  FilterType,
  MAX_ACTIVE_VOICES,
  MIN_RAMP_GAIN,
  NOISE_BUFFER_DURATION_SEC,
  type NoiseVoiceRecipe,
  OscillatorWaveform,
  type SoundCueRecipe,
  SoundVoiceKind,
  type SoundVoiceRecipe,
  type ToneVoiceRecipe,
  VOICE_STOP_PAD_SEC,
  type VoiceFilterSpec,
} from './soundRecipes';
export {
  type AudioBufferLike,
  type AudioBufferSourceNodeLike,
  AudioContextLifecycleState,
  type AudioContextLike,
  type AudioEndedHandler,
  type AudioNodeLike,
  type AudioParamLike,
  type AudioSessionLike,
  type BiquadFilterNodeLike,
  type BlockedSoundEvent,
  type CaptureSoundEvent,
  type CreateBrowserSoundPlayerOptions,
  type DynamicsCompressorNodeLike,
  type GainNodeLike,
  type GameOverSoundEvent,
  type KeyValueStorage,
  type OscillatorNodeLike,
  SoundCategory,
  type SoundEvent,
  SoundEventType,
  type SoundPlayer,
  type SoundPreferenceStore,
  type StepSoundEvent,
  type ToggleOnSoundEvent,
  type VisibilityDocumentLike,
  type WebAudioSoundPlayerOptions,
  type ZeroStepResetSoundEvent,
} from './types';
export {
  createWebAudioSoundPlayer,
  WebAudioSoundPlayer,
} from './webAudioSoundPlayer';
