/**
 * React Top-10 Leaderboard screen rendering 10 fixed numbered rows (`1.`–`10.`)
 * with `-------` / `--/--/----` placeholders and a Back button
 * (`src/ui/components/leaderboard/`).
 */
import { type RefObject, useEffect, useRef } from 'react';
import { useDispatch, useSelector } from 'react-redux';

import {
  LEADERBOARD_BACK_BUTTON_ID,
  LEADERBOARD_DATE_TEST_ID,
  LEADERBOARD_ELEMENT_ID,
  LEADERBOARD_HEADING_ID,
  LEADERBOARD_LIST_ELEMENT_ID,
  LEADERBOARD_RANK_TEST_ID,
  LEADERBOARD_SCORE_TEST_ID,
} from 'src/domIds';
import {
  selectBusy,
  selectLeaderboardEntries,
  selectLeaderboardFocusToken,
  selectLeaderboardVisible,
  type UiDispatch,
  uiIntentActions,
} from 'src/ui/state';
import {
  type LeaderboardRowViewModel,
  projectLeaderboardRows,
} from 'src/ui/utils';

import { BackArrowIcon } from '../backArrowIcon';
import { SketchButton } from '../button';
import styles from './LeaderboardScreen.module.css';

interface LeaderboardFocusOptions {
  readonly visible: boolean;
  readonly busy: boolean;
  readonly focusToken: number;
  readonly backButtonRef: RefObject<HTMLButtonElement | null>;
}

/** Focuses the Back button once the Leaderboard is visible and non-inert. */
function useLeaderboardFocus(options: LeaderboardFocusOptions): void {
  const { visible, busy, focusToken, backButtonRef } = options;
  const lastFocusTokenRef = useRef(0);

  useEffect(() => {
    if (focusToken <= lastFocusTokenRef.current || !visible || busy) {
      return;
    }
    lastFocusTokenRef.current = focusToken;
    backButtonRef.current?.focus();
  }, [focusToken, visible, busy, backButtonRef]);
}

/** Renders the Leaderboard heading and subtitle header block. */
function LeaderboardHeader() {
  return (
    <header className={styles.leaderboard__header}>
      <h2 id={LEADERBOARD_HEADING_ID} className={styles.leaderboard__title}>
        Leaderboard
      </h2>
      <p className={styles.leaderboard__subtitle}>Top 10 Scores</p>
    </header>
  );
}

/** Renders one numbered score or placeholder row inside the leaderboard. */
function LeaderboardRow({ row }: { readonly row: LeaderboardRowViewModel }) {
  const rowClass = row.isEmpty
    ? `${styles.leaderboard__row} ${styles['leaderboard__row--empty']}`
    : styles.leaderboard__row;
  return (
    <li className={rowClass}>
      <span
        className={styles.leaderboard__rank}
        data-testid={LEADERBOARD_RANK_TEST_ID}
      >
        {row.rankLabel}
      </span>
      <span
        className={styles.leaderboard__score}
        data-testid={LEADERBOARD_SCORE_TEST_ID}
        title={row.isEmpty ? undefined : row.scoreText}
      >
        {row.scoreText}
      </span>
      <span
        className={styles.leaderboard__date}
        data-testid={LEADERBOARD_DATE_TEST_ID}
      >
        {row.dateText}
      </span>
    </li>
  );
}

/** Renders the ordered 10-row Top-10 list. */
function LeaderboardList({
  rows,
}: {
  readonly rows: readonly LeaderboardRowViewModel[];
}) {
  return (
    <ol
      id={LEADERBOARD_LIST_ELEMENT_ID}
      className={styles.leaderboard__list}
      tabIndex={0}
      aria-label="Top 10 scores"
    >
      {rows.map((row) => (
        <LeaderboardRow key={row.rank} row={row} />
      ))}
    </ol>
  );
}

/** Renders the hand-drawn notebook Top-10 Leaderboard screen. */
export function LeaderboardScreen() {
  const visible = useSelector(selectLeaderboardVisible);
  const entries = useSelector(selectLeaderboardEntries);
  const busy = useSelector(selectBusy);
  const focusToken = useSelector(selectLeaderboardFocusToken);
  const dispatch = useDispatch<UiDispatch>();
  const backButtonRef = useRef<HTMLButtonElement>(null);

  useLeaderboardFocus({ visible, busy, focusToken, backButtonRef });
  const rows = projectLeaderboardRows(entries);
  const screenClass = visible
    ? styles.leaderboard
    : `${styles.leaderboard} ${styles['leaderboard--hidden']}`;

  return (
    <section
      id={LEADERBOARD_ELEMENT_ID}
      className={screenClass}
      aria-labelledby={LEADERBOARD_HEADING_ID}
      hidden={!visible}
      inert={busy}
    >
      <div className={styles.leaderboard__panel}>
        <LeaderboardHeader />
        <LeaderboardList rows={rows} />
        <SketchButton
          id={LEADERBOARD_BACK_BUTTON_ID}
          ref={backButtonRef}
          className={styles.leaderboard__back}
          onClick={() => {
            dispatch(uiIntentActions.backToMenuRequested());
          }}
        >
          <BackArrowIcon />
          <span>Main Menu</span>
        </SketchButton>
      </div>
    </section>
  );
}
