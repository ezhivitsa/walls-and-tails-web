/**
 * Unit tests for the out-of-flow Stage-Overlay `ScoreNotice` component
 * (`src/ui/components/scoreNotice/scoreNotice.tsx`).
 */
import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';
import { act } from '@testing-library/react';

import {
  SCORE_NOTICE_ELEMENT_ID,
  SCORE_NOTICE_STATUS_ELEMENT_ID,
} from 'src/domIds';
import { Locale } from 'src/i18n';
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

import { ScoreNotice } from './scoreNotice';
import styles from './scoreNotice.module.css';

const NOTICE_RENDER_CASES = [
  {
    label: 'base points only',
    input: UI_CAPTURE_NOTICE_BASE,
    visual: '+10',
    announcement: 'Plus 10 points',
  },
  {
    label: 'base points plus fast bonus',
    input: UI_CAPTURE_NOTICE_FAST,
    visual: '+12 · Fast',
    announcement: 'Plus 12 points, fast bonus',
  },
  {
    label: 'base points plus streak bonus',
    input: UI_CAPTURE_NOTICE_STREAK,
    visual: '+11 · +1 streak',
    announcement: 'Plus 11 points, streak 3, plus 1 bonus',
  },
  {
    label: 'streak and fast bonuses',
    input: UI_CAPTURE_NOTICE_STREAK_FAST,
    visual: '+15 · +2 streak · Fast',
    announcement: 'Plus 15 points, streak 6, plus 2 bonus, fast bonus',
  },
] as const;

/** Spies on `requestAnimationFrame`/`cancelAnimationFrame` with manual flush. */
function installAnimationFrameQueue() {
  let nextId = 1;
  const pending = new Map<number, FrameRequestCallback>();
  const cancelledIds: number[] = [];

  spyOn(globalThis, 'requestAnimationFrame').mockImplementation((callback) => {
    const id = nextId;
    nextId += 1;
    pending.set(id, callback);
    return id;
  });
  spyOn(globalThis, 'cancelAnimationFrame').mockImplementation((id) => {
    cancelledIds.push(id);
    pending.delete(id);
  });

  return {
    cancelledIds,
    pendingIds: () => Array.from(pending.keys()),
    flushNext: () => {
      const next = pending.entries().next();
      if (next.done) {
        return;
      }
      const [id, callback] = next.value;
      pending.delete(id);
      callback(16);
    },
  };
}

