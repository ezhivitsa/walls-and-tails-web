/**
 * Unit tests for the shared `SketchButton` React component
 * (`src/ui/button/SketchButton.tsx`).
 */
import { describe, expect, it } from 'bun:test';
import { fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';

import { SketchButton, SketchButtonVariant } from './SketchButton';

describe('SketchButton', () => {
  it('renders type="button" with default BEM class and forwards clicks', () => {
    let clicks = 0;
    render(
      <SketchButton
        className="menu__button"
        onClick={() => {
          clicks += 1;
        }}
      >
        Leaderboard
      </SketchButton>,
    );

    const button = screen.getByRole('button', { name: 'Leaderboard' });
    expect(button.getAttribute('type')).toBe('button');
    expect(button.className).toBe('sketch-button menu__button');

    fireEvent.click(button);
    expect(clicks).toBe(1);
  });

  it('applies primary and icon variant modifiers and attaches ref', () => {
    const primaryRef = createRef<HTMLButtonElement>();
    render(
      <>
        <SketchButton
          ref={primaryRef}
          variant={SketchButtonVariant.PRIMARY}
          className="menu__button"
        >
          New Game
        </SketchButton>
        <SketchButton
          variant={SketchButtonVariant.ICON}
          className="hud__button"
          aria-label="Restart game"
        />
      </>,
    );

    const primary = screen.getByRole<HTMLButtonElement>('button', {
      name: 'New Game',
    });
    const icon = screen.getByRole('button', { name: 'Restart game' });
    expect(primaryRef.current).toBe(primary);
    expect(primary.className).toBe(
      'sketch-button sketch-button--primary menu__button',
    );
    expect(icon.className).toBe(
      'sketch-button sketch-button--icon hud__button',
    );
  });
});
