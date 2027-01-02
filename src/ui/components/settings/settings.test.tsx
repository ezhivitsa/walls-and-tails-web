/**
 * Unit tests for the full-viewport `SettingsScreen` overlay and modal
 * `SettingsDialog` sharing live-applied Sound and Language controls
 * (`src/ui/components/settings/`).
 */
import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';
import { act, fireEvent, screen } from '@testing-library/react';
import { createRef } from 'react';

import {
  SETTINGS_BACK_BUTTON_ID,
  SETTINGS_CLOSE_BUTTON_ID,
  SETTINGS_DIALOG_ANALYTICS_HINT_ID,
  SETTINGS_DIALOG_ANALYTICS_LABEL_ID,
  SETTINGS_DIALOG_ANALYTICS_TOGGLE_ID,
  SETTINGS_DIALOG_ELEMENT_ID,
  SETTINGS_DIALOG_HEADING_ID,
  SETTINGS_DIALOG_LANGUAGE_SELECT_ID,
  SETTINGS_DIALOG_SOUND_LABEL_ID,
  SETTINGS_DIALOG_SOUND_TOGGLE_ID,
  SETTINGS_SCREEN_ANALYTICS_HINT_ID,
  SETTINGS_SCREEN_ANALYTICS_LABEL_ID,
  SETTINGS_SCREEN_ANALYTICS_TOGGLE_ID,
  SETTINGS_SCREEN_ELEMENT_ID,
  SETTINGS_SCREEN_HEADING_ID,
  SETTINGS_SCREEN_LANGUAGE_SELECT_ID,
  SETTINGS_SCREEN_SOUND_LABEL_ID,
  SETTINGS_SCREEN_SOUND_TOGGLE_ID,
} from 'src/domIds';
import { Locale, LOCALE_AUTONYMS, SUPPORTED_LOCALES } from 'src/i18n';
import {
  getRequiredElement,
  renderWithUiStore,
} from 'src/ui/testing/testUtils';
import { ActiveModal, BaseScreen } from 'src/ui/types';

import buttonStyles from '../button/sketchButton.module.css';
import { SOUND_GEOMETRY_ATTRIBUTE, SoundIconGeometry } from '../icons';
import styles from './settings.module.css';
import { SettingsDialog } from './settingsDialog';
import { SettingsScreen } from './settingsScreen';

const CANCEL_EVENT = 'cancel';
const WAVES_SELECTOR = `[${SOUND_GEOMETRY_ATTRIBUTE}="${SoundIconGeometry.WAVES}"]`;
const SLASH_SELECTOR = `[${SOUND_GEOMETRY_ATTRIBUTE}="${SoundIconGeometry.SLASH}"]`;