describe('ScoreNotice', () => {
  afterEach(() => {
    mock.restore();
  });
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

  for (const { label, input, visual, announcement } of NOTICE_RENDER_CASES) {
    it(`formats ${label} with matching sibling aria-live text`, () => {
      const { container, ui } = renderWithUiStore(<ScoreNotice />);
      const overlay = getRequiredElement(container, SCORE_NOTICE_ELEMENT_ID);
      const status = getRequiredElement(
        container,
        SCORE_NOTICE_STATUS_ELEMENT_ID,
      );

      act(() => {
        ui.setView(BaseScreen.PLAYING);
        ui.hud.setCaptureNotice(input);
      });

      expect(overlay.hidden).toBe(false);
      expect(overlay.classList.contains(styles['score-notice--hidden'])).toBe(
        false,
      );
      expect(overlay.getAttribute('data-notice-token')).toBe('1');
      expect(overlay.textContent).toBe(visual);
      expect(status.textContent).toBe(announcement);
    });
  }

  it('increments data-notice-token across consecutive captures and clears cleanly', () => {
    const { container, ui } = renderWithUiStore(<ScoreNotice />);
    const overlay = getRequiredElement(container, SCORE_NOTICE_ELEMENT_ID);
    const status = getRequiredElement(
      container,
      SCORE_NOTICE_STATUS_ELEMENT_ID,
    );

    act(() => {
      ui.setView(BaseScreen.PLAYING);
      ui.hud.setCaptureNotice(UI_CAPTURE_NOTICE_BASE);
      ui.hud.setCaptureNotice(UI_CAPTURE_NOTICE_FAST);
    });
    expect(overlay.getAttribute('data-notice-token')).toBe('2');
    expect(overlay.textContent).toBe('+12 · Fast');
    expect(status.textContent).toBe('Plus 12 points, fast bonus');

    act(() => {
      ui.hud.clearCaptureNotice();
    });
    expect(overlay.hidden).toBe(true);
    expect(overlay.classList.contains(styles['score-notice--hidden'])).toBe(
      true,
    );
    expect(overlay.textContent).toBe('');
    expect(status.textContent).toBe('');
    expect(status.firstElementChild).toBeNull();
  });

  it('clears and repopulates the live region on the next frame for consecutive equal captures', () => {
    const frames = installAnimationFrameQueue();
    const { container, ui } = renderWithUiStore(<ScoreNotice />);
    const overlay = getRequiredElement(container, SCORE_NOTICE_ELEMENT_ID);
    const status = getRequiredElement(
      container,
      SCORE_NOTICE_STATUS_ELEMENT_ID,
    );

    act(() => {
      ui.setView(BaseScreen.PLAYING);
      ui.hud.setCaptureNotice(UI_CAPTURE_NOTICE_BASE);
    });
    const firstSpan = status.firstElementChild;
    expect(firstSpan).not.toBeNull();
    expect(status.textContent).toBe('Plus 10 points');
    expect(frames.pendingIds()).toEqual([]);

    act(() => {
      ui.hud.setCaptureNotice({ ...UI_CAPTURE_NOTICE_BASE, streak: 2 });
    });
    expect(overlay.hidden).toBe(false);
    expect(overlay.textContent).toBe('+10');
    expect(overlay.getAttribute('data-notice-token')).toBe('2');
    expect(status.textContent).toBe('');
    expect(status.firstElementChild).toBeNull();
    expect(frames.pendingIds()).toEqual([1]);

    act(() => {
      frames.flushNext();
    });
    const secondSpan = status.firstElementChild;
    expect(secondSpan).not.toBeNull();
    expect(secondSpan).not.toBe(firstSpan);
    expect(status.textContent).toBe('Plus 10 points');
    expect(frames.pendingIds()).toEqual([]);
  });

  it('cancels a pending identical-notice frame when cleared, replaced, or unmounted', () => {
    const frames = installAnimationFrameQueue();
    const { container, ui, unmount } = renderWithUiStore(<ScoreNotice />);
    const status = getRequiredElement(
      container,
      SCORE_NOTICE_STATUS_ELEMENT_ID,
    );

    act(() => {
      ui.setView(BaseScreen.PLAYING);
      ui.hud.setCaptureNotice(UI_CAPTURE_NOTICE_BASE);
    });
    act(() => {
      ui.hud.setCaptureNotice({ ...UI_CAPTURE_NOTICE_BASE, streak: 2 });
    });
    expect(frames.pendingIds()).toEqual([1]);
    expect(status.textContent).toBe('');

    act(() => {
      ui.hud.clearCaptureNotice();
    });
    expect(frames.cancelledIds).toEqual([1]);
    expect(frames.pendingIds()).toEqual([]);
    expect(status.textContent).toBe('');

    act(() => {
      ui.hud.setCaptureNotice(UI_CAPTURE_NOTICE_BASE);
    });
    act(() => {
      ui.hud.setCaptureNotice({ ...UI_CAPTURE_NOTICE_BASE, streak: 2 });
    });
    expect(frames.pendingIds()).toEqual([2]);

    act(() => {
      ui.hud.setCaptureNotice(UI_CAPTURE_NOTICE_FAST);
    });
    expect(frames.cancelledIds).toEqual([1, 2]);
    expect(frames.pendingIds()).toEqual([]);
    expect(status.textContent).toBe('Plus 12 points, fast bonus');

    act(() => {
      ui.hud.setCaptureNotice(UI_CAPTURE_NOTICE_FAST);
    });
    expect(frames.pendingIds()).toEqual([3]);

    unmount();
    expect(frames.cancelledIds).toEqual([1, 2, 3]);
    expect(frames.pendingIds()).toEqual([]);
  });

  it('hides and clears automatically on modal open, view leave, and PLAYING reload', () => {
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
    expect(status.textContent).toBe(
      'Plus 15 points, streak 6, plus 2 bonus, fast bonus',
    );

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
      ui.setView(BaseScreen.PLAYING);
    });
    expect(overlay.hidden).toBe(true);
    expect(status.textContent).toBe('');

    act(() => {
      ui.hud.setCaptureNotice(UI_CAPTURE_NOTICE_FAST);
      ui.setView(BaseScreen.MAIN_MENU);
    });
    expect(overlay.hidden).toBe(true);
    expect(status.textContent).toBe('');
  });

  it('declares pointer-events: none, wrapping pill, and stage overlay CSS positioning', async () => {
    const css = await Bun.file(
      new URL('./scoreNotice.module.css', import.meta.url),
    ).text();
    expect(css).toMatch(/\.score-notice\s*\{[^}]*position:\s*absolute;/s);
    expect(css).toMatch(/\.score-notice\s*\{[^}]*pointer-events:\s*none;/s);
    expect(css).toMatch(
      /\.score-notice\s*\{[^}]*z-index:\s*var\(--z-stage-overlay\);/s,
    );
    expect(css).not.toMatch(
      /\.score-notice__pill\s*\{[^}]*white-space:\s*nowrap;/s,
    );
    expect(css).toMatch(
      /\.score-notice__pill\s*\{[^}]*overflow-wrap:\s*anywhere;/s,
    );
  });

  it('localizes Fast pill label and polite screen-reader announcement live in RU', () => {
    const { container, ui } = renderWithUiStore(<ScoreNotice />);
    const overlay = getRequiredElement(container, SCORE_NOTICE_ELEMENT_ID);
    const status = getRequiredElement(
      container,
      SCORE_NOTICE_STATUS_ELEMENT_ID,
    );

    act(() => {
      ui.setView(BaseScreen.PLAYING);
      ui.hud.setCaptureNotice(UI_CAPTURE_NOTICE_STREAK_FAST);
      ui.setLocale(Locale.RU);
    });
    expect(overlay.textContent).toBe('+15 · +2 серия · Быстро');
    expect(status.textContent).toBe(
      'Плюс 15 очков, серия 6, бонус плюс 2, бонус за скорость',
    );

    act(() => {
      ui.hud.setCaptureNotice(UI_CAPTURE_NOTICE_BASE);
    });
    expect(overlay.textContent).toBe('+10');
    expect(status.textContent).toBe('Плюс 10 очков');
  });
});
