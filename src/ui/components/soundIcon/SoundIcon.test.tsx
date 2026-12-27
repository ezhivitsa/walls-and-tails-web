/**
 * Unit tests for `SoundIcon` (`src/ui/components/soundIcon/SoundIcon.tsx`).
 */
import { describe, expect, it } from 'bun:test';
import { render } from '@testing-library/react';

import { SOUND_TOGGLE_LABEL, SoundIcon } from './SoundIcon';
import styles from './SoundIcon.module.css';

/** Reads all rendered `<path>` geometry strings (`d`) inside `container`. */
function readPathGeometry(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll('path')).map(
    (path) => path.getAttribute('d') ?? '',
  );
}

describe('SoundIcon', () => {
  it('exports the static accessible label shared by sound toggle buttons', () => {
    expect(SOUND_TOGGLE_LABEL).toBe('Sound effects');
  });

  it('renders speaker cone with twin sound waves when enabled is true', () => {
    const { container } = render(<SoundIcon enabled />);
    const svg = container.querySelector('svg');

    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.classList.contains(styles['sound-icon'])).toBe(true);
    expect(
      container.querySelector('[data-sound-geometry="waves"]'),
    ).not.toBeNull();
    expect(container.querySelector('[data-sound-geometry="slash"]')).toBeNull();
    expect(
      container.querySelectorAll('[data-sound-geometry="waves"] path'),
    ).toHaveLength(2);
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
    expect(svg?.classList.contains(styles['sound-icon'])).toBe(true);
    expect(svg?.hasAttribute('opacity')).toBe(false);
    expect(
      container.querySelector('[data-sound-geometry="slash"]'),
    ).not.toBeNull();
    expect(container.querySelector('[data-sound-geometry="waves"]')).toBeNull();
    expect(
      container.querySelectorAll('[data-sound-geometry="slash"] path'),
    ).toHaveLength(2);
    expect(mutedPaths).toHaveLength(4);
    // Speaker cone paths remain shared while ON waves and OFF slash differ by shape.
    expect(mutedPaths.slice(0, 2)).toEqual(enabledPaths.slice(0, 2));
    expect(mutedPaths.slice(2)).not.toEqual(enabledPaths.slice(2));
  });
});
