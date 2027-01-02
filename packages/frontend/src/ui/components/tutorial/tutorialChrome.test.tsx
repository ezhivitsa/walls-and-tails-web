/**
 * Unit tests for the responsive slot-substituted `TutorialChrome` component
 * (`src/ui/components/tutorial/tutorialChrome.tsx`).
 */
import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';
import { act, fireEvent, screen } from '@testing-library/react';

import {
  TUTORIAL_CHROME_ELEMENT_ID,
  TUTORIAL_COPY_ELEMENT_ID,
  TUTORIAL_FEEDBACK_ELEMENT_ID,
  TUTORIAL_NEXT_BUTTON_ID,
  TUTORIAL_PROGRESS_ELEMENT_ID,
  TUTORIAL_PROMPT_ELEMENT_ID,
  TUTORIAL_SKIP_BUTTON_ID,
  TUTORIAL_TITLE_ELEMENT_ID,
} from 'src/domIds';
import { Locale } from 'src/i18n';
import { TutorialBoardId, TutorialPromptKey } from 'src/tutorial';
import {
  UI_TUTORIAL_AWAITING_STATE,
  UI_TUTORIAL_BLOCKED_STATE,
  UI_TUTORIAL_COMPLETE_STATE,
  UI_TUTORIAL_OFF_PATH_STATE,
} from 'src/ui/testing/testData';
import {
  getRequiredElement,
  renderWithUiStore,
} from 'src/ui/testing/testUtils';
import { ActiveModal, BaseScreen } from 'src/ui/types';

import { TutorialChrome } from './tutorialChrome';
import styles from './tutorialChrome.module.css';

