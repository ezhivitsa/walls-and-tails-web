/**
 * Hand-drawn notebook gear settings icon component (`src/ui/components/icons/`).
 */
import type { ReactElement } from 'react';

import styles from './icons.module.css';

const GEAR_OUTLINE_PATH =
  'M14.2 5.2L17.8 5.3L18.6 8.1L20.3 8.8L22.4 7.1L24.9 9.7L23.2 11.8' +
  'L23.9 13.5L26.8 14.2L26.7 17.8L23.9 18.6L23.2 20.3L24.9 22.4' +
  'L22.3 24.9L20.2 23.2L18.5 23.9L17.8 26.8L14.2 26.7L13.4 23.9' +
  'L11.7 23.2L9.6 24.9L7.1 22.3L8.8 20.2L8.1 18.5L5.2 17.8L5.3 14.2' +
  'L8.1 13.4L8.8 11.7L7.1 9.6L9.7 7.1L11.8 8.8L13.5 8.1Z';

const GEAR_AXLE_PATH =
  'M16.1 12.1C18.3 12 20 13.8 19.9 16.1C19.8 18.3 18.1 20 15.9 19.9' +
  'C13.7 19.8 12 18.1 12.1 15.9C12.2 13.7 13.9 12.2 16.1 12.1Z';

/** Renders the hand-drawn gear SVG icon for Settings buttons. */
export function SettingsIcon(): ReactElement {
  return (
    <svg
      className={styles.icon}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
    >
      <path
        d={GEAR_OUTLINE_PATH}
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d={GEAR_AXLE_PATH}
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
