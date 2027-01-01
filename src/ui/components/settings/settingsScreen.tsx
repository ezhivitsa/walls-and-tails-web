/**
 * Full-viewport `SettingsScreen` overlay opened from Main Menu
 * (`BaseScreen.SETTINGS`), hosting live-applied Sound and Language controls
 * (`src/ui/components/settings/`).
 */
import { type ReactElement, type RefObject, useEffect, useRef } from 'react';
import { useSelector } from 'react-redux';

import {
  SETTINGS_BACK_BUTTON_ID,
  SETTINGS_SCREEN_ELEMENT_ID,
  SETTINGS_SCREEN_HEADING_ID,
  SETTINGS_SCREEN_LANGUAGE_SELECT_ID,
  SETTINGS_SCREEN_SOUND_TOGGLE_ID,
} from 'src/domIds';
import { getMessages } from 'src/i18n';
import { useUiCallbacks } from 'src/ui/context';
import {
  selectLocale,
  selectSettingsFocusToken,
  selectSettingsScreenCovered,
  selectSettingsScreenInert,
  selectSettingsScreenVisible,
  selectSoundEnabled,
} from 'src/ui/state';

import { SketchButton } from '../button';
import { BackArrowIcon } from '../icons';
import styles from './settings.module.css';
import { SettingsControls } from './settingsControls';

const SETTINGS_SCREEN_SOUND_LABEL_ID = 'settings-screen-sound-label';

interface SettingsFocusOptions {
  readonly visible: boolean;
  readonly inert: boolean;
  readonly focusToken: number;
  readonly primaryRef: RefObject<HTMLButtonElement | null>;
}

/** Focuses the primary Settings control once the screen is visible & idle. */
function useSettingsFocus(options: SettingsFocusOptions): void {
  const { visible, inert, focusToken, primaryRef } = options;
  const lastFocusTokenRef = useRef(0);

  useEffect(() => {
    if (focusToken <= lastFocusTokenRef.current || !visible || inert) {
      return;
    }
    lastFocusTokenRef.current = focusToken;
    primaryRef.current?.focus();
  }, [focusToken, visible, inert, primaryRef]);
}

/** Builds BEM class names for the outer full-viewport Settings overlay. */
function buildSettingsClass(visible: boolean): string {
  return visible
    ? styles.settings
    : `${styles.settings} ${styles['settings--hidden']}`;
}

/** Renders the hand-drawn notebook full-viewport Settings screen. */
export function SettingsScreen(): ReactElement {
  const visible = useSelector(selectSettingsScreenVisible);
  const covered = useSelector(selectSettingsScreenCovered);
  const inert = useSelector(selectSettingsScreenInert);
  const focusToken = useSelector(selectSettingsFocusToken);
  const locale = useSelector(selectLocale);
  const soundEnabled = useSelector(selectSoundEnabled);
  const { settings } = getMessages(locale);
  const { onToggleSound, onChangeLocale, onBackToMenu } = useUiCallbacks();
  const soundToggleRef = useRef<HTMLButtonElement>(null);

  useSettingsFocus({
    visible,
    inert,
    focusToken,
    primaryRef: soundToggleRef,
  });

  return (
    <section
      id={SETTINGS_SCREEN_ELEMENT_ID}
      className={buildSettingsClass(visible)}
      aria-labelledby={SETTINGS_SCREEN_HEADING_ID}
      hidden={!visible}
      inert={inert}
      aria-hidden={covered || undefined}
    >
      <div className={styles.settings__panel}>
        <header className={styles.settings__header}>
          <h2
            id={SETTINGS_SCREEN_HEADING_ID}
            className={styles.settings__title}
          >
            {settings.title}
          </h2>
          <p className={styles.settings__subtitle}>{settings.subtitle}</p>
        </header>
        <SettingsControls
          soundToggleId={SETTINGS_SCREEN_SOUND_TOGGLE_ID}
          soundLabelId={SETTINGS_SCREEN_SOUND_LABEL_ID}
          languageSelectId={SETTINGS_SCREEN_LANGUAGE_SELECT_ID}
          soundToggleRef={soundToggleRef}
          messages={settings}
          soundEnabled={soundEnabled}
          locale={locale}
          onToggleSound={onToggleSound}
          onChangeLocale={onChangeLocale}
        />
        <SketchButton
          id={SETTINGS_BACK_BUTTON_ID}
          className={styles.settings__back}
          onClick={onBackToMenu}
        >
          <BackArrowIcon />
          <span>{settings.backToMenu}</span>
        </SketchButton>
      </div>
    </section>
  );
}
