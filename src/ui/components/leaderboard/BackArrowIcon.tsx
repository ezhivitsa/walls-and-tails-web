/**
 * Hand-drawn left arrow icon shown inside the Leaderboard Back button
 * (`src/ui/components/leaderboard/`).
 */
import styles from './LeaderboardScreen.module.css';

/** Renders the hand-drawn notebook back-arrow SVG icon. */
export function BackArrowIcon() {
  return (
    <svg
      className={styles['leaderboard__back-icon']}
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M22.2 14.1C16.8 13.7 11.4 14.4 6.2 14"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M12.1 8.4L5.9 14.1L12.4 19.7"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
