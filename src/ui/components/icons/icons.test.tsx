/**
 * Unit tests for the consolidated hand-drawn chrome SVG icon components
 * (`src/ui/components/icons/`).
 */
import { describe, expect, it } from 'bun:test';
import { render } from '@testing-library/react';

import { BackArrowIcon } from './backArrowIcon';
import { HintIcon } from './hintIcon';
import styles from './icons.module.css';
import { MenuIcon } from './menuIcon';
import { ReloadIcon } from './reloadIcon';
import { SettingsIcon } from './settingsIcon';
import {
  SOUND_GEOMETRY_ATTRIBUTE,
  SoundIcon,
  SoundIconGeometry,
} from './soundIcon';

const WAVES_SELECTOR = `[${SOUND_GEOMETRY_ATTRIBUTE}="${SoundIconGeometry.WAVES}"]`;
const SLASH_SELECTOR = `[${SOUND_GEOMETRY_ATTRIBUTE}="${SoundIconGeometry.SLASH}"]`;

/** Reads all rendered `<path>` geometry strings (`d`) inside `container`. */
function readPathGeometry(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll('path')).map(
    (path) => path.getAttribute('d') ?? '',
  );
}

/** Asserts standard decorative SVG icon attributes, sizing classes, and paths. */
function expectChromeIcon(
  container: HTMLElement,
  expected: {
    readonly small: boolean;
    readonly pathCount: number;
    readonly viewBox: string;
  },
): SVGSVGElement {
  expect(container.querySelectorAll('svg')).toHaveLength(1);
  const svg = container.querySelector('svg');
  if (!svg) {
    throw new Error('Expected rendered <svg> element.');
  }
  expect(svg.getAttribute('aria-hidden')).toBe('true');
  expect(svg.getAttribute('viewBox')).toBe(expected.viewBox);
  expect(svg.classList.contains(styles.icon)).toBe(true);
  expect(svg.classList.contains(styles['icon--sm'])).toBe(expected.small);
  expect(svg.querySelectorAll('path')).toHaveLength(expected.pathCount);
  return svg;
}

describe('chrome SVG icons', () => {
  it('renders BackArrowIcon as a small decorative aria-hidden SVG', () => {
    const { container } = render(<BackArrowIcon />);

    expectChromeIcon(container, {
      small: true,
      pathCount: 2,
      viewBox: '0 0 28 28',
    });
  });

  it('renders HintIcon as a standard-sized decorative aria-hidden SVG', () => {
    const { container } = render(<HintIcon />);

    expectChromeIcon(container, {
      small: false,
      pathCount: 3,
      viewBox: '0 0 32 32',
    });
  });

  it('renders MenuIcon as a standard-sized decorative aria-hidden SVG', () => {
    const { container } = render(<MenuIcon />);

    expectChromeIcon(container, {
      small: false,
      pathCount: 3,
      viewBox: '0 0 32 32',
    });
  });

  it('renders ReloadIcon as a standard-sized decorative aria-hidden SVG', () => {
    const { container } = render(<ReloadIcon />);

    expectChromeIcon(container, {
      small: false,
      pathCount: 3,
      viewBox: '0 0 32 32',
    });
  });

  it('renders SettingsIcon as a standard-sized decorative aria-hidden SVG', () => {
    const { container } = render(<SettingsIcon />);

    expectChromeIcon(container, {
      small: false,
      pathCount: 2,
      viewBox: '0 0 32 32',
    });
  });

  describe('SoundIcon', () => {
    it('renders speaker cone with twin sound waves when enabled is true', () => {
      const { container } = render(<SoundIcon enabled />);

      expectChromeIcon(container, {
        small: false,
        pathCount: 4,
        viewBox: '0 0 32 32',
      });
      expect(container.querySelector(WAVES_SELECTOR)).not.toBeNull();
      expect(container.querySelector(SLASH_SELECTOR)).toBeNull();
      expect(container.querySelectorAll(`${WAVES_SELECTOR} path`)).toHaveLength(
        2,
      );
    });

    it('renders speaker cone with a bold diagonal slash when enabled is false', () => {
      const enabledRender = render(<SoundIcon enabled />);
      const enabledPaths = readPathGeometry(enabledRender.container);
      enabledRender.unmount();

      const { container } = render(<SoundIcon enabled={false} />);
      const mutedPaths = readPathGeometry(container);

      const svg = expectChromeIcon(container, {
        small: false,
        pathCount: 4,
        viewBox: '0 0 32 32',
      });
      expect(svg.hasAttribute('opacity')).toBe(false);
      expect(container.querySelector(SLASH_SELECTOR)).not.toBeNull();
      expect(container.querySelector(WAVES_SELECTOR)).toBeNull();
      expect(container.querySelectorAll(`${SLASH_SELECTOR} path`)).toHaveLength(
        2,
      );
      // Speaker cone paths remain shared while ON waves and OFF slash differ by shape.
      expect(mutedPaths.slice(0, 2)).toEqual(enabledPaths.slice(0, 2));
      expect(mutedPaths.slice(2)).not.toEqual(enabledPaths.slice(2));
    });
  });
});
