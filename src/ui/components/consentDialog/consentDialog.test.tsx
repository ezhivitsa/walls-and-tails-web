/**
 * Unit tests for the first-visit `ConsentDialog` modal component
 * (`src/ui/components/consentDialog/consentDialog.tsx`).
 */
import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';

import {
  ANALYTICS_CONSENT_ACCEPT_BUTTON_ID,
  ANALYTICS_CONSENT_BODY_ID,
  ANALYTICS_CONSENT_DECLINE_BUTTON_ID,
  ANALYTICS_CONSENT_ELEMENT_ID,
  ANALYTICS_CONSENT_HEADING_ID,
} from 'src/domIds';
import { getMessages, Locale, SUPPORTED_LOCALES } from 'src/i18n';
import {
  getRequiredElement,
  renderWithUiStore,
} from 'src/ui/testing/testUtils';
import { ActiveModal, BaseScreen } from 'src/ui/types';

import buttonStyles from '../button/sketchButton.module.css';
import { ConsentDialog } from './consentDialog';

const CANCEL_EVENT = 'cancel';

/** Renders a configured `ConsentDialog` and opens `ANALYTICS_CONSENT`. */
function renderOpenedConsentDialog(initialLocale: Locale = Locale.EN) {
  const harness = renderWithUiStore(<ConsentDialog />, {
    storeOptions: {
      initialAnalyticsConfigured: true,
      initialLocale,
    },
  });
  act(() => {
    harness.ui.setView(BaseScreen.MAIN_MENU, ActiveModal.ANALYTICS_CONSENT);
  });
  const dialog = getRequiredElement<HTMLDialogElement>(
    harness.container,
    ANALYTICS_CONSENT_ELEMENT_ID,
  );
  const declineBtn = getRequiredElement<HTMLButtonElement>(
    harness.container,
    ANALYTICS_CONSENT_DECLINE_BUTTON_ID,
  );
  const acceptBtn = getRequiredElement<HTMLButtonElement>(
    harness.container,
    ANALYTICS_CONSENT_ACCEPT_BUTTON_ID,
  );
  return { ...harness, dialog, declineBtn, acceptBtn };
}

