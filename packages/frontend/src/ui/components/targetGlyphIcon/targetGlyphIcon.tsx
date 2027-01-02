/**
 * Pure leaf hand-drawn target pickup SVG badge component
 * (`src/ui/components/targetGlyphIcon/`).
 *
 * Mirrors the four canvas target glyphs (`+`, `-`, `-+`, `+ / --`) in
 * `src/renderer/entities/target/targetRenderer.ts` using only existing
 * `src/styles/main.css` ink custom properties so `src/ui` stays strictly
 * independent of `src/renderer`.
 */
import type { ReactElement } from 'react';

import { TargetType } from '@walls-and-tails/shared/game';

import styles from './targetGlyphIcon.module.css';

enum GlyphInk {
  WALL = 'var(--color-wall-ink)',
  TAIL = 'var(--color-ink-strong)',
}

interface GlyphStroke {
  readonly d: string;
  readonly ink: GlyphInk;
}

const TARGET_RING_PRIMARY =
  'M16.1 4.3C22.6 4.2 27.8 9.4 27.7 15.9C27.6 22.5 22.5 27.7 15.9 27.6' +
  'C9.4 27.5 4.3 22.6 4.4 16.1C4.5 9.5 9.6 4.4 16.1 4.3Z';

const TARGET_RING_RETRACE =
  'M15.8 4.8C22.1 4.6 27.3 9.7 27.2 16.2C27.1 22.3 22.2 27.2 16.2 27.1' +
  'C9.9 27 4.8 22.2 4.9 15.8C5 9.7 9.9 4.9 15.8 4.8Z';

/** Centered red `+` glyph strokes for `TargetType.ADD_WALL`. */
const ADD_WALL_STROKES: readonly GlyphStroke[] = [
  { d: 'M11 16.1C14.3 15.8 17.7 16.2 21 15.9', ink: GlyphInk.WALL },
  { d: 'M16.1 11C15.9 14.3 16.2 17.7 15.9 21', ink: GlyphInk.WALL },
];

/** Centered red `-` glyph stroke for `TargetType.REMOVE_WALL`. */
const REMOVE_WALL_STROKES: readonly GlyphStroke[] = [
  { d: 'M10.7 16.1C14.2 15.8 17.8 16.3 21.3 15.9', ink: GlyphInk.WALL },
];

/** Left charcoal `-` and right red `+` for `TargetType.REMOVE_TAIL_ADD_WALL`. */
const REMOVE_TAIL_ADD_WALL_STROKES: readonly GlyphStroke[] = [
  { d: 'M8.2 16.1C9.7 15.9 11.3 16.2 12.8 15.9', ink: GlyphInk.TAIL },
  { d: 'M17.2 16.1C19.1 15.9 21.1 16.2 23 15.9', ink: GlyphInk.WALL },
  { d: 'M20.2 13C20 15 20.3 17 20 19', ink: GlyphInk.WALL },
];

/** Top charcoal `+` and two bottom red `-` for `ADD_TAIL_REMOVE_TWO_WALL`. */
const ADD_TAIL_REMOVE_TWO_WALL_STROKES: readonly GlyphStroke[] = [
  { d: 'M13.3 12.2C15.1 12 16.9 12.3 18.7 12', ink: GlyphInk.TAIL },
  { d: 'M16.1 9.4C15.9 11.2 16.2 13 15.9 14.8', ink: GlyphInk.TAIL },
  { d: 'M9.5 20C11 19.8 12.6 20.1 14.1 19.8', ink: GlyphInk.WALL },
  { d: 'M17.9 20C19.4 19.8 21 20.1 22.5 19.8', ink: GlyphInk.WALL },
];

/** Props for the pure leaf `TargetGlyphIcon` SVG badge component. */
export interface TargetGlyphIconProps {
  /** Target pickup type whose green ring and interior glyph to render. */
  readonly targetType: TargetType;
  /** Optional accessible label; omit or leave blank when decorative. */
  readonly label?: string;
  /** Optional caller CSS class appended to the scoped icon class. */
  readonly className?: string;
}

/** Resolves the color-coded interior glyph strokes for a `TargetType`. */
function getGlyphStrokes(targetType: TargetType): readonly GlyphStroke[] {
  switch (targetType) {
    case TargetType.ADD_WALL:
      return ADD_WALL_STROKES;
    case TargetType.REMOVE_WALL:
      return REMOVE_WALL_STROKES;
    case TargetType.REMOVE_TAIL_ADD_WALL:
      return REMOVE_TAIL_ADD_WALL_STROKES;
    case TargetType.ADD_TAIL_REMOVE_TWO_WALL:
      return ADD_TAIL_REMOVE_TWO_WALL_STROKES;
    default: {
      const unexpected: never = targetType;
      throw new RangeError(`Unexpected target type: ${String(unexpected)}`);
    }
  }
}

/** Merges the scoped root class with an optional caller-supplied class name. */
function buildIconClassName(className: string | undefined): string {
  const extraClass = className?.trim();
  return extraClass
    ? `${styles['target-glyph-icon']} ${extraClass}`
    : styles['target-glyph-icon'];
}

/** Renders the double-pass hand-drawn green outer target ring. */
function TargetRing() {
  return (
    <>
      <path
        d={TARGET_RING_PRIMARY}
        stroke="var(--color-target-ink)"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d={TARGET_RING_RETRACE}
        stroke="var(--color-target-ink)"
        strokeWidth="1.1"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity="0.45"
      />
    </>
  );
}

/** Renders a hand-drawn inline SVG badge for any Walls and Tails target type. */
export function TargetGlyphIcon({
  targetType,
  label,
  className,
}: TargetGlyphIconProps): ReactElement {
  const strokes = getGlyphStrokes(targetType);
  const trimmedLabel = label?.trim() ?? '';
  const isDecorative = trimmedLabel.length === 0;

  return (
    <svg
      className={buildIconClassName(className)}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden={isDecorative ? true : undefined}
      role={isDecorative ? undefined : 'img'}
      aria-label={isDecorative ? undefined : trimmedLabel}
    >
      <TargetRing />
      {strokes.map((stroke) => (
        <path
          key={stroke.d}
          d={stroke.d}
          stroke={stroke.ink}
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      ))}
    </svg>
  );
}
