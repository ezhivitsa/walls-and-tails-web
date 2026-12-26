/**
 * Unit tests for the responsive slot-substituted `TutorialChrome` component
 * (`src/ui/components/tutorial/TutorialChrome.tsx`).
 */
import { describe, expect, it } from 'bun:test';
import { act, fireEvent, screen } from '@testing-library/react';

import {
  TUTORIAL_CHROME_ELEMENT_ID,
  TUTORIAL_FEEDBACK_ELEMENT_ID,
  TUTORIAL_NEXT_BUTTON_ID,
  TUTORIAL_PROGRESS_ELEMENT_ID,
  TUTORIAL_PROMPT_ELEMENT_ID,
  TUTORIAL_SKIP_BUTTON_ID,
  TUTORIAL_TITLE_ELEMENT_ID,
} from 'src/domIds';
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
import { UiScreen } from 'src/ui/types';

import { TutorialChrome } from './TutorialChrome';
import styles from './TutorialChrome.module.css';

describe('TutorialChrome', () => {
  it('stays hidden outside TUTORIAL or without tutorialState and reflects busy inertness', () => {
    const { container, ui } = renderWithUiStore(<TutorialChrome />);

    const section = getRequiredElement(container, TUTORIAL_CHROME_ELEMENT_ID);
    expect(section.hidden).toBe(true);
    expect(section.classList.contains(styles['tutorial--hidden'])).toBe(true);
    expect(section.getAttribute('aria-label')).toBe('Interactive tutorial');
    expect(section.getAttribute('aria-labelledby')).toBeNull();

    // TUTORIAL screen with no state yet stays safely hidden.
    act(() => {
      ui.setScreen(UiScreen.TUTORIAL);
    });
    expect(section.hidden).toBe(true);

    act(() => {
      ui.tutorial.setState(UI_TUTORIAL_AWAITING_STATE);
    });
    expect(section.hidden).toBe(false);
    expect(section.classList.contains(styles['tutorial--hidden'])).toBe(false);
    expect(section.getAttribute('aria-labelledby')).toBe(
      TUTORIAL_TITLE_ELEMENT_ID,
    );
    expect(section.getAttribute('aria-label')).toBeNull();
    expect(section.inert).toBe(false);

    act(() => {
      ui.setBusy(true);
    });
    expect(section.inert).toBe(true);

    act(() => {
      ui.setBusy(false);
      ui.setScreen(UiScreen.PLAYING);
    });
    expect(section.hidden).toBe(true);
  });

  it('renders step progress, title, polite prompt, and blocked vs hint feedback callouts', () => {
    const { container, ui } = renderWithUiStore(<TutorialChrome />);

    act(() => {
      ui.tutorial.setState(UI_TUTORIAL_AWAITING_STATE);
      ui.setScreen(UiScreen.TUTORIAL);
    });

    const progress = getRequiredElement(
      container,
      TUTORIAL_PROGRESS_ELEMENT_ID,
    );
    const title = getRequiredElement(container, TUTORIAL_TITLE_ELEMENT_ID);
    const prompt = getRequiredElement(container, TUTORIAL_PROMPT_ELEMENT_ID);

    expect(progress.textContent).toBe('1 / 3');
    expect(progress.getAttribute('aria-label')).toBe('Board 1 of 3');
    expect(title.textContent).toBe(UI_TUTORIAL_AWAITING_STATE.title);
    expect(prompt.textContent).toBe(UI_TUTORIAL_AWAITING_STATE.prompt);
    expect(prompt.getAttribute('aria-live')).toBe('polite');
    expect(prompt.getAttribute('aria-atomic')).toBe('true');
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
    expect(blockedFeedback.textContent).toBe(
      UI_TUTORIAL_BLOCKED_STATE.feedbackMessage ?? '',
    );
    expect(blockedFeedback.getAttribute('role')).toBe('status');
    expect(blockedFeedback.getAttribute('aria-live')).toBe('polite');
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
    expect(hintFeedback.textContent).toBe(
      UI_TUTORIAL_OFF_PATH_STATE.feedbackMessage ?? '',
    );
    expect(
      hintFeedback.classList.contains(styles['tutorial__feedback--hint']),
    ).toBe(true);
  });

  it('disables Next while awaiting a move, dispatches Skip and Proceed, and focuses CTA on completion', () => {
    const { container, ui, calls } = renderWithUiStore(<TutorialChrome />);

    act(() => {
      ui.tutorial.setState(UI_TUTORIAL_AWAITING_STATE);
      ui.setScreen(UiScreen.TUTORIAL);
    });

    const skipBtn = getRequiredElement<HTMLButtonElement>(
      container,
      TUTORIAL_SKIP_BUTTON_ID,
    );
    const nextBtn = getRequiredElement<HTMLButtonElement>(
      container,
      TUTORIAL_NEXT_BUTTON_ID,
    );
    expect(skipBtn.textContent).toBe('Skip');
    expect(nextBtn.textContent).toBe('Next');
    expect(nextBtn.disabled).toBe(true);

    // Clicking disabled Next does not dispatch proceed.
    fireEvent.click(nextBtn);
    expect(calls).toEqual([]);

    fireEvent.click(skipBtn);
    expect(calls).toEqual(['tutorial-skip']);

    // Completing Board 3 enables primary CTA and focuses it once non-busy.
    act(() => {
      ui.setBusy(true);
      ui.tutorial.setState(UI_TUTORIAL_COMPLETE_STATE);
      ui.tutorial.focusProceed();
    });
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
  });
});
