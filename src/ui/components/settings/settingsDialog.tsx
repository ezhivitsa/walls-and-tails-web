/**
 * Top-layer modal `<dialog>` `SettingsDialog` opened from `GameHud` during
 * active play (`ActiveModal.SETTINGS`), rendering the shared instant-apply
 * Settings controls without unmounting Canvas2D or dropping the live run
 * (`src/ui/components/settings/`).
 */
import { type ReactElement, type RefObject, useRef } from 'react';
import { useSelector } from 'react-redux';

import {
  SETTINGS_CLOSE_BUTTON_ID,
  SETTINGS_DIALOG_ANALYTICS_HINT_ID,
  SETTINGS_DIALOG_ANALYTICS_LABEL_ID,
  SETTINGS_DIALOG_ANALYTICS_TOGGLE_ID,
  SETTINGS_DIALOG_ELEMENT_ID,
  SETTINGS_DIALOG_HEADING_ID,
  SETTINGS_DIALOG_LANGUAGE_SELECT_ID,
  SETTINGS_DIALOG_SOUND_LABEL_ID,
  SETTINGS_DIALOG_SOUND_TOGGLE_ID,
} from 'src/domIds';
import { getMessages } from 'src/i18n';
import { useUiCallbacks } from 'src/ui/context';
import {
  selectAnalyticsConfigured,
  selectAnalyticsConsent,
  selectBusy,
  selectLocale,
  selectSettingsDialogSoundAnnouncement,
  selectSettingsDialogVisible,
  selectSoundEnabled,
} from 'src/ui/state';
import { formatSoundAnnouncement } from 'src/ui/utils';

import { SketchButton, SketchButtonVariant } from '../button';
import { SketchDialog } from '../dialog';
import { SettingsControls } from '../settingsControls';
import styles from './settings.module.css';

/** Props accepted by the modal `SettingsDialog` component. */
export interface SettingsDialogProps {
  /** Optional ref to the HUD Settings trigger restored on dialog close. */
  readonly returnFocusRef?: RefObject<HTMLButtonElement | null>;
}

/** Renders the translucent paper modal Settings dialog over active play. */
export function SettingsDialog({
  returnFocusRef,
}: SettingsDialogProps = {}): ReactElement {
  const open = useSelector(selectSettingsDialogVisible);
  const busy = useSelector(selectBusy);
  const locale = useSelector(selectLocale);
  const soundEnabled = useSelector(selectSoundEnabled);
  const analyticsConfigured = useSelector(selectAnalyticsConfigured);
  const analyticsConsent = useSelector(selectAnalyticsConsent);
  const soundAnnouncement = formatSoundAnnouncement(
    useSelector(selectSettingsDialogSoundAnnouncement),
    locale,
  );
  const { settings } = getMessages(locale);
  const {
    onToggleSound,
    onChangeLocale,
    onSetAnalyticsConsent,
    onCloseSettings,
  } = useUiCallbacks();
  const soundToggleRef = useRef<HTMLButtonElement>(null);
  const analytics = analyticsConfigured
    ? {
        toggleId: SETTINGS_DIALOG_ANALYTICS_TOGGLE_ID,
        labelId: SETTINGS_DIALOG_ANALYTICS_LABEL_ID,
        hintId: SETTINGS_DIALOG_ANALYTICS_HINT_ID,
        enabled: analyticsConsent === true,
        onToggle: onSetAnalyticsConsent,
      }
    : undefined;

  return (
    <SketchDialog
      open={open}
      id={SETTINGS_DIALOG_ELEMENT_ID}
      ariaLabelledBy={SETTINGS_DIALOG_HEADING_ID}
      inert={busy}
      cardClassName={styles['settings-dialog__card']}
      initialFocusRef={soundToggleRef}
      returnFocusRef={returnFocusRef}
      onCancel={onCloseSettings}
      statusAnnouncement={soundAnnouncement}
    >
      <header className={styles['settings-dialog__header']}>
        <h2
          id={SETTINGS_DIALOG_HEADING_ID}
          className={styles['settings-dialog__title']}
        >
          {settings.title}
        </h2>
      </header>
      <SettingsControls
        soundToggleId={SETTINGS_DIALOG_SOUND_TOGGLE_ID}
        soundLabelId={SETTINGS_DIALOG_SOUND_LABEL_ID}
        languageSelectId={SETTINGS_DIALOG_LANGUAGE_SELECT_ID}
        soundToggleRef={soundToggleRef}
        messages={settings}
        soundEnabled={soundEnabled}
        locale={locale}
        onToggleSound={onToggleSound}
        onChangeLocale={onChangeLocale}
        analytics={analytics}
      />
      <footer className={styles['settings-dialog__footer']}>
        <SketchButton
          id={SETTINGS_CLOSE_BUTTON_ID}
          variant={SketchButtonVariant.PRIMARY}
          className={styles['settings-dialog__close']}
          onClick={onCloseSettings}
        >
          {settings.closeButton}
        </SketchButton>
      </footer>
    </SketchDialog>
  );
}
