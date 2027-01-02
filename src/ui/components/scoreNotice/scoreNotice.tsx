/**
 * Out-of-flow turn-driven Stage-Overlay capture score breakdown pill and
 * sibling polite screen-reader announcement region
 * (`src/ui/components/scoreNotice/`).
 */
import { type ReactElement, useEffect, useState } from 'react';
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

interface AnnouncementState {
  readonly prevToken: number | null;
  readonly prevText: string | null;
  /** Token held empty for one animation frame so identical text re-announces. */
  readonly deferredToken: number | null;
}

const INITIAL_ANNOUNCEMENT_STATE: AnnouncementState = {
  prevToken: null,
  prevText: null,
  deferredToken: null,
};

/** Reports whether a new notice repeats the previous live announcement text. */
function shouldDeferAnnouncement(
  state: AnnouncementState,
  token: number | null,
  text: string | null,
): boolean {
  if (token === null || text === null || state.prevToken === null) {
    return false;
  }
  return token !== state.prevToken && text === state.prevText;
}

/**
 * Keeps distinct announcements synchronous while clearing identical
 * back-to-back notices for one animation frame so `aria-atomic` live regions
 * observe a real `text -> '' -> text` transition.
 */
function useLiveAnnouncement(
  token: number | null,
  text: string | null,
): string | null {
  const [state, setState] = useState<AnnouncementState>(
    INITIAL_ANNOUNCEMENT_STATE,
  );

  if (token !== state.prevToken || text !== state.prevText) {
    const deferredToken = shouldDeferAnnouncement(state, token, text)
      ? token
      : null;
    setState({ prevToken: token, prevText: text, deferredToken });
  }

  useEffect(() => {
    const pendingToken = state.deferredToken;
    if (pendingToken === null) {
      return;
    }
    const frameId = requestAnimationFrame(() => {
      setState((current) =>
        current.deferredToken === pendingToken
          ? { ...current, deferredToken: null }
          : current,
      );
    });
    return () => {
      cancelAnimationFrame(frameId);
    };
  }, [state.deferredToken]);

  return state.deferredToken === null ? text : null;
}

/** Renders the pointer-transparent capture notice pill and sibling live region. */
export function ScoreNotice(): ReactElement {
  const notice = useSelector(selectCaptureNotice);
  const visible = useSelector(selectScoreNoticeVisible);
  const locale = useSelector(selectLocale);
  const activeNotice = visible ? notice : null;
  const visualText = activeNotice
    ? formatCaptureNoticeText(activeNotice, locale)
    : '';
  const activeToken = activeNotice?.token ?? null;
  const activeAnnouncement = activeNotice
    ? formatCaptureNoticeAnnouncement(activeNotice, locale)
    : null;
  const liveAnnouncement = useLiveAnnouncement(activeToken, activeAnnouncement);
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
        {liveAnnouncement !== null ? (
          <span key={activeToken}>{liveAnnouncement}</span>
        ) : null}
      </p>
    </>
  );
}
