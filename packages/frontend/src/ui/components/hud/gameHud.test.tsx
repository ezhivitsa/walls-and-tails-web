/**
 * Unit tests for the React `GameHud` component
 * (`src/ui/components/hud/gameHud.tsx`).
 */
import { describe, expect, it } from 'bun:test';
import { act, fireEvent, screen } from '@testing-library/react';
import { createRef } from 'react';

import {
  HUD_ELEMENT_ID,
  HUD_HINT_BUTTON_ID,
  HUD_MENU_BUTTON_ID,
  HUD_RELOAD_BUTTON_ID,
  HUD_SCORE_ELEMENT_ID,
  HUD_SETTINGS_BUTTON_ID,
  HUD_STREAK_ELEMENT_ID,
} from 'src/domIds';
import { Locale } from 'src/i18n';
import visuallyHiddenStyles from 'src/ui/styles/visuallyHidden.module.css';
import { UI_CAPTURE_NOTICE_STREAK_FAST } from 'src/ui/testing/testData';
import {
  getRequiredElement,
  renderWithUiStore,
} from 'src/ui/testing/testUtils';
import { ActiveModal, BaseScreen } from 'src/ui/types';

import { GameHud } from './gameHud';
import styles from './gameHud.module.css';

describe('GameHud', () => {
  it('toggles visibility, hidden modifier, and inert state across views', () => {
    const { container, ui } = renderWithUiStore(<GameHud />);

    const header = getRequiredElement(container, HUD_ELEMENT_ID);
    expect(header.hidden).toBe(true);
    expect(header.classList.contains(styles['hud--hidden'])).toBe(true);
    expect(header.inert).toBe(false);
    expect(header.getAttribute('aria-hidden')).toBeNull();

    act(() => {
      ui.setView(BaseScreen.PLAYING, ActiveModal.BOARD_GUIDE);
    });
    expect(header.hidden).toBe(false);
    expect(header.classList.contains(styles['hud--hidden'])).toBe(false);
    expect(header.inert).toBe(true);
    expect(header.getAttribute('aria-hidden')).toBe('true');

    act(() => {
      ui.setView(BaseScreen.PLAYING, ActiveModal.GAME_OVER);
    });
    expect(header.hidden).toBe(false);
    expect(header.inert).toBe(true);
    expect(header.getAttribute('aria-hidden')).toBe('true');

    act(() => {
      ui.setView(BaseScreen.PLAYING, ActiveModal.CONFIRM_RESET);
    });
    expect(header.hidden).toBe(false);
    expect(header.inert).toBe(true);
    expect(header.getAttribute('aria-hidden')).toBe('true');

    act(() => {
      ui.setView(BaseScreen.PLAYING);
      ui.setBusy(true);
    });
    expect(header.hidden).toBe(false);
    expect(header.inert).toBe(true);
    expect(header.getAttribute('aria-hidden')).toBeNull();

    act(() => {
      ui.setBusy(false);
    });
    expect(header.inert).toBe(false);
    expect(header.getAttribute('aria-hidden')).toBeNull();

    act(() => {
      ui.setView(BaseScreen.TUTORIAL);
    });
    expect(header.hidden).toBe(true);
    expect(header.classList.contains(styles['hud--hidden'])).toBe(true);
  });

  it('renders live score inside an atomic polite region including 4-digit scores without nesting transient cues', () => {
    const { container, ui } = renderWithUiStore(<GameHud />);
    act(() => {
      ui.setView(BaseScreen.PLAYING);
      ui.hud.setScore(4);
    });

    const scoreEl = getRequiredElement(container, HUD_SCORE_ELEMENT_ID);
    const scoreRegion = scoreEl.parentElement;
    expect(scoreEl.previousElementSibling?.textContent).toBe('Score:');
    expect(scoreEl.textContent).toBe('4');
    expect(scoreEl.getAttribute('title')).toBe('4');
    expect(scoreRegion?.getAttribute('aria-live')).toBe('polite');
    expect(scoreRegion?.getAttribute('aria-atomic')).toBe('true');

    act(() => {
      ui.hud.setScore(9999);
      ui.hud.setStreak(4);
      ui.hud.setCaptureNotice(UI_CAPTURE_NOTICE_STREAK_FAST);
    });
    expect(scoreEl.textContent).toBe('9999');
    expect(scoreEl.getAttribute('title')).toBe('9999');
    // Keep .hud__score strictly to label + numeric value (no streak or notice).
    expect(scoreRegion?.children.length).toBe(2);
    expect(scoreRegion?.textContent).toBe('Score:9999');
  });

  it('toggles reserved additive streak pill visibility only for streaks >= 3 without unmounting its slot', () => {
    const { container, ui } = renderWithUiStore(<GameHud />);
    act(() => {
      ui.setView(BaseScreen.PLAYING);
    });

    const streakEl = getRequiredElement(container, HUD_STREAK_ELEMENT_ID);
    const scoreRegion = getRequiredElement(
      container,
      HUD_SCORE_ELEMENT_ID,
    ).parentElement;
    expect(scoreRegion?.contains(streakEl)).toBe(false);
    expect(streakEl.textContent).toBe('');
    expect(streakEl.classList.contains(styles['hud__streak--hidden'])).toBe(
      true,
    );
    expect(streakEl.getAttribute('role')).toBeNull();
    expect(streakEl.getAttribute('aria-hidden')).toBe('true');
    expect(streakEl.getAttribute('aria-label')).toBeNull();
    expect(streakEl.getAttribute('title')).toBeNull();
    expect(screen.queryByRole('img', { name: /target streak/i })).toBeNull();

    act(() => {
      ui.hud.setStreak(3);
    });
    expect(getRequiredElement(container, HUD_STREAK_ELEMENT_ID)).toBe(streakEl);
    expect(streakEl.textContent).toBe('+1');
    expect(streakEl.classList.contains(styles['hud__streak--hidden'])).toBe(
      false,
    );
    expect(streakEl.getAttribute('role')).toBe('img');
    expect(streakEl.getAttribute('aria-hidden')).toBeNull();
    expect(streakEl.getAttribute('aria-label')).toBe(
      '3 target streak, +1 bonus',
    );
    expect(streakEl.getAttribute('title')).toBe('3 target streak, +1 bonus');
    expect(screen.getByRole('img', { name: '3 target streak, +1 bonus' })).toBe(
      streakEl,
    );

    act(() => {
      ui.hud.setStreak(5);
    });
    expect(streakEl.textContent).toBe('+1');
    expect(streakEl.getAttribute('title')).toBe('5 target streak, +1 bonus');
    expect(screen.getByRole('img', { name: '5 target streak, +1 bonus' })).toBe(
      streakEl,
    );

    act(() => {
      ui.hud.setStreak(6);
    });
    expect(streakEl.textContent).toBe('+2');
    expect(streakEl.getAttribute('title')).toBe('6 target streak, +2 bonus');
    expect(screen.getByRole('img', { name: '6 target streak, +2 bonus' })).toBe(
      streakEl,
    );

    act(() => {
      ui.hud.setStreak(0);
    });
    expect(getRequiredElement(container, HUD_STREAK_ELEMENT_ID)).toBe(streakEl);
    expect(streakEl.textContent).toBe('');
    expect(streakEl.classList.contains(styles['hud__streak--hidden'])).toBe(
      true,
    );
    expect(streakEl.getAttribute('role')).toBeNull();
    expect(streakEl.getAttribute('aria-hidden')).toBe('true');
    expect(streakEl.getAttribute('aria-label')).toBeNull();
    expect(streakEl.getAttribute('title')).toBeNull();
    expect(screen.queryByRole('img', { name: /target streak/i })).toBeNull();
  });

  for (const hiddenStreak of [-1, 1, 2]) {
    it(`clears a visible streak pill back to the hidden slot for streak ${hiddenStreak}`, () => {
      const { container, ui } = renderWithUiStore(<GameHud />);
      act(() => {
        ui.setView(BaseScreen.PLAYING);
        ui.hud.setStreak(3);
      });
      const streakEl = getRequiredElement(container, HUD_STREAK_ELEMENT_ID);
      expect(streakEl.textContent).toBe('+1');
      expect(streakEl.getAttribute('title')).toBe('3 target streak, +1 bonus');

      act(() => {
        ui.hud.setStreak(hiddenStreak);
      });
      expect(getRequiredElement(container, HUD_STREAK_ELEMENT_ID)).toBe(
        streakEl,
      );
      expect(streakEl.textContent).toBe('');
      expect(streakEl.classList.contains(styles['hud__streak--hidden'])).toBe(
        true,
      );
      expect(streakEl.getAttribute('role')).toBeNull();
      expect(streakEl.getAttribute('aria-hidden')).toBe('true');
      expect(streakEl.getAttribute('aria-label')).toBeNull();
      expect(streakEl.getAttribute('title')).toBeNull();
      expect(screen.queryByRole('img', { name: /target streak/i })).toBeNull();
    });
  }

  it('renders Settings, Board Guide, Menu, divider, and Restart in touch-safe order and invokes callbacks', () => {
    const settingsButtonRef = createRef<HTMLButtonElement>();
    const hintButtonRef = createRef<HTMLButtonElement>();
    const reloadButtonRef = createRef<HTMLButtonElement>();
    const { container, ui, calls } = renderWithUiStore(
      <GameHud
        settingsButtonRef={settingsButtonRef}
        hintButtonRef={hintButtonRef}
        reloadButtonRef={reloadButtonRef}
      />,
    );
    act(() => {
      ui.setView(BaseScreen.PLAYING);
    });

    const settingsBtn = screen.getByRole('button', { name: 'Open settings' });
    const guideBtn = screen.getByRole('button', { name: 'Open board guide' });
    const menuBtn = screen.getByRole('button', { name: 'Open main menu' });
    const restartBtn = screen.getByRole('button', { name: 'Restart game' });
    expect(settingsButtonRef.current).toBe(
      getRequiredElement<HTMLButtonElement>(container, HUD_SETTINGS_BUTTON_ID),
    );
    expect(hintButtonRef.current).toBe(
      getRequiredElement<HTMLButtonElement>(container, HUD_HINT_BUTTON_ID),
    );
    expect(reloadButtonRef.current).toBe(
      getRequiredElement<HTMLButtonElement>(container, HUD_RELOAD_BUTTON_ID),
    );
    expect(settingsBtn.id).toBe(HUD_SETTINGS_BUTTON_ID);
    expect(settingsBtn.getAttribute('title')).toBe('Settings');
    expect(settingsBtn.hasAttribute('aria-pressed')).toBe(false);
    expect(guideBtn.id).toBe(HUD_HINT_BUTTON_ID);
    expect(guideBtn.getAttribute('title')).toBe('Board guide');
    expect(menuBtn.getAttribute('title')).toBe('Open main menu');
    expect(restartBtn.getAttribute('title')).toBe('Restart game');

    const actions = container.querySelector(`.${styles.hud__actions}`);
    const children = Array.from(actions?.children ?? []);
    expect(children.map((el) => el.id || el.className)).toEqual([
      HUD_SETTINGS_BUTTON_ID,
      HUD_HINT_BUTTON_ID,
      HUD_MENU_BUTTON_ID,
      styles.hud__separator,
      HUD_RELOAD_BUTTON_ID,
    ]);
    expect(children[3]?.getAttribute('aria-hidden')).toBe('true');

    fireEvent.click(settingsBtn);
    fireEvent.click(guideBtn);
    fireEvent.click(menuBtn);
    fireEvent.click(restartBtn);

    expect(calls).toEqual([
      'open-settings',
      'open-hint',
      'open-menu',
      'reload',
    ]);
  });

  it('records calls while also running custom renderWithUiStore overrides', () => {
    let customReloads = 0;
    const { ui, calls } = renderWithUiStore(<GameHud />, {
      overrides: {
        onReloadGame: () => {
          customReloads += 1;
        },
      },
    });
    act(() => {
      ui.setView(BaseScreen.PLAYING);
    });

    fireEvent.click(screen.getByRole('button', { name: 'Restart game' }));

    expect(customReloads).toBe(1);
    expect(calls).toEqual(['reload']);
  });

  it('localizes score label, streak aria-label/title, and icon tooltips live when locale switches to RU', () => {
    const { container, ui } = renderWithUiStore(<GameHud />);
    act(() => {
      ui.setView(BaseScreen.PLAYING);
      ui.hud.setScore(42);
      ui.hud.setStreak(3);
      ui.setLocale(Locale.RU);
    });

    const scoreEl = getRequiredElement(container, HUD_SCORE_ELEMENT_ID);
    const streakEl = getRequiredElement(container, HUD_STREAK_ELEMENT_ID);
    expect(scoreEl.previousElementSibling?.textContent).toBe('Счёт:');
    expect(streakEl.textContent).toBe('+1');
    expect(streakEl.getAttribute('aria-label')).toBe('Серия: 3 цели, бонус +1');
    expect(streakEl.getAttribute('title')).toBe('Серия: 3 цели, бонус +1');

    act(() => {
      ui.hud.setStreak(6);
    });
    expect(streakEl.textContent).toBe('+2');
    expect(streakEl.getAttribute('aria-label')).toBe(
      'Серия: 6 целей, бонус +2',
    );
    expect(streakEl.getAttribute('title')).toBe('Серия: 6 целей, бонус +2');

    const settingsBtn = getRequiredElement(container, HUD_SETTINGS_BUTTON_ID);
    const guideBtn = getRequiredElement(container, HUD_HINT_BUTTON_ID);
    const menuBtn = getRequiredElement(container, HUD_MENU_BUTTON_ID);
    const reloadBtn = getRequiredElement(container, HUD_RELOAD_BUTTON_ID);
    expect(settingsBtn.getAttribute('aria-label')).toBe('Открыть настройки');
    expect(settingsBtn.getAttribute('title')).toBe('Настройки');
    expect(guideBtn.getAttribute('aria-label')).toBe('Открыть справку по полю');
    expect(guideBtn.getAttribute('title')).toBe('Справка по полю');
    expect(menuBtn.getAttribute('aria-label')).toBe('Открыть главное меню');
    expect(menuBtn.getAttribute('title')).toBe('Открыть главное меню');
    expect(reloadBtn.getAttribute('aria-label')).toBe('Начать заново');
    expect(reloadBtn.getAttribute('title')).toBe('Начать заново');
  });

  it('exposes a visually-hidden h1 during PLAYING and hides it on non-playing screens', () => {
    const { container, ui } = renderWithUiStore(<GameHud />);
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();

    act(() => {
      ui.setView(BaseScreen.PLAYING);
    });
    const heading = screen.getByRole('heading', {
      level: 1,
      name: 'Walls and Tails',
    });
    expect(heading.classList.contains(visuallyHiddenStyles['sr-only'])).toBe(
      true,
    );
    expect(
      getRequiredElement(container, HUD_ELEMENT_ID).contains(heading),
    ).toBe(true);

    act(() => {
      ui.setView(BaseScreen.TUTORIAL);
    });
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
  });
});
