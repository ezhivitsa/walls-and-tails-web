/**
 * Unit tests for `TargetGlyphIcon` and cross-barrel `TargetType` exhaustiveness
 * across `TargetGlyphIcon` and `src/ui/utils/boardHint.ts`.
 */
import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';
import { render, screen } from '@testing-library/react';

import {
  INITIAL_START_STEPS,
  TARGET_TYPES,
  TargetType,
} from '@walls-and-tails/shared/game';

import {
  buildTargetLegend,
  describeTargetType,
  projectBoardHint,
} from 'src/ui/utils';

import { TargetGlyphIcon } from './targetGlyphIcon';
import styles from './targetGlyphIcon.module.css';

interface TargetGlyphExpectation {
  readonly targetType: TargetType;
  readonly wallStrokeCount: number;
  readonly tailStrokeCount: number;
}

const TARGET_RING_STROKE_COUNT = 2;

const TARGET_GLYPH_CASES: readonly TargetGlyphExpectation[] = [
  {
    targetType: TargetType.ADD_WALL,
    wallStrokeCount: 2,
    tailStrokeCount: 0,
  },
  {
    targetType: TargetType.REMOVE_WALL,
    wallStrokeCount: 1,
    tailStrokeCount: 0,
  },
  {
    targetType: TargetType.REMOVE_TAIL_ADD_WALL,
    wallStrokeCount: 2,
    tailStrokeCount: 1,
  },
  {
    targetType: TargetType.ADD_TAIL_REMOVE_TWO_WALL,
    wallStrokeCount: 2,
    tailStrokeCount: 2,
  },
];

/** Queries the single rendered `<svg>` element or throws loudly. */
function getRenderedSvg(container: HTMLElement): SVGSVGElement {
  const svg = container.querySelector('svg');
  if (!svg) {
    throw new Error('Expected rendered <svg> element.');
  }
  return svg;
}

/** Counts `<path>` children matching a specific CSS custom property stroke. */
function countPathsByStroke(svg: SVGSVGElement, stroke: string): number {
  return svg.querySelectorAll(`path[stroke="${stroke}"]`).length;
}

describe('TargetGlyphIcon', () => {
  afterEach(() => {
    mock.restore();
  });

  for (const glyphCase of TARGET_GLYPH_CASES) {
    it(`renders green ring and expected ink strokes for ${glyphCase.targetType}`, () => {
      const { container } = render(
        <TargetGlyphIcon targetType={glyphCase.targetType} />,
      );
      const svg = getRenderedSvg(container);
      const expectedTotalPaths =
        TARGET_RING_STROKE_COUNT +
        glyphCase.wallStrokeCount +
        glyphCase.tailStrokeCount;

      expect(svg.classList.contains(styles['target-glyph-icon'])).toBe(true);
      expect(svg.children).toHaveLength(expectedTotalPaths);
      expect(svg.querySelectorAll('path')).toHaveLength(expectedTotalPaths);
      expect(countPathsByStroke(svg, 'var(--color-target-ink)')).toBe(
        TARGET_RING_STROKE_COUNT,
      );
      expect(countPathsByStroke(svg, 'var(--color-wall-ink)')).toBe(
        glyphCase.wallStrokeCount,
      );
      expect(countPathsByStroke(svg, 'var(--color-ink-strong)')).toBe(
        glyphCase.tailStrokeCount,
      );
    });
  }

  it('defaults to decorative aria-hidden="true" when label is omitted or blank', () => {
    const { container, rerender } = render(
      <TargetGlyphIcon targetType={TargetType.ADD_WALL} />,
    );
    const svg = getRenderedSvg(container);

    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.hasAttribute('role')).toBe(false);
    expect(svg.hasAttribute('aria-label')).toBe(false);

    rerender(<TargetGlyphIcon targetType={TargetType.ADD_WALL} label="   " />);

    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.hasAttribute('role')).toBe(false);
    expect(svg.hasAttribute('aria-label')).toBe(false);
  });

  it('exposes role="img" and trimmed aria-label when an explicit label is passed', () => {
    render(
      <TargetGlyphIcon
        targetType={TargetType.REMOVE_WALL}
        label="  Remove a red wall  "
      />,
    );

    const icon = screen.getByRole('img', { name: 'Remove a red wall' });
    expect(icon.hasAttribute('aria-hidden')).toBe(false);
  });

  it('appends optional caller className while ignoring whitespace-only classes', () => {
    const { container, rerender } = render(
      <TargetGlyphIcon
        targetType={TargetType.ADD_WALL}
        className="  legend-icon  "
      />,
    );
    const svg = getRenderedSvg(container);

    expect(svg.classList.contains(styles['target-glyph-icon'])).toBe(true);
    expect(svg.classList.contains('legend-icon')).toBe(true);

    rerender(
      <TargetGlyphIcon targetType={TargetType.ADD_WALL} className="   " />,
    );

    expect(svg.getAttribute('class')).toBe(styles['target-glyph-icon']);
  });

  it('throws RangeError for an unsupported runtime target type', () => {
    spyOn(console, 'error').mockImplementation(() => undefined);

    expect(() =>
      render(<TargetGlyphIcon targetType={'unknown' as TargetType} />),
    ).toThrow(RangeError);
  });

  it('handles every TargetType enum member across TargetGlyphIcon and boardHint', () => {
    const allEnumValues = Object.values(TargetType);
    const renderedMarkups = TARGET_TYPES.map((targetType) => {
      const { container, unmount } = render(
        <TargetGlyphIcon targetType={targetType} />,
      );
      const markup = getRenderedSvg(container).innerHTML;
      unmount();
      return markup;
    });
    const legend = buildTargetLegend();
    const projectedHints = TARGET_TYPES.map((targetType) =>
      projectBoardHint({
        headNumber: INITIAL_START_STEPS,
        startSteps: INITIAL_START_STEPS,
        captures: 0,
        targetType,
        activeWallCount: 4,
        hasWrapWalls: false,
      }),
    );
    const describedTargets = TARGET_TYPES.map((targetType) =>
      describeTargetType(targetType),
    );

    expect(TARGET_TYPES).toHaveLength(allEnumValues.length);
    expect(new Set(TARGET_TYPES)).toEqual(new Set(allEnumValues));
    expect(new Set(renderedMarkups).size).toBe(allEnumValues.length);
    expect(legend.map((entry) => entry.targetType)).toEqual([...TARGET_TYPES]);
    expect(projectedHints[0]?.legend.map((entry) => entry.targetType)).toEqual([
      ...TARGET_TYPES,
    ]);
    expect(projectedHints.map((hint) => hint.activeTarget?.targetType)).toEqual(
      [...TARGET_TYPES],
    );
    expect(describedTargets.map((entry) => entry.targetType)).toEqual([
      ...TARGET_TYPES,
    ]);
    const incompleteTargets = TARGET_TYPES.flatMap((targetType, index) => {
      const target = projectedHints[index]?.activeTarget;
      const hasCopy =
        target !== undefined &&
        target !== null &&
        target.title.trim().length > 0 &&
        target.effectSummary.trim().length > 0 &&
        target.description.trim().length > 0;
      return hasCopy ? [] : [{ targetType, target }];
    });
    expect(incompleteTargets).toEqual([]);
  });
});
