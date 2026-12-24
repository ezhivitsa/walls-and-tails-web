/**
 * React Top-10 Leaderboard screen rendering 10 fixed numbered rows (`1.`–`10.`)
 * with `-------` / `--/--/----` placeholders and a Back button
 * (`src/ui/leaderboard/`).
 */
import { type RefObject, useEffect, useRef } from 'react';

import {
  LEADERBOARD_BACK_BUTTON_ID,
  LEADERBOARD_ELEMENT_ID,
  LEADERBOARD_HEADING_ID,
  LEADERBOARD_LIST_ELEMENT_ID,
} from 'src/domIds';
import type { LeaderboardEntry } from 'src/storage';

import { SketchButton } from '../button';
import {
  type LeaderboardRowViewModel,
  projectLeaderboardRows,
} from '../formatting';
import { BackArrowIcon } from './BackArrowIcon';

/** Props controlling the Top-10 Leaderboard overlay and Back focus. */
export interface LeaderboardScreenProps {
  readonly visible: boolean;
  readonly entries: readonly LeaderboardEntry[];
  readonly busy: boolean;
  readonly focusToken: number;
  readonly onBackToMenu: () => void;
}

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
    <header className="leaderboard__header">
      <h2 id={LEADERBOARD_HEADING_ID} className="leaderboard__title">
        Leaderboard
      </h2>
      <p className="leaderboard__subtitle">Top 10 Scores</p>
    </header>
  );
}

/** Renders one numbered score or placeholder row inside the leaderboard. */
function LeaderboardRow({ row }: { readonly row: LeaderboardRowViewModel }) {
  const rowClass = row.isEmpty
    ? 'leaderboard__row leaderboard__row--empty'
    : 'leaderboard__row';
  return (
    <li className={rowClass}>
      <span className="leaderboard__rank">{row.rankLabel}</span>
      <span className="leaderboard__score">{row.scoreText}</span>
      <span className="leaderboard__date">{row.dateText}</span>
    </li>
  );
}

/** Renders the hand-drawn notebook Top-10 Leaderboard screen. */
export function LeaderboardScreen({
  visible,
  entries,
  busy,
  focusToken,
  onBackToMenu,
}: LeaderboardScreenProps) {
  const backButtonRef = useRef<HTMLButtonElement>(null);
  useLeaderboardFocus({ visible, busy, focusToken, backButtonRef });
  const rows = projectLeaderboardRows(entries);

  return (
    <section
      id={LEADERBOARD_ELEMENT_ID}
      className={visible ? 'leaderboard' : 'leaderboard leaderboard--hidden'}
      aria-labelledby={LEADERBOARD_HEADING_ID}
      hidden={!visible}
      inert={busy}
    >
      <div className="leaderboard__panel">
        <LeaderboardHeader />
        <ol id={LEADERBOARD_LIST_ELEMENT_ID} className="leaderboard__list">
          {rows.map((row) => (
            <LeaderboardRow key={row.rank} row={row} />
          ))}
        </ol>
        <SketchButton
          id={LEADERBOARD_BACK_BUTTON_ID}
          ref={backButtonRef}
          className="leaderboard__back"
          onClick={onBackToMenu}
        >
          <BackArrowIcon />
          <span>Main Menu</span>
        </SketchButton>
      </div>
    </section>
  );
}
