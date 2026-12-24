/**
 * Unit tests for `MenuEmblem`
 * (`src/ui/components/menuEmblem/MenuEmblem.tsx`).
 */
import { describe, expect, it } from 'bun:test';
import { render } from '@testing-library/react';

import { MenuEmblem } from './MenuEmblem';
import styles from './MenuEmblem.module.css';

describe('MenuEmblem', () => {
  it('renders a decorative aria-hidden SVG emblem with scoped class', () => {
    const { container } = render(<MenuEmblem />);
    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.classList.contains(styles['menu-emblem'])).toBe(true);
    expect(container.querySelector('text')?.textContent).toBe('2');
  });
});
