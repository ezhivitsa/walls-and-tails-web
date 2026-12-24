/**
 * Unit tests for `ReloadIcon` (`src/ui/components/reloadIcon/ReloadIcon.tsx`).
 */
import { describe, expect, it } from 'bun:test';
import { render } from '@testing-library/react';

import { ReloadIcon } from './ReloadIcon';
import styles from './ReloadIcon.module.css';

describe('ReloadIcon', () => {
  it('renders a decorative aria-hidden SVG with scoped icon class', () => {
    const { container } = render(<ReloadIcon />);
    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.classList.contains(styles['reload-icon'])).toBe(true);
    expect(container.querySelectorAll('path')).toHaveLength(3);
  });
});
