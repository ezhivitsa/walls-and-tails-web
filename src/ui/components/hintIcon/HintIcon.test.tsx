/**
 * Unit tests for `HintIcon` (`src/ui/components/hintIcon/HintIcon.tsx`).
 */
import { describe, expect, it } from 'bun:test';
import { render } from '@testing-library/react';

import { HintIcon } from './HintIcon';
import styles from './HintIcon.module.css';

describe('HintIcon', () => {
  it('renders a decorative aria-hidden SVG with scoped icon class', () => {
    const { container } = render(<HintIcon />);
    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.classList.contains(styles['hint-icon'])).toBe(true);
    expect(container.querySelectorAll('path')).toHaveLength(3);
  });
});
