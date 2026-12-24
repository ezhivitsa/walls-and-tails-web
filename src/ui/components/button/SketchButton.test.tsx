/**
 * Unit tests for the shared `SketchButton` React component
 * (`src/ui/components/button/SketchButton.tsx`).
 */
import { describe, expect, it } from 'bun:test';
import { fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';

import { SketchButton, SketchButtonVariant } from './SketchButton';
import styles from './SketchButton.module.css';

describe('SketchButton', () => {
  it('renders type="button" with scoped base class and forwards clicks', () => {
    let clicks = 0;
    render(
      <SketchButton
        className="caller-button"
        onClick={() => {
          clicks += 1;
        }}
      >
        Leaderboard
      </SketchButton>,
    );

    const button = screen.getByRole('button', { name: 'Leaderboard' });
    expect(button.getAttribute('type')).toBe('button');
    expect(button.classList.contains(styles['sketch-button'])).toBe(true);
    expect(button.classList.contains('caller-button')).toBe(true);

    fireEvent.click(button);
    expect(clicks).toBe(1);
  });

  it('applies primary and icon scoped variant modifiers and attaches ref', () => {
    const primaryRef = createRef<HTMLButtonElement>();
    render(
      <>
        <SketchButton
          ref={primaryRef}
          variant={SketchButtonVariant.PRIMARY}
          className="caller-primary"
        >
          New Game
        </SketchButton>
        <SketchButton
          variant={SketchButtonVariant.ICON}
          className="caller-icon"
          aria-label="Restart game"
        />
      </>,
    );

    const primary = screen.getByRole<HTMLButtonElement>('button', {
      name: 'New Game',
    });
    const icon = screen.getByRole('button', { name: 'Restart game' });
    expect(primaryRef.current).toBe(primary);
    expect(primary.classList.contains(styles['sketch-button'])).toBe(true);
    expect(primary.classList.contains(styles['sketch-button--primary'])).toBe(
      true,
    );
    expect(primary.classList.contains('caller-primary')).toBe(true);
    expect(icon.classList.contains(styles['sketch-button'])).toBe(true);
    expect(icon.classList.contains(styles['sketch-button--icon'])).toBe(true);
    expect(icon.classList.contains('caller-icon')).toBe(true);
  });

  it('forwards disabled state and suppresses clicks across variants', () => {
    let clicks = 0;
    render(
      <SketchButton
        variant={SketchButtonVariant.PRIMARY}
        disabled
        onClick={() => {
          clicks += 1;
        }}
      >
        Continue Game
      </SketchButton>,
    );

    const button = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Continue Game',
    });
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(clicks).toBe(0);
  });
});
