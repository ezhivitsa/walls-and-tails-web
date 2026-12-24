/**
 * Unit tests for `BackArrowIcon`
 * (`src/ui/components/backArrowIcon/BackArrowIcon.tsx`).
 */
import { describe, expect, it } from 'bun:test';
import { render } from '@testing-library/react';

import { BackArrowIcon } from './BackArrowIcon';
import styles from './BackArrowIcon.module.css';

describe('BackArrowIcon', () => {
  it('renders a decorative aria-hidden SVG with scoped icon class', () => {
    const { container } = render(<BackArrowIcon />);
    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.classList.contains(styles['back-arrow-icon'])).toBe(true);
    expect(container.querySelectorAll('path')).toHaveLength(2);
  });
});
