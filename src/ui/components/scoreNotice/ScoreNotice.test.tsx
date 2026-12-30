/**
 * Unit tests for the out-of-flow Stage-Overlay `ScoreNotice` component
 * (`src/ui/components/scoreNotice/ScoreNotice.tsx`).
 */
import { describe, expect, it } from 'bun:test';
import { act } from '@testing-library/react';

import {
  SCORE_NOTICE_ELEMENT_ID,
  SCORE_NOTICE_STATUS_ELEMENT_ID,
} from 'src/domIds';
import {
  UI_CAPTURE_NOTICE_BASE,
  UI_CAPTURE_NOTICE_FAST,
  UI_CAPTURE_NOTICE_STREAK,
  UI_CAPTURE_NOTICE_STREAK_FAST,
} from 'src/ui/testing/testData';
import {
  getRequiredElement,
  renderWithUiStore,
} from 'src/ui/testing/testUtils';
import { ActiveModal, BaseScreen } from 'src/ui/types';

import { ScoreNotice } from './ScoreNotice';
import styles from './ScoreNotice.module.css';

describe('ScoreNotice', () => {
  it('stays hidden with an empty polite status region when captureNotice is null', () => {
    const { container, ui } = renderWithUiStore(<ScoreNotice />);
    act(() => {
      ui.setView(BaseScreen.PLAYING);
    });

    const overlay = getRequiredElement(container, SCORE_NOTICE_ELEMENT_ID);
    const status = getRequiredElement(
      container,
      SCORE_NOTICE_STATUS_ELEMENT_ID,
    );

    expect(overlay.hidden).toBe(true);
    expect(overlay.classList.contains(styles['score-notice'])).toBe(true);
    expect(overlay.classList.contains(styles['score-notice--hidden'])).toBe(
      true,
    );
    expect(overlay.getAttribute('aria-hidden')).toBe('true');
    expect(overlay.getAttribute('data-notice-token')).toBeNull();
    expect(overlay.textContent).toBe('');

    expect(status.getAttribute('role')).toBe('status');
    expect(status.getAttribute('aria-live')).toBe('polite');
    expect(status.getAttribute('aria-atomic')).toBe('true');
    expect(overlay.contains(status)).toBe(false);
    expect(overlay.nextElementSibling).toBe(status);
    expect(status.textContent).toBe('');
  });

  it('formats all bonus combinations with matching sibling aria-live text and clears cleanly', () => {
    const { container, ui } = renderWithUiStore(<ScoreNotice />);
    act(() => {
      ui.setView(BaseScreen.PLAYING);
    });

    const overlay = getRequiredElement(container, SCORE_NOTICE_ELEMENT_ID);
    const status = getRequiredElement(
      container,
      SCORE_NOTICE_STATUS_ELEMENT_ID,
    );

    const cases = [
      {
        input: UI_CAPTURE_NOTICE_BASE,
        token: '1',
        visual: '+10',
        announcement: '+10 points',
      },
      {
        input: UI_CAPTURE_NOTICE_FAST,
        token: '2',
        visual: '+12 · Fast',
        announcement: '+12 points, fast bonus',
      },
      {
        input: UI_CAPTURE_NOTICE_STREAK,
        token: '3',
        visual: '+14 · ×3',
        announcement: '+14 points, streak 3',
      },
      {
        input: UI_CAPTURE_NOTICE_STREAK_FAST,
        token: '4',
        visual: '+16 · ×4 · Fast',
        announcement: '+16 points, streak 4, fast bonus',
      },
    ];

    for (const testCase of cases) {
      act(() => {
        ui.hud.setCaptureNotice(testCase.input);
      });
      expect(overlay.hidden).toBe(false);
      expect(overlay.classList.contains(styles['score-notice--hidden'])).toBe(
        false,
      );
      expect(overlay.getAttribute('data-notice-token')).toBe(testCase.token);
      expect(overlay.textContent).toBe(testCase.visual);
      expect(status.textContent).toBe(testCase.announcement);
    }

    act(() => {
      ui.hud.clearCaptureNotice();
    });
    expect(overlay.hidden).toBe(true);
    expect(overlay.classList.contains(styles['score-notice--hidden'])).toBe(
      true,
    );
    expect(overlay.textContent).toBe('');
    expect(status.textContent).toBe('');
  });

  it('hides and clears automatically when leaving unmodalized PLAYING', () => {
    const { container, ui } = renderWithUiStore(<ScoreNotice />);
    const overlay = getRequiredElement(container, SCORE_NOTICE_ELEMENT_ID);
    const status = getRequiredElement(
      container,
      SCORE_NOTICE_STATUS_ELEMENT_ID,
    );

    act(() => {
      ui.setView(BaseScreen.PLAYING);
      ui.hud.setCaptureNotice(UI_CAPTURE_NOTICE_STREAK_FAST);
    });
    expect(overlay.hidden).toBe(false);
    expect(status.textContent).toBe('+16 points, streak 4, fast bonus');

    act(() => {
      ui.setView(BaseScreen.PLAYING, ActiveModal.BOARD_GUIDE);
    });
    expect(overlay.hidden).toBe(true);
    expect(status.textContent).toBe('');

    act(() => {
      ui.setView(BaseScreen.PLAYING);
      ui.hud.setCaptureNotice(UI_CAPTURE_NOTICE_FAST);
    });
    expect(overlay.hidden).toBe(false);

    act(() => {
      ui.setView(BaseScreen.MAIN_MENU);
    });
    expect(overlay.hidden).toBe(true);
    expect(status.textContent).toBe('');
  });

  it('declares pointer-events: none and out-of-flow stage overlay positioning in CSS', async () => {
    const css = await Bun.file(
      new URL('./ScoreNotice.module.css', import.meta.url),
    ).text();
    expect(css).toMatch(/\.score-notice\s*\{[^}]*position:\s*absolute;/s);
    expect(css).toMatch(/\.score-notice\s*\{[^}]*pointer-events:\s*none;/s);
    expect(css).toMatch(
      /\.score-notice\s*\{[^}]*z-index:\s*var\(--z-stage-overlay\);/s,
    );
  });
});
