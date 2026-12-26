/**
 * Hand-drawn question-mark Board Guide icon component
 * (`src/ui/components/hintIcon/`).
 */
import type { ReactElement } from 'react';

import styles from './HintIcon.module.css';

const QUESTION_MARK_PRIMARY =
  'M11.6 11.4C11.9 8.2 14.1 6.7 16.5 6.8C19.4 6.9 21.1 8.8 20.8 11.4' +
  'C20.5 13.7 18.6 14.7 17 15.8C16.2 16.4 15.9 17.3 16 19.3';

const QUESTION_MARK_RETRACE =
  'M12.1 11.1C12.5 8.6 14.3 7.2 16.4 7.3C18.9 7.4 20.5 9.1 20.2 11.3' +
  'C19.9 13.3 18.2 14.3 16.7 15.4C15.9 16 15.6 17.1 15.7 18.9';

const QUESTION_MARK_DOT =
  'M15.9 22.8C16.7 22.8 17.2 23.4 17.1 24.1C17 24.8 16.3 25.2 15.6 25.1' +
  'C14.9 25 14.5 24.4 14.7 23.7C14.8 23.1 15.3 22.8 15.9 22.8Z';

/** Renders the hand-drawn question-mark SVG icon for the Board Guide button. */
export function HintIcon(): ReactElement {
  return (
    <svg
      className={styles['hint-icon']}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
    >
      <path
        d={QUESTION_MARK_PRIMARY}
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d={QUESTION_MARK_RETRACE}
        stroke="currentColor"
        strokeWidth="1.1"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity="0.55"
      />
      <path d={QUESTION_MARK_DOT} fill="currentColor" />
    </svg>
  );
}
