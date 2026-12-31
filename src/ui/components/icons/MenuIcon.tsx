/**
 * Hand-drawn three-line menu icon component (`src/ui/components/icons/`).
 */
import type { ReactElement } from 'react';

import styles from './Icons.module.css';

/** Renders the hand-drawn three-line menu SVG icon. */
export function MenuIcon(): ReactElement {
  return (
    <svg
      className={styles.icon}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M6.8 10.2C12.2 9.6 19.6 10.6 25.2 9.9"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M6.5 16.1C12.4 16.7 19.9 15.6 25.5 16.2"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M7.1 22.2C12.8 21.7 19.3 22.6 24.9 21.9"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}
