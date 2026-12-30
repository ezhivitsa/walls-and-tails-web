/**
 * Out-of-flow turn-driven Stage-Overlay capture score breakdown pill and
 * sibling polite screen-reader announcement region
 * (`src/ui/components/scoreNotice/`).
 */
import type { ReactElement } from 'react';
import { useSelector } from 'react-redux';

import {
  SCORE_NOTICE_ELEMENT_ID,
  SCORE_NOTICE_STATUS_ELEMENT_ID,
} from 'src/domIds';
import { selectCaptureNotice, selectScoreNoticeVisible } from 'src/ui/state';
import {
  formatCaptureNoticeAnnouncement,
  formatCaptureNoticeText,
} from 'src/ui/utils';

import styles from './ScoreNotice.module.css';

/** Renders the pointer-transparent capture notice pill and sibling live region. */
export function ScoreNotice(): ReactElement {
  const notice = useSelector(selectCaptureNotice);
  const visible = useSelector(selectScoreNoticeVisible);
  const activeNotice = visible ? notice : null;
  const visualText = activeNotice ? formatCaptureNoticeText(activeNotice) : '';
  const announcement = activeNotice
    ? formatCaptureNoticeAnnouncement(activeNotice)
    : '';
  const overlayClass = activeNotice
    ? styles['score-notice']
    : `${styles['score-notice']} ${styles['score-notice--hidden']}`;

  return (
    <>
      <div
        id={SCORE_NOTICE_ELEMENT_ID}
        className={overlayClass}
        hidden={activeNotice === null}
        aria-hidden="true"
        data-notice-token={
          activeNotice ? String(activeNotice.token) : undefined
        }
      >
        <span className={styles['score-notice__pill']}>{visualText}</span>
      </div>
      <p
        id={SCORE_NOTICE_STATUS_ELEMENT_ID}
        className={styles['score-notice__sr-only']}
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {announcement}
      </p>
    </>
  );
}
