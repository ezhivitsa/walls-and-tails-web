/**
 * First-visit top-layer modal `<dialog>` requesting explicit opt-in consent
 * for anonymous Google Analytics (`ActiveModal.ANALYTICS_CONSENT`), mounting
 * zero DOM nodes whenever analytics is unconfigured
 * (`src/ui/components/consentDialog/`).
 */
import { type ReactElement, useCallback, useRef } from 'react';
import { useSelector } from 'react-redux';

import {
  ANALYTICS_CONSENT_ACCEPT_BUTTON_ID,
  ANALYTICS_CONSENT_BODY_ID,
  ANALYTICS_CONSENT_DECLINE_BUTTON_ID,
  ANALYTICS_CONSENT_ELEMENT_ID,
  ANALYTICS_CONSENT_HEADING_ID,
} from 'src/domIds';
import { getMessages } from 'src/i18n';
import { useUiCallbacks } from 'src/ui/context';
import {
  selectAnalyticsConfigured,
  selectAnalyticsConsentSoundAnnouncement,
  selectAnalyticsConsentVisible,
  selectBusy,
  selectLocale,
} from 'src/ui/state';
import { formatSoundAnnouncement } from 'src/ui/utils';

import { SketchButton, SketchButtonVariant } from '../button';
import { SketchDialog } from '../dialog';
import styles from './consentDialog.module.css';

/** Renders the mounted `SketchDialog` when analytics is configured. */
function ConfiguredConsentDialog(): ReactElement {
  const visible = useSelector(selectAnalyticsConsentVisible);
  const busy = useSelector(selectBusy);
  const locale = useSelector(selectLocale);
  const { analyticsConsent } = getMessages(locale);
  const soundAnnouncement = formatSoundAnnouncement(
    useSelector(selectAnalyticsConsentSoundAnnouncement),
    locale,
  );
  const { onSetAnalyticsConsent } = useUiCallbacks();
  const declineButtonRef = useRef<HTMLButtonElement>(null);

  const handleDecline = useCallback(() => {
    onSetAnalyticsConsent(/* granted= */ false);
  }, [onSetAnalyticsConsent]);

  const handleAccept = useCallback(() => {
    onSetAnalyticsConsent(/* granted= */ true);
  }, [onSetAnalyticsConsent]);

  return (
    <SketchDialog
      open={visible}
      id={ANALYTICS_CONSENT_ELEMENT_ID}
      ariaLabelledBy={ANALYTICS_CONSENT_HEADING_ID}
      ariaDescribedBy={ANALYTICS_CONSENT_BODY_ID}
      inert={busy}
      cardClassName={styles['consent-dialog__card']}
      initialFocusRef={declineButtonRef}
      onCancel={handleDecline}
      statusAnnouncement={soundAnnouncement}
    >
      <h2
        id={ANALYTICS_CONSENT_HEADING_ID}
        className={styles['consent-dialog__title']}
      >
        {analyticsConsent.title}
      </h2>
      <p
        id={ANALYTICS_CONSENT_BODY_ID}
        className={styles['consent-dialog__body']}
      >
        {analyticsConsent.description}
      </p>
      <div className={styles['consent-dialog__actions']}>
        <SketchButton
          id={ANALYTICS_CONSENT_DECLINE_BUTTON_ID}
          ref={declineButtonRef}
          variant={SketchButtonVariant.DEFAULT}
          className={styles['consent-dialog__button']}
          onClick={handleDecline}
        >
          {analyticsConsent.decline}
        </SketchButton>
        <SketchButton
          id={ANALYTICS_CONSENT_ACCEPT_BUTTON_ID}
          variant={SketchButtonVariant.DEFAULT}
          className={styles['consent-dialog__button']}
          onClick={handleAccept}
        >
          {analyticsConsent.accept}
        </SketchButton>
      </div>
    </SketchDialog>
  );
}

/** Renders the first-visit consent modal only when analytics is configured. */
export function ConsentDialog(): ReactElement | null {
  const configured = useSelector(selectAnalyticsConfigured);
  if (!configured) {
    return null;
  }
  return <ConfiguredConsentDialog />;
}
