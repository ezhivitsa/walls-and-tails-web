/**
 * Narrow public barrel for the zero-asset Web Audio stationery SFX synthesizer
 * slice (`src/audio/`).
 */
export { createBrowserSoundPlayer } from './browserAudioAdapter';
export { bindSoundGestureUnlock } from './gestureUnlock';
export {
  type CreateBrowserSoundPlayerOptions,
  type GestureUnlockEventType,
  type GestureUnlockListenerOptions,
  type GestureUnlockTarget,
  type SoundEvent,
  SoundEventType,
  type SoundPlayer,
} from './types';