describe('TutorialChrome', () => {
  afterEach(() => {
    mock.restore();
  });

  it('stays hidden outside TUTORIAL or without tutorialState and reflects busy inertness', () => {
    const { container, ui } = renderWithUiStore(<TutorialChrome />);

    const section = getRequiredElement(container, TUTORIAL_CHROME_ELEMENT_ID);
    expect(section.hidden).toBe(true);
    expect(section.classList.contains(styles['tutorial--hidden'])).toBe(true);
    expect(section.getAttribute('aria-label')).toBe('Interactive tutorial');
    expect(section.getAttribute('aria-labelledby')).toBeNull();

    // TUTORIAL screen with no state stays hidden and un-covered even with a modal.
    act(() => {
      ui.setView(BaseScreen.TUTORIAL, ActiveModal.BOARD_GUIDE);
    });
    expect(section.hidden).toBe(true);
    expect(section.inert).toBe(false);
    expect(section.getAttribute('aria-hidden')).toBeNull();

    act(() => {
      ui.setView(BaseScreen.TUTORIAL);
      ui.tutorial.setState(UI_TUTORIAL_AWAITING_STATE);
    });
    expect(section.hidden).toBe(false);
    expect(section.classList.contains(styles['tutorial--hidden'])).toBe(false);
    expect(section.getAttribute('aria-labelledby')).toBe(
      TUTORIAL_TITLE_ELEMENT_ID,
    );
    expect(section.getAttribute('aria-label')).toBeNull();
    expect(section.inert).toBe(false);
    expect(section.getAttribute('aria-hidden')).toBeNull();

    act(() => {
      ui.setBusy(true);
    });
    expect(section.inert).toBe(true);
    expect(section.getAttribute('aria-hidden')).toBeNull();

    act(() => {
      ui.setBusy(false);
      ui.setView(BaseScreen.TUTORIAL, ActiveModal.BOARD_GUIDE);
    });
    expect(section.hidden).toBe(false);
    expect(section.inert).toBe(true);
    expect(section.getAttribute('aria-hidden')).toBe('true');

    // Hidden tutorial stays free of modal inert / aria-hidden on PLAYING.
    act(() => {
      ui.setView(BaseScreen.PLAYING, ActiveModal.BOARD_GUIDE);
    });
    expect(section.hidden).toBe(true);
    expect(section.inert).toBe(false);
    expect(section.getAttribute('aria-hidden')).toBeNull();
  });

  it('isolates chrome behind a modal with busy false and defers heading and proceed focus until close', () => {
    const { container, ui } = renderWithUiStore(<TutorialChrome />);
    const chrome = getRequiredElement(container, TUTORIAL_CHROME_ELEMENT_ID);

    act(() => {
      ui.tutorial.setState(UI_TUTORIAL_AWAITING_STATE);
      ui.setView(BaseScreen.TUTORIAL, ActiveModal.BOARD_GUIDE);
    });
    const title = getRequiredElement(container, TUTORIAL_TITLE_ELEMENT_ID);
    expect(chrome.inert).toBe(true);
    expect(chrome.getAttribute('aria-hidden')).toBe('true');
    expect(document.activeElement).not.toBe(title);

    act(() => {
      ui.setView(BaseScreen.TUTORIAL);
    });
    expect(chrome.inert).toBe(false);
    expect(chrome.getAttribute('aria-hidden')).toBeNull();
    expect(document.activeElement).toBe(title);

    act(() => {
      ui.tutorial.setState(UI_TUTORIAL_COMPLETE_STATE);
      ui.setView(BaseScreen.TUTORIAL, ActiveModal.BOARD_GUIDE);
      ui.tutorial.focusProceed();
    });
    const nextBtn = getRequiredElement<HTMLButtonElement>(
      container,
      TUTORIAL_NEXT_BUTTON_ID,
    );
    expect(chrome.inert).toBe(true);
    expect(chrome.getAttribute('aria-hidden')).toBe('true');
    expect(document.activeElement).not.toBe(nextBtn);

    act(() => {
      ui.setView(BaseScreen.TUTORIAL);
    });
    expect(chrome.inert).toBe(false);
    expect(document.activeElement).toBe(nextBtn);
  });

  it('renders step progress, title, polite prompt, and blocked vs hint feedback callouts', () => {
    const { container, ui } = renderWithUiStore(<TutorialChrome />);

    act(() => {
      ui.tutorial.setState(UI_TUTORIAL_AWAITING_STATE);
      ui.setView(BaseScreen.TUTORIAL);
    });

    const progress = getRequiredElement(
      container,
      TUTORIAL_PROGRESS_ELEMENT_ID,
    );
    const title = getRequiredElement(container, TUTORIAL_TITLE_ELEMENT_ID);
    const prompt = getRequiredElement(container, TUTORIAL_PROMPT_ELEMENT_ID);

    expect(progress.textContent).toBe('1 / 3');
    expect(progress.getAttribute('role')).toBe('img');
    expect(progress.getAttribute('aria-label')).toBe('Board 1 of 3');
    expect(title.tagName).toBe('H1');
    expect(
      screen.getByRole('heading', { level: 1, name: 'Wrap edges & capture' }),
    ).toBe(title);
    expect(title.textContent).toBe('Wrap edges & capture');
    expect(title.tabIndex).toBe(-1);
    expect(prompt.textContent).toBe(
      'Count down to 2 or 1 before capturing the green target. Move up first.',
    );
    expect(prompt.getAttribute('aria-live')).toBe('polite');
    expect(prompt.getAttribute('aria-atomic')).toBe('true');

    // Status live region stays mounted before the first feedback arrives.
    const statusRegion = container.querySelector('[role="status"]');
    expect(statusRegion).not.toBeNull();
    expect(
      container.querySelector(`#${TUTORIAL_FEEDBACK_ELEMENT_ID}`),
    ).toBeNull();

    act(() => {
      ui.tutorial.setState(UI_TUTORIAL_BLOCKED_STATE);
    });
    const blockedFeedback = getRequiredElement(
      container,
      TUTORIAL_FEEDBACK_ELEMENT_ID,
    );
    expect(statusRegion?.contains(blockedFeedback)).toBe(true);
    expect(blockedFeedback.textContent).toBe(
      'Blocked while your number is 3 — count down to 2 or 1 first.',
    );
    expect(
      blockedFeedback.classList.contains(styles['tutorial__feedback--blocked']),
    ).toBe(true);

    act(() => {
      ui.tutorial.setState(UI_TUTORIAL_OFF_PATH_STATE);
    });
    const hintFeedback = getRequiredElement(
      container,
      TUTORIAL_FEEDBACK_ELEMENT_ID,
    );
    expect(statusRegion?.contains(hintFeedback)).toBe(true);
    expect(hintFeedback.textContent).toBe(
      'Move up first to count down toward the wrap edge.',
    );
    expect(
      hintFeedback.classList.contains(styles['tutorial__feedback--hint']),
    ).toBe(true);
  });

  it('focuses heading on entry and board advance without stealing feedback focus, and hides Skip on final completion', () => {
    const { container, ui, calls } = renderWithUiStore(<TutorialChrome />);

    act(() => {
      ui.setBusy(true);
      ui.tutorial.setState(UI_TUTORIAL_AWAITING_STATE);
      ui.setView(BaseScreen.TUTORIAL);
    });

    const title = getRequiredElement(container, TUTORIAL_TITLE_ELEMENT_ID);
    const skipBtn = getRequiredElement<HTMLButtonElement>(
      container,
      TUTORIAL_SKIP_BUTTON_ID,
    );
    const nextBtn = getRequiredElement<HTMLButtonElement>(
      container,
      TUTORIAL_NEXT_BUTTON_ID,
    );
    expect(document.activeElement).not.toBe(title);

    // Clearing busy focuses the lesson heading on tutorial entry.
    act(() => {
      ui.setBusy(false);
    });
    expect(document.activeElement).toBe(title);
    expect(skipBtn.textContent).toBe('Skip');
    expect(nextBtn.textContent).toBe('Next');
    expect(nextBtn.disabled).toBe(true);

    // Clicking disabled Next does not invoke proceed callback.
    fireEvent.click(nextBtn);
    expect(calls).toEqual([]);

    // Feedback updates do not steal focus from the user's current control.
    skipBtn.focus();
    act(() => {
      ui.tutorial.setState(UI_TUTORIAL_BLOCKED_STATE);
    });
    expect(document.activeElement).toBe(skipBtn);

    fireEvent.click(skipBtn);
    expect(calls).toEqual(['tutorial-skip']);

    // Advancing to Board 2 relocates focus to the new lesson heading.
    act(() => {
      ui.tutorial.setState({
        ...UI_TUTORIAL_AWAITING_STATE,
        boardId: TutorialBoardId.ZERO_STEP_RESET,
        boardNumber: 2,
      });
    });
    expect(document.activeElement).toBe(title);
    expect(title.textContent).toBe('0-step reset');

    // Completing Board 3 hides Skip and focuses primary CTA once non-busy.
    act(() => {
      ui.setBusy(true);
      ui.tutorial.setState(UI_TUTORIAL_COMPLETE_STATE);
      ui.tutorial.focusProceed();
    });
    expect(container.querySelector(`#${TUTORIAL_SKIP_BUTTON_ID}`)).toBeNull();
    expect(nextBtn.disabled).toBe(false);
    expect(nextBtn.textContent).toBe('Start Playing');
    expect(document.activeElement).not.toBe(nextBtn);

    act(() => {
      ui.setBusy(false);
    });
    expect(document.activeElement).toBe(nextBtn);
    expect(screen.getByRole('button', { name: 'Start Playing' })).toBe(nextBtn);

    fireEvent.click(nextBtn);
    expect(calls).toEqual(['tutorial-skip', 'tutorial-proceed']);

    // Re-opening the tutorial after hiding focuses Board 1's heading again.
    act(() => {
      ui.setView(BaseScreen.MAIN_MENU);
    });
    act(() => {
      ui.tutorial.setState(UI_TUTORIAL_AWAITING_STATE);
      ui.setView(BaseScreen.TUTORIAL);
    });
    expect(document.activeElement).toBe(
      getRequiredElement(container, TUTORIAL_TITLE_ELEMENT_ID),
    );
  });

  it('exposes the tutorial copy container as a focusable named region', () => {
    const { container, ui } = renderWithUiStore(<TutorialChrome />);

    act(() => {
      ui.tutorial.setState(UI_TUTORIAL_AWAITING_STATE);
      ui.setView(BaseScreen.TUTORIAL);
    });

    const copyRegion = getRequiredElement(container, TUTORIAL_COPY_ELEMENT_ID);
    expect(copyRegion.tabIndex).toBe(0);
    expect(copyRegion.getAttribute('role')).toBe('region');
    expect(copyRegion.getAttribute('aria-label')).toBe('Tutorial instructions');
  });

  it('resets chrome and copy scrollTop when the prompt changes without resetting on same-step feedback', () => {
    const { container, ui } = renderWithUiStore(<TutorialChrome />);
    act(() => {
      ui.tutorial.setState(UI_TUTORIAL_AWAITING_STATE);
      ui.setView(BaseScreen.TUTORIAL);
    });
    const chrome = getRequiredElement(container, TUTORIAL_CHROME_ELEMENT_ID);
    const copyRegion = getRequiredElement(container, TUTORIAL_COPY_ELEMENT_ID);
    chrome.scrollTop = 32;
    copyRegion.scrollTop = 48;

    // Feedback on the same prompt must keep existing scroll offsets intact.
    act(() => {
      ui.tutorial.setState(UI_TUTORIAL_BLOCKED_STATE);
    });
    expect(chrome.scrollTop).toBe(32);
    expect(copyRegion.scrollTop).toBe(48);

    act(() => {
      ui.tutorial.setState({
        ...UI_TUTORIAL_AWAITING_STATE,
        prompt: { key: TutorialPromptKey.WRAP_CROSS_EDGE },
      });
    });

    expect(chrome.scrollTop).toBe(0);
    expect(copyRegion.scrollTop).toBe(0);
  });

  it('scrolls newly mounted feedback into view without stealing focus', () => {
    const { container, ui } = renderWithUiStore(<TutorialChrome />);
    const scrollIntoViewSpy = spyOn(
      Element.prototype,
      'scrollIntoView',
    ).mockImplementation(() => undefined);
    act(() => {
      ui.tutorial.setState(UI_TUTORIAL_AWAITING_STATE);
      ui.setView(BaseScreen.TUTORIAL);
    });
    const skipBtn = getRequiredElement(container, TUTORIAL_SKIP_BUTTON_ID);
    skipBtn.focus();
    scrollIntoViewSpy.mockClear();

    act(() => {
      ui.tutorial.setState(UI_TUTORIAL_BLOCKED_STATE);
    });

    expect(scrollIntoViewSpy).toHaveBeenCalledWith({ block: 'nearest' });
    expect(document.activeElement).toBe(skipBtn);
  });

  it('re-scrolls feedback into view when the same blocked message repeats', () => {
    const { ui } = renderWithUiStore(<TutorialChrome />);
    const scrollIntoViewSpy = spyOn(
      Element.prototype,
      'scrollIntoView',
    ).mockImplementation(() => undefined);
    act(() => {
      ui.tutorial.setState(UI_TUTORIAL_BLOCKED_STATE);
      ui.setView(BaseScreen.TUTORIAL);
    });
    scrollIntoViewSpy.mockClear();

    act(() => {
      ui.tutorial.setState(UI_TUTORIAL_BLOCKED_STATE);
    });

    expect(scrollIntoViewSpy).toHaveBeenCalledWith({ block: 'nearest' });
  });

  it('recomputes tutorial copy, aria-labels, feedback, and action labels live when locale switches to RU', () => {
    const { container, ui } = renderWithUiStore(<TutorialChrome />);
    const section = getRequiredElement(container, TUTORIAL_CHROME_ELEMENT_ID);

    act(() => {
      ui.setLocale(Locale.RU);
    });
    expect(section.getAttribute('aria-label')).toBe('Интерактивное обучение');

    act(() => {
      ui.tutorial.setState(UI_TUTORIAL_BLOCKED_STATE);
      ui.setView(BaseScreen.TUTORIAL);
    });
    expect(
      getRequiredElement(container, TUTORIAL_PROGRESS_ELEMENT_ID).getAttribute(
        'aria-label',
      ),
    ).toBe('Поле 1 из 3');
    expect(
      getRequiredElement(container, TUTORIAL_COPY_ELEMENT_ID).getAttribute(
        'aria-label',
      ),
    ).toBe('Инструкции обучения');
    expect(
      getRequiredElement(container, TUTORIAL_TITLE_ELEMENT_ID).textContent,
    ).toBe('Края поля и цель');
    expect(
      getRequiredElement(container, TUTORIAL_PROMPT_ELEMENT_ID).textContent,
    ).toBe(
      'Уменьшите число до 2 или 1, прежде чем захватить зелёную цель. Сначала шагните вверх.',
    );
    expect(
      getRequiredElement(container, TUTORIAL_FEEDBACK_ELEMENT_ID).textContent,
    ).toBe('Заблокировано при числе 3 — сначала уменьшите его до 2 или 1.');
    expect(
      getRequiredElement(container, TUTORIAL_SKIP_BUTTON_ID).textContent,
    ).toBe('Пропустить');
    expect(
      getRequiredElement(container, TUTORIAL_NEXT_BUTTON_ID).textContent,
    ).toBe('Далее');

    act(() => {
      ui.tutorial.setState(UI_TUTORIAL_COMPLETE_STATE);
    });
    expect(
      getRequiredElement(container, TUTORIAL_NEXT_BUTTON_ID).textContent,
    ).toBe('Начать игру');
  });
});
