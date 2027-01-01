/**
 * Shared pure leaf Settings controls (Sound toggle + Language dropdown)
 * rendered inside both `SettingsScreen` and `SettingsDialog`
 * (`src/ui/components/settingsControls/`).
 */
import type { ChangeEvent, ReactElement, RefObject } from 'react';

import {
  type Locale,
  LOCALE_AUTONYMS,
  parseLocale,
  type SettingsMessages,
  SUPPORTED_LOCALES,
} from 'src/i18n';

import { SketchButton, SketchButtonVariant } from '../button';
import { SoundIcon } from '../icons';
import styles from './settingsControls.module.css';

/** Props accepted by the shared `SettingsControls` form body. */
export interface SettingsControlsProps {
  /** Unique DOM `id` for the sound switch control. */
  readonly soundToggleId: string;
  /** Unique DOM `id` for the sound row label referenced by `aria-labelledby`. */
  readonly soundLabelId: string;
  /** Unique DOM `id` for the language `<select>` control. */
  readonly languageSelectId: string;
  /** Optional ref attached to the sound toggle for initial focus management. */
  readonly soundToggleRef?: RefObject<HTMLButtonElement | null>;
  /** Localized strings for the active `Locale`. */
  readonly messages: SettingsMessages;
  /** Current sound-effects state (`true` = On, `false` = Off). */
  readonly soundEnabled: boolean;
  /** Current active canonical `Locale`. */
  readonly locale: Locale;
  /** Invoked immediately when the player toggles sound effects. */
  readonly onToggleSound: () => void;
  /** Invoked immediately when the player selects a language option. */
  readonly onChangeLocale: (locale: Locale) => void;
}

/** Renders a decorative hand-drawn downward chevron inside the select wrap. */
function SelectChevron(): ReactElement {
  return (
    <svg
      className={styles['settings-controls__select-chevron']}
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M5.2 7.8C7.4 10.1 8.8 11.4 10.1 12.6C11.4 11.3 13 9.7 14.9 7.6"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Renders instant-apply Sound toggle and Language dropdown setting rows. */
export function SettingsControls({
  soundToggleId,
  soundLabelId,
  languageSelectId,
  soundToggleRef,
  messages,
  soundEnabled,
  locale,
  onToggleSound,
  onChangeLocale,
}: SettingsControlsProps): ReactElement {
  const handleLanguageChange = (
    event: ChangeEvent<HTMLSelectElement>,
  ): void => {
    const parsed = parseLocale(event.target.value);
    if (parsed !== null) {
      onChangeLocale(parsed);
    }
  };

  return (
    <div className={styles['settings-controls']}>
      <div className={styles['settings-controls__row']}>
        <span id={soundLabelId} className={styles['settings-controls__label']}>
          {messages.soundLabel}
        </span>
        <SketchButton
          id={soundToggleId}
          ref={soundToggleRef}
          role="switch"
          aria-checked={soundEnabled}
          aria-labelledby={soundLabelId}
          variant={
            soundEnabled
              ? SketchButtonVariant.PRIMARY
              : SketchButtonVariant.DEFAULT
          }
          className={styles['settings-controls__toggle']}
          onClick={onToggleSound}
        >
          <SoundIcon enabled={soundEnabled} />
          <span className={styles['settings-controls__toggle-text']}>
            {soundEnabled ? messages.soundOn : messages.soundOff}
          </span>
        </SketchButton>
      </div>
      <div className={styles['settings-controls__row']}>
        <label
          htmlFor={languageSelectId}
          className={styles['settings-controls__label']}
        >
          {messages.languageLabel}
        </label>
        <div className={styles['settings-controls__select-wrap']}>
          <select
            id={languageSelectId}
            className={styles['settings-controls__select']}
            value={locale}
            onChange={handleLanguageChange}
          >
            {SUPPORTED_LOCALES.map((optionLocale) => (
              <option
                key={optionLocale}
                value={optionLocale}
                lang={optionLocale}
              >
                {LOCALE_AUTONYMS[optionLocale]}
              </option>
            ))}
          </select>
          <SelectChevron />
        </div>
      </div>
    </div>
  );
}