describe('ConsentDialog', () => {
  afterEach(() => {
    mock.restore();
  });

  it('mounts zero DOM nodes when analytics is unconfigured even if ANALYTICS_CONSENT is requested', () => {
    const { container, ui } = renderWithUiStore(<ConsentDialog />);

    expect(container.querySelector('dialog')).toBeNull();
    expect(
      container.querySelector(`#${ANALYTICS_CONSENT_ELEMENT_ID}`),
    ).toBeNull();

    act(() => {
      ui.setView(BaseScreen.MAIN_MENU, ActiveModal.ANALYTICS_CONSENT);
    });
    expect(container.querySelector('dialog')).toBeNull();
    expect(
      container.querySelector(`#${ANALYTICS_CONSENT_ELEMENT_ID}`),
    ).toBeNull();
  });

  it('opens with equal-weight Decline/Accept buttons, Decline initial focus, ARIA attributes, and Escape decline', () => {
    const { container, dialog, declineBtn, acceptBtn, calls, ui, unmount } =
      renderOpenedConsentDialog();

    expect(dialog.open).toBe(true);
    expect(dialog.getAttribute('aria-labelledby')).toBe(
      ANALYTICS_CONSENT_HEADING_ID,
    );
    expect(dialog.getAttribute('aria-describedby')).toBe(
      ANALYTICS_CONSENT_BODY_ID,
    );
    expect(
      getRequiredElement(container, ANALYTICS_CONSENT_HEADING_ID).tagName,
    ).toBe('H2');
    expect(
      getRequiredElement(container, ANALYTICS_CONSENT_HEADING_ID).textContent,
    ).toBe('Help improve Walls and Tails?');
    expect(
      getRequiredElement(container, ANALYTICS_CONSENT_BODY_ID).textContent,
    ).toContain('Google Analytics');
    expect(declineBtn.textContent).toBe('Decline');
    expect(acceptBtn.textContent).toBe('Accept');

    // Equal visual weight: neither PRIMARY nor DANGER nudging on either button.
    for (const button of [declineBtn, acceptBtn]) {
      expect(
        button.classList.contains(buttonStyles['sketch-button--primary']),
      ).toBe(false);
      expect(
        button.classList.contains(buttonStyles['sketch-button--danger']),
      ).toBe(false);
    }

    // Safe default initial focus lands on Decline.
    expect(document.activeElement).toBe(declineBtn);

    fireEvent.click(declineBtn);
    fireEvent.click(acceptBtn);
    const cancelEvent = new Event(CANCEL_EVENT, { cancelable: true });
    dialog.dispatchEvent(cancelEvent);

    expect(cancelEvent.defaultPrevented).toBe(true);
    expect(calls).toEqual([
      'set-analytics-consent:false',
      'set-analytics-consent:true',
      'set-analytics-consent:false',
    ]);

    // Closing while idle closes the native dialog; unmount closes an open one.
    act(() => {
      ui.setView(BaseScreen.MAIN_MENU);
    });
    expect(dialog.open).toBe(false);

    act(() => {
      ui.setView(BaseScreen.MAIN_MENU, ActiveModal.ANALYTICS_CONSENT);
    });
    expect(dialog.open).toBe(true);
    unmount();
    expect(dialog.open).toBe(false);
  });

  it('defers initial Decline focus and ignores Escape cancel while busy', () => {
    const { container, ui, calls } = renderWithUiStore(<ConsentDialog />, {
      storeOptions: { initialAnalyticsConfigured: true },
    });
    const dialog = getRequiredElement<HTMLDialogElement>(
      container,
      ANALYTICS_CONSENT_ELEMENT_ID,
    );
    const declineBtn = getRequiredElement<HTMLButtonElement>(
      container,
      ANALYTICS_CONSENT_DECLINE_BUTTON_ID,
    );
    const focusSpy = spyOn(declineBtn, 'focus');

    act(() => {
      ui.setBusy(true);
      ui.setView(BaseScreen.MAIN_MENU, ActiveModal.ANALYTICS_CONSENT);
    });
    expect(dialog.open).toBe(true);
    expect(dialog.inert).toBe(true);
    expect(focusSpy).not.toHaveBeenCalled();

    const busyCancel = new Event(CANCEL_EVENT, { cancelable: true });
    dialog.dispatchEvent(busyCancel);
    expect(busyCancel.defaultPrevented).toBe(true);
    expect(calls).toEqual([]);

    act(() => {
      ui.setBusy(false);
    });
    expect(dialog.inert).toBe(false);
    expect(document.activeElement).toBe(declineBtn);
  });

  it('announces sound toggles inside the open dialog and renders all 6 locales live', () => {
    const { container, dialog, declineBtn, acceptBtn, ui } =
      renderOpenedConsentDialog();
    const status = dialog.querySelector('[role="status"]');

    expect(status?.getAttribute('aria-live')).toBe('polite');
    expect(status?.textContent).toBe('');

    act(() => {
      ui.setSoundEnabled(false);
    });
    expect(status?.textContent).toBe('Sound effects off');

    for (const locale of SUPPORTED_LOCALES) {
      const expected = getMessages(locale).analyticsConsent;
      act(() => {
        ui.setLocale(locale);
      });
      expect(
        getRequiredElement(container, ANALYTICS_CONSENT_HEADING_ID).textContent,
      ).toBe(expected.title);
      expect(
        getRequiredElement(container, ANALYTICS_CONSENT_BODY_ID).textContent,
      ).toBe(expected.description);
      expect(declineBtn.textContent).toBe(expected.decline);
      expect(acceptBtn.textContent).toBe(expected.accept);
    }
    expect(status?.textContent).toBe('');

    act(() => {
      ui.setLocale(Locale.RU);
      ui.setSoundEnabled(true);
    });
    expect(status?.textContent).toBe('Звуковые эффекты включены');

    act(() => {
      ui.setView(BaseScreen.MAIN_MENU);
    });
    expect(status?.textContent).toBe('');
  });
});
