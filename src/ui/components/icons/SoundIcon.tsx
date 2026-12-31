/**
 * Hand-drawn notebook speaker sound-toggle icon component
 * (`src/ui/components/icons/`).
 *
 * Differentiates sound ON (speaker + twin sound waves) from sound OFF
 * (speaker + bold diagonal slash) strictly by geometry rather than opacity
 * or color alone.
 */
import type { ReactElement } from 'react';

import styles from './Icons.module.css';

/** Static accessible label shared by HUD and Main Menu sound toggle buttons. */
export const SOUND_TOGGLE_LABEL = 'Sound effects';

/** Data attribute naming the active geometry branch inside `SoundIcon`. */
export const SOUND_GEOMETRY_ATTRIBUTE = 'data-sound-geometry';

/** Geometry branch rendered by `SoundIcon` to distinguish ON vs. OFF by shape. */
export enum SoundIconGeometry {
  WAVES = 'waves',
  SLASH = 'slash',
}

/** Props accepted by the pure leaf `SoundIcon` component. */
export interface SoundIconProps {
  /** Whether sound effects are enabled (`true` = waves, `false` = slash). */
  readonly enabled: boolean;
}

const SPEAKER_PRIMARY =
  'M6.5 13.1C7.8 12.9 9.1 13 10.4 12.8L15.4 8.3' +
  'C15.6 13.4 15.3 18.6 15.5 23.7L10.3 19.2' +
  'C9 19.3 7.7 19.1 6.4 19.2C6.3 17.2 6.6 15.1 6.5 13.1Z';

const SPEAKER_RETRACE =
  'M6.9 13.5L10.6 13.2L15.1 9.1L15.1 22.9L10.5 18.8L6.8 18.9Z';

const WAVE_INNER = 'M19.2 12.3C21.3 14.3 21.3 17.7 19.2 19.7';

const WAVE_OUTER = 'M22.5 9.1C25.9 12.7 25.9 19.3 22.5 22.9';

const MUTED_SLASH_PRIMARY = 'M6.6 7.1C12.9 13.1 19.1 19.1 25.4 25.1';

const MUTED_SLASH_RETRACE = 'M7.2 6.6C13.3 12.6 19.5 18.7 25.7 24.5';

/** Renders the double-pass hand-drawn speaker cone outline. */
function SpeakerCone(): ReactElement {
  return (
    <>
      <path
        d={SPEAKER_PRIMARY}
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d={SPEAKER_RETRACE}
        stroke="currentColor"
        strokeWidth="1.1"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity="0.55"
      />
    </>
  );
}

/** Renders twin curved notebook sound wave arcs for the enabled state. */
function SoundWaves(): ReactElement {
  return (
    <g data-sound-geometry={SoundIconGeometry.WAVES}>
      <path
        d={WAVE_INNER}
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d={WAVE_OUTER}
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </g>
  );
}

/** Renders a bold diagonal slash across the speaker for the muted state. */
function MutedSlash(): ReactElement {
  return (
    <g data-sound-geometry={SoundIconGeometry.SLASH}>
      <path
        d={MUTED_SLASH_PRIMARY}
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
      <path
        d={MUTED_SLASH_RETRACE}
        stroke="currentColor"
        strokeWidth="1.1"
        strokeLinecap="round"
        opacity="0.55"
      />
    </g>
  );
}

/** Renders the hand-drawn speaker SVG icon with ON waves or OFF bold slash. */
export function SoundIcon({ enabled }: SoundIconProps): ReactElement {
  return (
    <svg
      className={styles.icon}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
    >
      <SpeakerCone />
      {enabled ? <SoundWaves /> : <MutedSlash />}
    </svg>
  );
}
