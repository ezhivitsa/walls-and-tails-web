/**
 * React Top-10 Leaderboard screen rendering 10 fixed numbered rows (`1.`–`10.`)
 * with `-------` / `--/--/----` placeholders and a Back button
 * (`src/ui/components/leaderboard/`).
 */
import { type ReactElement, useMemo, useRef } from 'react';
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
import { useScreenFocus } from 'src/ui/hooks';
import {
  selectLeaderboardCovered,
  selectLeaderboardEntries,
  selectLeaderboardFocusToken,
  selectLeaderboardInert,
  selectLeaderboardVisible,
  selectLocale,
} from 'src/ui/state';
import visuallyHiddenStyles from 'src/ui/styles/visuallyHidden.module.css';
import {
  type LeaderboardRowViewModel,
  projectLeaderboardRows,
} from 'src/ui/utils';

import { SketchButton } from '../button';
import { BackArrowIcon } from '../icons';
import styles from './leaderboardScreen.module.css';

/** Renders the Leaderboard heading and subtitle header block. */
function LeaderboardHeader({
  messages,
}: {
  readonly messages: LeaderboardMessages;
}) {
  return (
    <header className={styles.leaderboard__header}>
      <h1 id={LEADERBOARD_HEADING_ID} className={styles.leaderboard__title}>
        {messages.title}
      </h1>
      <p className={styles.leaderboard__subtitle}>{messages.subtitle}</p>
    </header>
  );
}

/** Renders one numbered score or placeholder row inside the leaderboard. */
function LeaderboardRow({
  row,
  emptyRowLabel,
}: {
  readonly row: LeaderboardRowViewModel;
  readonly emptyRowLabel: string;
}) {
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
        aria-hidden={row.isEmpty || undefined}
      >
        {row.scoreText}
      </span>
      <span
        className={styles.leaderboard__date}
        data-testid={LEADERBOARD_DATE_TEST_ID}
        aria-hidden={row.isEmpty || undefined}
      >
        {row.dateText}
      </span>
      {row.isEmpty && (
        <span className={visuallyHiddenStyles['sr-only']}>{emptyRowLabel}</span>
      )}
    </li>
  );
}

/** Renders the ordered 10-row Top-10 list. */
function LeaderboardList({
  rows,
  ariaLabel,
  emptyRowLabel,
}: {
  readonly rows: readonly LeaderboardRowViewModel[];
  readonly ariaLabel: string;
  readonly emptyRowLabel: string;
}) {
  return (
    <ol
      id={LEADERBOARD_LIST_ELEMENT_ID}
      className={styles.leaderboard__list}
      tabIndex={0}
      aria-label={ariaLabel}
    >
      {rows.map((row) => (
        <LeaderboardRow
          key={row.rank}
          row={row}
          emptyRowLabel={emptyRowLabel}
        />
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

/** Optional props for `LeaderboardScreen` (defaulting to production helpers). */
export interface LeaderboardScreenProps {
  /** Overrideable row projector for direct memoization unit tests. */
  readonly projectRows?: typeof projectLeaderboardRows;
}

/** Renders the hand-drawn notebook Top-10 Leaderboard screen. */
export function LeaderboardScreen({
  projectRows = projectLeaderboardRows,
}: LeaderboardScreenProps = {}): ReactElement {
  const visible = useSelector(selectLeaderboardVisible);
  const entries = useSelector(selectLeaderboardEntries);
  const covered = useSelector(selectLeaderboardCovered);
  const inert = useSelector(selectLeaderboardInert);
  const focusToken = useSelector(selectLeaderboardFocusToken);
  const locale = useSelector(selectLocale);
  const { leaderboard } = getMessages(locale);
  const { onBackToMenu } = useUiCallbacks();
  const backButtonRef = useRef<HTMLButtonElement>(null);

  useScreenFocus({ visible, inert, focusToken, targetRef: backButtonRef });
  const rows = useMemo(
    () => projectRows(entries, locale),
    [entries, locale, projectRows],
  );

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
        <LeaderboardList
          rows={rows}
          ariaLabel={leaderboard.listAriaLabel}
          emptyRowLabel={leaderboard.emptyRowLabel}
        />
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
