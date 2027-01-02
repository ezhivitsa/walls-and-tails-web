/**
 * Full-viewport `SettingsScreen` overlay opened from Main Menu
 * (`BaseScreen.SETTINGS`), hosting live-applied Sound and Language controls
 * (`src/ui/components/settings/`).
 */
import { type ReactElement, useRef } from 'react';
import { useSelector } from 'react-redux';

import {
  SETTINGS_BACK_BUTTON_ID,
  SETTINGS_SCREEN_ANALYTICS_HINT_ID,
  SETTINGS_SCREEN_ANALYTICS_LABEL_ID,
  SETTINGS_SCREEN_ANALYTICS_TOGGLE_ID,
  SETTINGS_SCREEN_ELEMENT_ID,
  SETTINGS_SCREEN_HEADING_ID,
  SETTINGS_SCREEN_LANGUAGE_SELECT_ID,
  SETTINGS_SCREEN_SOUND_LABEL_ID,
  SETTINGS_SCREEN_SOUND_TOGGLE_ID,
} from 'src/domIds';
import { getMessages } from 'src/i18n';
import { useUiCallbacks } from 'src/ui/context';
import { useScreenFocus } from 'src/ui/hooks';
import {
  selectAnalyticsConfigured,
  selectAnalyticsConsent,
  selectLocale,
  selectSettingsFocusToken,
  selectSettingsScreenCovered,
  selectSettingsScreenInert,
  selectSettingsScreenVisible,
  selectSoundEnabled,
} from 'src/ui/state';

import { SketchButton } from '../button';
import { BackArrowIcon } from '../icons';
import { SettingsControls } from '../settingsControls';
import styles from './settings.module.css';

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
  const analyticsConfigured = useSelector(selectAnalyticsConfigured);
  const analyticsConsent = useSelector(selectAnalyticsConsent);
  const { settings } = getMessages(locale);
  const { onToggleSound, onChangeLocale, onSetAnalyticsConsent, onBackToMenu } =
    useUiCallbacks();
  const soundToggleRef = useRef<HTMLButtonElement>(null);
  const analytics = analyticsConfigured
    ? {
        toggleId: SETTINGS_SCREEN_ANALYTICS_TOGGLE_ID,
        labelId: SETTINGS_SCREEN_ANALYTICS_LABEL_ID,
        hintId: SETTINGS_SCREEN_ANALYTICS_HINT_ID,
        enabled: analyticsConsent === true,
        onToggle: onSetAnalyticsConsent,
      }
    : undefined;

  useScreenFocus({
    visible,
    inert,
    focusToken,
    targetRef: soundToggleRef,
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
          <h1
            id={SETTINGS_SCREEN_HEADING_ID}
            className={styles.settings__title}
          >
            {settings.title}
          </h1>
          <p className={styles.settings__subtitle}>
            {analyticsConfigured
              ? settings.subtitleWithPrivacy
              : settings.subtitle}
          </p>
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
          analytics={analytics}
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
