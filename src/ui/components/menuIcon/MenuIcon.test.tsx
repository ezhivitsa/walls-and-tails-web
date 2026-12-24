/**
 * Unit tests for `MenuIcon` (`src/ui/components/menuIcon/MenuIcon.tsx`).
 */
import { describe, expect, it } from 'bun:test';
import { render } from '@testing-library/react';

import { MenuIcon } from './MenuIcon';
import styles from './MenuIcon.module.css';

describe('MenuIcon', () => {
  it('renders a decorative aria-hidden SVG with scoped icon class', () => {
    const { container } = render(<MenuIcon />);
    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.classList.contains(styles['menu-icon'])).toBe(true);
    expect(container.querySelectorAll('path')).toHaveLength(3);
  });
});
