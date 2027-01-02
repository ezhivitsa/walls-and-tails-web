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
  SETTINGS_DIALOG_ELEMENT_ID,
  SETTINGS_DIALOG_HEADING_ID,
  SETTINGS_DIALOG_LANGUAGE_SELECT_ID,
  SETTINGS_DIALOG_SOUND_LABEL_ID,
  SETTINGS_DIALOG_SOUND_TOGGLE_ID,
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
  });
});
