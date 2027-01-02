/**
 * Unit tests for the shared `SketchButton` React component
 * (`src/ui/components/button/sketchButton.tsx`).
 */
import { describe, expect, it } from 'bun:test';
import { fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';

import { SketchButton, SketchButtonVariant } from './sketchButton';
import styles from './sketchButton.module.css';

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

  it('applies primary, danger, icon, and subtle scoped variant modifiers and attaches ref', () => {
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
          variant={SketchButtonVariant.DANGER}
          className="caller-danger"
        >
          Restart
        </SketchButton>
        <SketchButton
          variant={SketchButtonVariant.ICON}
          className="caller-icon"
          aria-label="Restart game"
        />
        <SketchButton
          variant={SketchButtonVariant.SUBTLE}
          className="caller-subtle"
        >
          How to Play
        </SketchButton>
      </>,
    );

    const primary = screen.getByRole<HTMLButtonElement>('button', {
      name: 'New Game',
    });
    const danger = screen.getByRole('button', { name: 'Restart' });
    const icon = screen.getByRole('button', { name: 'Restart game' });
    const subtle = screen.getByRole('button', { name: 'How to Play' });
    expect(primaryRef.current).toBe(primary);
    expect(primary.classList.contains(styles['sketch-button'])).toBe(true);
    expect(primary.classList.contains(styles['sketch-button--primary'])).toBe(
      true,
    );
    expect(primary.classList.contains('caller-primary')).toBe(true);
    expect(danger.classList.contains(styles['sketch-button'])).toBe(true);
    expect(danger.classList.contains(styles['sketch-button--danger'])).toBe(
      true,
    );
    expect(danger.classList.contains('caller-danger')).toBe(true);
    expect(icon.classList.contains(styles['sketch-button'])).toBe(true);
    expect(icon.classList.contains(styles['sketch-button--icon'])).toBe(true);
    expect(icon.classList.contains('caller-icon')).toBe(true);
    expect(subtle.classList.contains(styles['sketch-button'])).toBe(true);
    expect(subtle.classList.contains(styles['sketch-button--subtle'])).toBe(
      true,
    );
    expect(subtle.classList.contains('caller-subtle')).toBe(true);
  });

  for (const variant of Object.values(SketchButtonVariant)) {
    it(`forwards disabled state and suppresses clicks for ${variant} variant`, () => {
      let clicks = 0;
      const label = `Disabled ${variant} action`;
      render(
        <SketchButton
          variant={variant}
          disabled
          aria-label={label}
          onClick={() => {
            clicks += 1;
          }}
        >
          {variant === SketchButtonVariant.ICON ? null : label}
        </SketchButton>,
      );

      const button = screen.getByRole<HTMLButtonElement>('button', {
        name: label,
      });
      expect(button.disabled).toBe(true);
      expect(button.hasAttribute('aria-disabled')).toBe(false);
      fireEvent.click(button);
      expect(clicks).toBe(0);
    });
  }
});
