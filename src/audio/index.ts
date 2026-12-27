/**
 * Narrow public barrel for the zero-asset Web Audio stationery SFX synthesizer
 * and synchronous sound preference slice (`src/audio/`).
 */
export {
  createBrowserSoundPlayer,
  createBrowserSoundPreferenceStore,
} from './browserAudioAdapter';
export {
  type CreateBrowserSoundPlayerOptions,
  type SoundEvent,
  SoundEventType,
  type SoundPlayer,
  type SoundPreferenceStore,
} from './types';
