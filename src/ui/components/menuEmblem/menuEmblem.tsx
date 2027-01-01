/**
 * Hand-drawn notebook emblem SVG component (`src/ui/components/menuEmblem/`).
 * Keep paths and geometry in sync with `public/favicon.svg` and the inline
 * `#app-loader` SVG in `index.html` (and regenerate `public/icons/*.png` via
 * `scripts/generatePwaIcons.sh` if changed).
 */
import styles from './menuEmblem.module.css';

/** Renders the crossed grid lines and red wall divider inside the emblem. */
function EmblemGrid() {
  return (
    <>
      <path
        d="M35.6 8C36.3 28 35.2 46 36.1 64"
        stroke="var(--color-grid-ink)"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M8 36.2C26 35.4 46 36.7 64 35.8"
        stroke="var(--color-grid-ink)"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M35.8 11C36.4 18 35.4 27 36.2 34.8"
        stroke="var(--color-wall-ink)"
        strokeWidth="3.6"
        strokeLinecap="round"
      />
    </>
  );
}

/** Renders the tail head and AddWall target badge inside the emblem. */
function EmblemTokens() {
  return (
    <>
      <circle
        cx="21.5"
        cy="22"
        r="9.5"
        stroke="var(--color-ink-strong)"
        strokeWidth="2.2"
        fill="var(--color-head-tint)"
      />
      <text
        x="21.5"
        y="26.2"
        textAnchor="middle"
        fill="var(--color-ink-strong)"
        fontSize="12"
        fontWeight="700"
      >
        2
      </text>
      <circle
        cx="50.5"
        cy="50"
        r="9.5"
        stroke="var(--color-target-ink)"
        strokeWidth="2.2"
      />
      <path
        d="M50.5 45.8V54.2M46.3 50H54.7"
        stroke="var(--color-wall-ink)"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </>
  );
}

/** Renders the miniature 2x2 hand-drawn notebook emblem for Walls and Tails. */
export function MenuEmblem() {
  return (
    <svg
      className={styles['menu-emblem']}
      viewBox="0 0 72 72"
      fill="none"
      aria-hidden="true"
    >
      <EmblemGrid />
      <EmblemTokens />
    </svg>
  );
}