describe('SettingsScreen', () => {
  it('toggles visibility, hidden modifier, and busy or modal inertness', () => {
    const { container, ui } = renderWithUiStore(<SettingsScreen />);
    const section = getRequiredElement(container, SETTINGS_SCREEN_ELEMENT_ID);

    expect(section.hidden).toBe(true);
    expect(section.classList.contains(styles['settings--hidden'])).toBe(true);
    expect(section.getAttribute('aria-labelledby')).toBe(
      SETTINGS_SCREEN_HEADING_ID,
    );

    act(() => {
      ui.setView(BaseScreen.SETTINGS);
    });
    const heading = getRequiredElement(container, SETTINGS_SCREEN_HEADING_ID);
    expect(heading.tagName).toBe('H1');
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBe(
      heading,
    );
    expect(section.hidden).toBe(false);
    expect(section.classList.contains(styles['settings--hidden'])).toBe(false);
    expect(section.inert).toBe(false);
    expect(section.getAttribute('aria-hidden')).toBeNull();

    act(() => {
      ui.setBusy(true);
    });
    expect(section.inert).toBe(true);
    expect(section.getAttribute('aria-hidden')).toBeNull();

    act(() => {
      ui.setBusy(false);
      ui.setView(BaseScreen.SETTINGS, ActiveModal.BOARD_GUIDE);
    });
    expect(section.inert).toBe(true);
    expect(section.getAttribute('aria-hidden')).toBe('true');
  });

  it('applies sound toggle and language dropdown changes immediately without a Save button', () => {
    const { container, ui, calls } = renderWithUiStore(<SettingsScreen />, {
      storeOptions: { initialSoundEnabled: true, initialLocale: Locale.EN },
    });
    act(() => {
      ui.setView(BaseScreen.SETTINGS);
    });

    const soundToggle = getRequiredElement<HTMLButtonElement>(
      container,
      SETTINGS_SCREEN_SOUND_TOGGLE_ID,
    );
    const languageSelect = getRequiredElement<HTMLSelectElement>(
      container,
      SETTINGS_SCREEN_LANGUAGE_SELECT_ID,
    );
    const backBtn = getRequiredElement<HTMLButtonElement>(
      container,
      SETTINGS_BACK_BUTTON_ID,
    );

    expect(soundToggle.getAttribute('role')).toBe('switch');
    expect(soundToggle.getAttribute('aria-checked')).toBe('true');
    expect(soundToggle.getAttribute('aria-labelledby')).toBe(
      SETTINGS_SCREEN_SOUND_LABEL_ID,
    );
    expect(soundToggle.textContent).toBe('On');
    expect(soundToggle.querySelector(WAVES_SELECTOR)).not.toBeNull();

    const optionValues = Array.from(languageSelect.options).map(
      (option) => option.value,
    );
    const optionLangs = Array.from(languageSelect.options).map(
      (option) => option.lang,
    );
    const optionLabels = Array.from(languageSelect.options).map(
      (option) => option.textContent,
    );
    expect(optionValues).toEqual([...SUPPORTED_LOCALES]);
    expect(optionLangs).toEqual([...SUPPORTED_LOCALES]);
    expect(optionLabels).toEqual(
      SUPPORTED_LOCALES.map((loc) => LOCALE_AUTONYMS[loc]),
    );
    expect(languageSelect.value).toBe(Locale.EN);
    expect(screen.queryByRole('button', { name: /save/i })).toBeNull();

    fireEvent.click(soundToggle);
    fireEvent.change(languageSelect, { target: { value: Locale.RU } });
    fireEvent.change(languageSelect, { target: { value: Locale.PT } });
    fireEvent.change(languageSelect, { target: { value: Locale.DE } });
    fireEvent.click(backBtn);
    expect(calls).toEqual([
      'toggle-sound',
      'change-locale:ru',
      'change-locale:pt',
      'change-locale:de',
      'back-to-menu',
    ]);

    act(() => {
      ui.setSoundEnabled(false);
      ui.setLocale(Locale.RU);
    });
    expect(
      getRequiredElement(container, SETTINGS_SCREEN_HEADING_ID).textContent,
    ).toBe('Настройки');
    expect(soundToggle.getAttribute('aria-checked')).toBe('false');
    expect(soundToggle.textContent).toBe('Выкл.');
    expect(soundToggle.querySelector(SLASH_SELECTOR)).not.toBeNull();
    expect(languageSelect.value).toBe(Locale.RU);
    expect(backBtn.textContent).toBe('Главное меню');
  });

  it('focuses the sound switch once visible and non-busy and defers focus while modal-covered', () => {
    const { container, ui } = renderWithUiStore(<SettingsScreen />);
    const soundToggle = getRequiredElement<HTMLButtonElement>(
      container,
      SETTINGS_SCREEN_SOUND_TOGGLE_ID,
    );

    act(() => {
      ui.setView(BaseScreen.SETTINGS);
      ui.setBusy(true);
      ui.settings.focusPrimary();
    });
    expect(document.activeElement).not.toBe(soundToggle);

    act(() => {
      ui.setBusy(false);
    });
    expect(document.activeElement).toBe(soundToggle);

    soundToggle.blur();
    act(() => {
      ui.setView(BaseScreen.SETTINGS, ActiveModal.BOARD_GUIDE);
      ui.settings.focusPrimary();
    });
    expect(document.activeElement).not.toBe(soundToggle);

    act(() => {
      ui.setView(BaseScreen.SETTINGS);
    });
    expect(document.activeElement).toBe(soundToggle);
  });

  it('omits the analytics row and keeps the Audio & Language subtitle when unconfigured', () => {
    const { container, ui } = renderWithUiStore(<SettingsScreen />);
    act(() => {
      ui.setView(BaseScreen.SETTINGS);
    });

    expect(
      container.querySelector(`.${styles.settings__subtitle}`)?.textContent,
    ).toBe('Audio & Language');
    expect(
      container.querySelector(`#${SETTINGS_SCREEN_ANALYTICS_TOGGLE_ID}`),
    ).toBeNull();
    expect(
      container.querySelector(`#${SETTINGS_SCREEN_ANALYTICS_LABEL_ID}`),
    ).toBeNull();
    expect(
      container.querySelector(`#${SETTINGS_SCREEN_ANALYTICS_HINT_ID}`),
    ).toBeNull();
  });

  it('renders and toggles the analytics switch with Google Analytics hint and privacy subtitle when configured', () => {
    const { container, ui, calls } = renderWithUiStore(<SettingsScreen />, {
      storeOptions: {
        initialAnalyticsConfigured: true,
        initialAnalyticsConsent: null,
      },
    });
    act(() => {
      ui.setView(BaseScreen.SETTINGS);
    });

    expect(
      container.querySelector(`.${styles.settings__subtitle}`)?.textContent,
    ).toBe('Audio, Language & Privacy');
    const toggle = getRequiredElement<HTMLButtonElement>(
      container,
      SETTINGS_SCREEN_ANALYTICS_TOGGLE_ID,
    );
    const label = getRequiredElement(
      container,
      SETTINGS_SCREEN_ANALYTICS_LABEL_ID,
    );
    const hint = getRequiredElement(
      container,
      SETTINGS_SCREEN_ANALYTICS_HINT_ID,
    );

    expect(toggle.getAttribute('role')).toBe('switch');
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(toggle.getAttribute('aria-labelledby')).toBe(
      SETTINGS_SCREEN_ANALYTICS_LABEL_ID,
    );
    expect(toggle.getAttribute('aria-describedby')).toBe(
      SETTINGS_SCREEN_ANALYTICS_HINT_ID,
    );
    expect(label.textContent).toBe('Usage statistics');
    expect(hint.textContent).toContain('Google Analytics');
    expect(toggle.textContent).toBe('Off');
    expect(
      toggle.classList.contains(buttonStyles['sketch-button--primary']),
    ).toBe(false);

    fireEvent.click(toggle);
    expect(calls).toEqual(['set-analytics-consent:true']);

    act(() => {
      ui.setAnalyticsConsent(true);
    });
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(toggle.textContent).toBe('On');
    expect(
      toggle.classList.contains(buttonStyles['sketch-button--primary']),
    ).toBe(true);

    fireEvent.click(toggle);
    expect(calls).toEqual([
      'set-analytics-consent:true',
      'set-analytics-consent:false',
    ]);

    act(() => {
      ui.setAnalyticsConsent(false);
      ui.setLocale(Locale.RU);
    });
    expect(
      container.querySelector(`.${styles.settings__subtitle}`)?.textContent,
    ).toBe('Звук, язык и приватность');
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(toggle.textContent).toBe('Выкл.');
    expect(hint.textContent).toContain('Google Analytics');
  });
});

