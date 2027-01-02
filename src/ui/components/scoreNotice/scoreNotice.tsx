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
import {
  selectCaptureNotice,
  selectLocale,
  selectScoreNoticeVisible,
} from 'src/ui/state';
import visuallyHiddenStyles from 'src/ui/styles/visuallyHidden.module.css';
import {
  formatCaptureNoticeAnnouncement,
  formatCaptureNoticeText,
} from 'src/ui/utils';

import styles from './scoreNotice.module.css';

/** Renders the pointer-transparent capture notice pill and sibling live region. */
export function ScoreNotice(): ReactElement {
  const notice = useSelector(selectCaptureNotice);
  const visible = useSelector(selectScoreNoticeVisible);
  const locale = useSelector(selectLocale);
  const activeNotice = visible ? notice : null;
  const visualText = activeNotice
    ? formatCaptureNoticeText(activeNotice, locale)
    : '';
  const announcement = activeNotice
    ? formatCaptureNoticeAnnouncement(activeNotice, locale)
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
        className={visuallyHiddenStyles['sr-only']}
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {activeNotice !== null ? (
          <span key={activeNotice.token}>{announcement}</span>
        ) : null}
      </p>
    </>
  );
}
