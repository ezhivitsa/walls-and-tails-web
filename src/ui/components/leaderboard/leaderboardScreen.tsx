/**
 * React Top-10 Leaderboard screen rendering 10 fixed numbered rows (`1.`–`10.`)
 * with `-------` / `--/--/----` placeholders and a Back button
 * (`src/ui/components/leaderboard/`).
 */
import { type RefObject, useEffect, useRef } from 'react';
import { useSelector } from 'react-redux';

import {
  LEADERBOARD_BACK_BUTTON_ID,
  LEADERBOARD_DATE_TEST_ID,
  LEADERBOARD_ELEMENT_ID,
  LEADERBOARD_HEADING_ID,
  LEADERBOARD_LIST_ELEMENT_ID,
  LEADERBOARD_RANK_TEST_ID,
  LEADERBOARD_SCORE_TEST_ID,
} from 'src/domIds';
import { getMessages, type LeaderboardMessages } from 'src/i18n';
import { useUiCallbacks } from 'src/ui/context';
import {
  selectLeaderboardCovered,
  selectLeaderboardEntries,
  selectLeaderboardFocusToken,
  selectLeaderboardInert,
  selectLeaderboardVisible,
  selectLocale,
} from 'src/ui/state';
import {
  type LeaderboardRowViewModel,
  projectLeaderboardRows,
} from 'src/ui/utils';

import { SketchButton } from '../button';
import { BackArrowIcon } from '../icons';
import styles from './leaderboardScreen.module.css';

interface LeaderboardFocusOptions {
  readonly visible: boolean;
  readonly inert: boolean;
  readonly focusToken: number;
  readonly backButtonRef: RefObject<HTMLButtonElement | null>;
}

/** Focuses the Back button once the Leaderboard is visible and non-inert. */
function useLeaderboardFocus(options: LeaderboardFocusOptions): void {
  const { visible, inert, focusToken, backButtonRef } = options;
  const lastFocusTokenRef = useRef(0);

  useEffect(() => {
    if (focusToken <= lastFocusTokenRef.current || !visible || inert) {
      return;
    }
    lastFocusTokenRef.current = focusToken;
    backButtonRef.current?.focus();
  }, [focusToken, visible, inert, backButtonRef]);
}

/** Renders the Leaderboard heading and subtitle header block. */
function LeaderboardHeader({
  messages,
}: {
  readonly messages: LeaderboardMessages;
}) {
  return (
    <header className={styles.leaderboard__header}>
      <h2 id={LEADERBOARD_HEADING_ID} className={styles.leaderboard__title}>
        {messages.title}
      </h2>
      <p className={styles.leaderboard__subtitle}>{messages.subtitle}</p>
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
  ariaLabel,
}: {
  readonly rows: readonly LeaderboardRowViewModel[];
  readonly ariaLabel: string;
}) {
  return (
    <ol
      id={LEADERBOARD_LIST_ELEMENT_ID}
      className={styles.leaderboard__list}
      tabIndex={0}
      aria-label={ariaLabel}
    >
      {rows.map((row) => (
        <LeaderboardRow key={row.rank} row={row} />
      ))}
    </ol>
  );
}

/** Builds BEM class names for the outer Leaderboard overlay section. */
function buildLeaderboardClass(visible: boolean): string {
  return visible
    ? styles.leaderboard
    : `${styles.leaderboard} ${styles['leaderboard--hidden']}`;
}

/** Renders the hand-drawn notebook Top-10 Leaderboard screen. */
export function LeaderboardScreen() {
  const visible = useSelector(selectLeaderboardVisible);
  const entries = useSelector(selectLeaderboardEntries);
  const covered = useSelector(selectLeaderboardCovered);
  const inert = useSelector(selectLeaderboardInert);
  const focusToken = useSelector(selectLeaderboardFocusToken);
  const locale = useSelector(selectLocale);
  const { leaderboard } = getMessages(locale);
  const { onBackToMenu } = useUiCallbacks();
  const backButtonRef = useRef<HTMLButtonElement>(null);

  useLeaderboardFocus({ visible, inert, focusToken, backButtonRef });
  const rows = projectLeaderboardRows(entries, locale);

  return (
    <section
      id={LEADERBOARD_ELEMENT_ID}
      className={buildLeaderboardClass(visible)}
      aria-labelledby={LEADERBOARD_HEADING_ID}
      hidden={!visible}
      inert={inert}
      aria-hidden={covered || undefined}
    >
      <div className={styles.leaderboard__panel}>
        <LeaderboardHeader messages={leaderboard} />
        <LeaderboardList rows={rows} ariaLabel={leaderboard.listAriaLabel} />
        <SketchButton
          id={LEADERBOARD_BACK_BUTTON_ID}
          ref={backButtonRef}
          className={styles.leaderboard__back}
          onClick={onBackToMenu}
        >
          <BackArrowIcon />
          <span>{leaderboard.backToMenu}</span>
        </SketchButton>
      </div>
    </section>
  );
}