describe('SettingsDialog', () => {
  afterEach(() => {
    mock.restore();
  });

  it('opens natively with showModal, applies changes immediately, restores return focus, and handles Close and Escape', () => {
    const triggerRef = createRef<HTMLButtonElement>();
    const { container, ui, calls, unmount } = renderWithUiStore(
      <>
        <button ref={triggerRef} type="button">
          Open settings
        </button>
        <SettingsDialog returnFocusRef={triggerRef} />
      </>,
    );

    const dialog = getRequiredElement<HTMLDialogElement>(
      container,
      SETTINGS_DIALOG_ELEMENT_ID,
    );
    const soundToggle = getRequiredElement<HTMLButtonElement>(
      container,
      SETTINGS_DIALOG_SOUND_TOGGLE_ID,
    );
    const languageSelect = getRequiredElement<HTMLSelectElement>(
      container,
      SETTINGS_DIALOG_LANGUAGE_SELECT_ID,
    );
    const closeBtn = getRequiredElement<HTMLButtonElement>(
      container,
      SETTINGS_CLOSE_BUTTON_ID,
    );
    const focusSpy = spyOn(soundToggle, 'focus');

    expect(dialog.open).toBe(false);
    expect(
      getRequiredElement(container, SETTINGS_DIALOG_HEADING_ID).tagName,
    ).toBe('H2');
    expect(dialog.getAttribute('aria-labelledby')).toBe(
      SETTINGS_DIALOG_HEADING_ID,
    );

    act(() => {
      ui.setBusy(true);
      ui.setView(BaseScreen.PLAYING, ActiveModal.SETTINGS);
    });
    expect(dialog.open).toBe(true);
    expect(dialog.inert).toBe(true);
    expect(focusSpy).not.toHaveBeenCalled();

    act(() => {
      ui.setBusy(false);
    });
    expect(document.activeElement).toBe(soundToggle);

    fireEvent.click(soundToggle);
    fireEvent.change(languageSelect, { target: { value: Locale.RU } });
    fireEvent.click(closeBtn);
    const cancelEvent = new Event(CANCEL_EVENT, { cancelable: true });
    dialog.dispatchEvent(cancelEvent);

    expect(cancelEvent.defaultPrevented).toBe(true);
    expect(calls).toEqual([
      'toggle-sound',
      'change-locale:ru',
      'close-settings',
      'close-settings',
    ]);

    act(() => {
      ui.setView(BaseScreen.PLAYING);
    });
    expect(dialog.open).toBe(false);
    expect(document.activeElement).toBe(triggerRef.current);

    act(() => {
      ui.setView(BaseScreen.PLAYING, ActiveModal.SETTINGS);
    });
    expect(dialog.open).toBe(true);
    unmount();
    expect(dialog.open).toBe(false);
  });

  it('announces sound toggles inside the open Settings dialog status region in EN and RU and clears on locale switch', () => {
    const { container, ui } = renderWithUiStore(<SettingsDialog />);
    const dialog = getRequiredElement<HTMLDialogElement>(
      container,
      SETTINGS_DIALOG_ELEMENT_ID,
    );
    const status = dialog.querySelector('[role="status"]');
    expect(status?.getAttribute('aria-live')).toBe('polite');
    expect(status?.textContent).toBe('');

    act(() => {
      ui.setView(BaseScreen.PLAYING, ActiveModal.SETTINGS);
      ui.setSoundEnabled(false);
    });
    expect(status?.textContent).toBe('Sound effects off');

    act(() => {
      ui.setLocale(Locale.RU);
    });
    expect(
      getRequiredElement(container, SETTINGS_DIALOG_HEADING_ID).textContent,
    ).toBe('Настройки');
    expect(
      getRequiredElement(container, SETTINGS_CLOSE_BUTTON_ID).textContent,
    ).toBe('Закрыть');
    expect(status?.textContent).toBe('');

    act(() => {
      ui.setSoundEnabled(true);
    });
    expect(status?.textContent).toBe('Звуковые эффекты включены');

    act(() => {
      ui.setView(BaseScreen.PLAYING);
    });
    expect(status?.textContent).toBe('');
  });

  it('renders distinct DOM IDs when SettingsScreen and SettingsDialog mount together', () => {
    const { container } = renderWithUiStore(
      <>
        <SettingsScreen />
        <SettingsDialog />
      </>,
      { storeOptions: { initialAnalyticsConfigured: true } },
    );
    const ids = Array.from(container.querySelectorAll('[id]')).map(
      (el) => el.id,
    );
    expect(new Set(ids).size).toBe(ids.length);
    const dialogSound = getRequiredElement(
      container,
      SETTINGS_DIALOG_SOUND_TOGGLE_ID,
    );
    expect(dialogSound.getAttribute('aria-labelledby')).toBe(
      SETTINGS_DIALOG_SOUND_LABEL_ID,
    );
    const dialogAnalytics = getRequiredElement(
      container,
      SETTINGS_DIALOG_ANALYTICS_TOGGLE_ID,
    );
    expect(dialogAnalytics.getAttribute('aria-labelledby')).toBe(
      SETTINGS_DIALOG_ANALYTICS_LABEL_ID,
    );
    expect(dialogAnalytics.getAttribute('aria-describedby')).toBe(
      SETTINGS_DIALOG_ANALYTICS_HINT_ID,
    );
  });

  it('omits analytics toggle when unconfigured and preserves strictly one status region when configured', () => {
    const unconfigured = renderWithUiStore(<SettingsDialog />);
    expect(
      unconfigured.container.querySelector(
        `#${SETTINGS_DIALOG_ANALYTICS_TOGGLE_ID}`,
      ),
    ).toBeNull();
    expect(
      unconfigured.container.querySelectorAll(
        `#${SETTINGS_DIALOG_ELEMENT_ID} [role="status"]`,
      ),
    ).toHaveLength(1);
    unconfigured.unmount();

    const { container, ui, calls } = renderWithUiStore(
      <>
        <SettingsScreen />
        <SettingsDialog />
      </>,
      {
        storeOptions: {
          initialAnalyticsConfigured: true,
          initialAnalyticsConsent: false,
        },
      },
    );
    act(() => {
      ui.setView(BaseScreen.PLAYING, ActiveModal.SETTINGS);
    });

    const dialog = getRequiredElement<HTMLDialogElement>(
      container,
      SETTINGS_DIALOG_ELEMENT_ID,
    );
    // Strict `#settings-dialog [role="status"]` invariant for E2E locator.
    expect(dialog.querySelectorAll('[role="status"]')).toHaveLength(1);

    const screenToggle = getRequiredElement<HTMLButtonElement>(
      container,
      SETTINGS_SCREEN_ANALYTICS_TOGGLE_ID,
    );
    const dialogToggle = getRequiredElement<HTMLButtonElement>(
      container,
      SETTINGS_DIALOG_ANALYTICS_TOGGLE_ID,
    );
    expect(dialogToggle.getAttribute('role')).toBe('switch');
    expect(dialogToggle.getAttribute('aria-checked')).toBe('false');
    expect(
      getRequiredElement(container, SETTINGS_DIALOG_ANALYTICS_HINT_ID)
        .textContent,
    ).toContain('Google Analytics');

    fireEvent.click(dialogToggle);
    expect(calls).toEqual(['set-analytics-consent:true']);

    act(() => {
      ui.setAnalyticsConsent(true);
    });
    expect(dialogToggle.getAttribute('aria-checked')).toBe('true');
    expect(screenToggle.getAttribute('aria-checked')).toBe('true');
    expect(dialogToggle.textContent).toBe('On');
    expect(screenToggle.textContent).toBe('On');
  });
});
