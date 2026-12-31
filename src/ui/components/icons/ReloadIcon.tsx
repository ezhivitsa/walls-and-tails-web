/**
 * Hand-drawn circular restart arrow icon component
 * (`src/ui/components/icons/`).
 */
import type { ReactElement } from 'react';

import styles from './Icons.module.css';

/** Renders the hand-drawn circular restart arrow SVG icon. */
export function ReloadIcon(): ReactElement {
  return (
    <svg
      className={styles.icon}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M24.2 12.6A9.3 9.3 0 1 0 25.1 18.2"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M23.7 13.1A8.8 8.8 0 1 0 24.4 18.5"
        stroke="currentColor"
        strokeWidth="1.1"
        strokeLinecap="round"
        opacity="0.55"
      />
      <path
        d="M20.2 12.7L24.7 13.2L25.4 8.5"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
