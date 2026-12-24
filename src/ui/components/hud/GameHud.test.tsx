/**
 * Unit tests for the React `GameHud` component
 * (`src/ui/components/hud/GameHud.tsx`).
 */
import { describe, expect, it } from 'bun:test';
import { fireEvent, render, screen } from '@testing-library/react';

import { HUD_ELEMENT_ID, HUD_SCORE_ELEMENT_ID } from 'src/domIds';

import { GameHud } from './GameHud';
import styles from './GameHud.module.css';

describe('GameHud', () => {
  it('toggles visibility, hidden modifier, and inert state', () => {
    const { container, rerender } = render(
      <GameHud
        visible={false}
        score={0}
        inert={false}
        onReload={() => undefined}
        onOpenMenu={() => undefined}
      />,
    );

    const header = container.querySelector(`#${HUD_ELEMENT_ID}`) as HTMLElement;
    expect(header.hidden).toBe(true);
    expect(header.classList.contains(styles['hud--hidden'])).toBe(true);
    expect(header.inert).toBe(false);

    rerender(
      <GameHud
        visible
        score={0}
        inert
        onReload={() => undefined}
        onOpenMenu={() => undefined}
      />,
    );

    expect(header.hidden).toBe(false);
    expect(header.classList.contains(styles['hud--hidden'])).toBe(false);
    expect(header.inert).toBe(true);
  });

  it('renders live score inside an atomic polite region', () => {
    const { container, rerender } = render(
      <GameHud
        visible
        score={4}
        inert={false}
        onReload={() => undefined}
        onOpenMenu={() => undefined}
      />,
    );

    const scoreEl = container.querySelector(`#${HUD_SCORE_ELEMENT_ID}`);
    expect(scoreEl?.textContent).toBe('4');
    expect(scoreEl?.parentElement?.getAttribute('aria-live')).toBe('polite');
    expect(scoreEl?.parentElement?.getAttribute('aria-atomic')).toBe('true');

    rerender(
      <GameHud
        visible
        score={19}
        inert={false}
        onReload={() => undefined}
        onOpenMenu={() => undefined}
      />,
    );
    expect(scoreEl?.textContent).toBe('19');
  });

  it('routes Restart and Main Menu button clicks', () => {
    const calls: string[] = [];
    render(
      <GameHud
        visible
        score={0}
        inert={false}
        onReload={() => {
          calls.push('reload');
        }}
        onOpenMenu={() => {
          calls.push('menu');
        }}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Restart game' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open main menu' }));

    expect(calls).toEqual(['reload', 'menu']);
  });
});
