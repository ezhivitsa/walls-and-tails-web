/**
 * Hand-drawn SVG icons rendered inside the live Game HUD buttons
 * (`src/ui/components/hud/`).
 */
import styles from './GameHud.module.css';

/** Hand-drawn circular restart arrow icon for the HUD Reload button. */
export function ReloadIcon() {
  return (
    <svg
      className={styles.hud__icon}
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

/** Hand-drawn three-line menu icon for the HUD Main Menu button. */
export function MenuIcon() {
  return (
    <svg
      className={styles.hud__icon}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M6.8 10.2C12.2 9.6 19.6 10.6 25.2 9.9"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M6.5 16.1C12.4 16.7 19.9 15.6 25.5 16.2"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M7.1 22.2C12.8 21.7 19.3 22.6 24.9 21.9"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}
