/**
 * Unit tests for the consolidated hand-drawn chrome SVG icon components
 * (`src/ui/components/icons/`).
 */
import { describe, expect, it } from 'bun:test';
import { render } from '@testing-library/react';
import type { ReactElement } from 'react';

import { BackArrowIcon } from './BackArrowIcon';
import { HintIcon } from './HintIcon';
import styles from './Icons.module.css';
import { MenuIcon } from './MenuIcon';
import { ReloadIcon } from './ReloadIcon';
import {
  SOUND_GEOMETRY_ATTRIBUTE,
  SOUND_TOGGLE_LABEL,
  SoundIcon,
  SoundIconGeometry,
} from './SoundIcon';

const WAVES_SELECTOR = `[${SOUND_GEOMETRY_ATTRIBUTE}="${SoundIconGeometry.WAVES}"]`;
const SLASH_SELECTOR = `[${SOUND_GEOMETRY_ATTRIBUTE}="${SoundIconGeometry.SLASH}"]`;

/** Reads all rendered `<path>` geometry strings (`d`) inside `container`. */
function readPathGeometry(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll('path')).map(
    (path) => path.getAttribute('d') ?? '',
  );
}

/** Asserts standard decorative SVG icon attributes, sizing classes, and paths. */
function expectChromeIcon(options: {
  readonly element: ReactElement;
  readonly small: boolean;
  readonly pathCount: number;
  readonly viewBox: string;
}): void {
  const { container } = render(options.element);
  const svg = container.querySelector('svg');
  expect(svg).not.toBeNull();
  expect(svg?.getAttribute('aria-hidden')).toBe('true');
  expect(svg?.getAttribute('viewBox')).toBe(options.viewBox);
  expect(svg?.classList.contains(styles.icon)).toBe(true);
  expect(svg?.classList.contains(styles['icon--sm'])).toBe(options.small);
  expect(container.querySelectorAll('path')).toHaveLength(options.pathCount);
}

describe('chrome SVG icons', () => {
  it('renders BackArrowIcon as a small decorative aria-hidden SVG', () => {
    expectChromeIcon({
      element: <BackArrowIcon />,
      small: true,
      pathCount: 2,
      viewBox: '0 0 28 28',
    });
  });

  it('renders HintIcon as a standard-sized decorative aria-hidden SVG', () => {
    expectChromeIcon({
      element: <HintIcon />,
      small: false,
      pathCount: 3,
      viewBox: '0 0 32 32',
    });
  });

  it('renders MenuIcon as a standard-sized decorative aria-hidden SVG', () => {
    expectChromeIcon({
      element: <MenuIcon />,
      small: false,
      pathCount: 3,
      viewBox: '0 0 32 32',
    });
  });

  it('renders ReloadIcon as a standard-sized decorative aria-hidden SVG', () => {
    expectChromeIcon({
      element: <ReloadIcon />,
      small: false,
      pathCount: 3,
      viewBox: '0 0 32 32',
    });
  });

  describe('SoundIcon', () => {
    it('exports the static accessible label shared by sound toggle buttons', () => {
      expect(SOUND_TOGGLE_LABEL).toBe('Sound effects');
    });

    it('renders speaker cone with twin sound waves when enabled is true', () => {
      const { container } = render(<SoundIcon enabled />);
      const svg = container.querySelector('svg');

      expect(svg).not.toBeNull();
      expect(svg?.getAttribute('aria-hidden')).toBe('true');
      expect(svg?.getAttribute('viewBox')).toBe('0 0 32 32');
      expect(svg?.classList.contains(styles.icon)).toBe(true);
      expect(svg?.classList.contains(styles['icon--sm'])).toBe(false);
      expect(container.querySelector(WAVES_SELECTOR)).not.toBeNull();
      expect(container.querySelector(SLASH_SELECTOR)).toBeNull();
      expect(container.querySelectorAll(`${WAVES_SELECTOR} path`)).toHaveLength(
        2,
      );
      expect(container.querySelectorAll('path')).toHaveLength(4);
    });

    it('renders speaker cone with a bold diagonal slash when enabled is false', () => {
      const enabledRender = render(<SoundIcon enabled />);
      const enabledPaths = readPathGeometry(enabledRender.container);
      enabledRender.unmount();

      const { container } = render(<SoundIcon enabled={false} />);
      const svg = container.querySelector('svg');
      const mutedPaths = readPathGeometry(container);

      expect(svg).not.toBeNull();
      expect(svg?.getAttribute('aria-hidden')).toBe('true');
      expect(svg?.getAttribute('viewBox')).toBe('0 0 32 32');
      expect(svg?.classList.contains(styles.icon)).toBe(true);
      expect(svg?.classList.contains(styles['icon--sm'])).toBe(false);
      expect(svg?.hasAttribute('opacity')).toBe(false);
      expect(container.querySelector(SLASH_SELECTOR)).not.toBeNull();
      expect(container.querySelector(WAVES_SELECTOR)).toBeNull();
      expect(container.querySelectorAll(`${SLASH_SELECTOR} path`)).toHaveLength(
        2,
      );
      expect(mutedPaths).toHaveLength(4);
      // Speaker cone paths remain shared while ON waves and OFF slash differ by shape.
      expect(mutedPaths.slice(0, 2)).toEqual(enabledPaths.slice(0, 2));
      expect(mutedPaths.slice(2)).not.toEqual(enabledPaths.slice(2));
    });
  });
});
