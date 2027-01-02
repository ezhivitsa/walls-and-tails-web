/**
 * Reusable top-layer modal `<dialog>` confirming destructive resets (`score > 0`
 * in-game Restart and Main Menu New Game) with safe initial Cancel focus and
 * danger-tinted Confirm styling (`src/ui/components/confirmDialog/`).
 */
import { type ReactElement, type RefObject, useRef, useState } from 'react';
import { useSelector } from 'react-redux';

import {
  CONFIRM_RESET_BODY_ID,
  CONFIRM_RESET_CANCEL_BUTTON_ID,
  CONFIRM_RESET_CONFIRM_BUTTON_ID,
  CONFIRM_RESET_ELEMENT_ID,
  CONFIRM_RESET_HEADING_ID,
} from 'src/domIds';
import { type ConfirmResetMessages, getMessages } from 'src/i18n';
import { useUiCallbacks } from 'src/ui/context';
import {
  selectBusy,
  selectConfirmResetContext,
  selectConfirmResetSoundAnnouncement,
  selectConfirmResetSuppressReturnFocus,
  selectConfirmResetVisible,
  selectLocale,
} from 'src/ui/state';
import { type ConfirmResetContext, ConfirmResetKind } from 'src/ui/types';
import { formatSoundAnnouncement } from 'src/ui/utils';

import { SketchButton, SketchButtonVariant } from '../button';
import { SketchDialog } from '../dialog';
import styles from './confirmDialog.module.css';

/** Props accepted by the destructive-reset `ConfirmDialog` modal. */
export interface ConfirmDialogProps {
  /** Optional ref to Main Menu `#menu-new-game` restored on cancel. */
  readonly newGameButtonRef?: RefObject<HTMLButtonElement | null>;
  /** Optional ref to HUD `#hud-reload` restored on cancel. */
  readonly reloadButtonRef?: RefObject<HTMLButtonElement | null>;
}

interface ConfirmDialogCopy {
  readonly title: string;
  readonly description: string;
  readonly confirmLabel: string;
  readonly cancelLabel: string;
}

interface ConfirmDialogActionsProps {
  readonly cancelButtonRef: RefObject<HTMLButtonElement | null>;
  readonly cancelLabel: string;
  readonly confirmLabel: string;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
}

const EMPTY_CONFIRM_COPY: ConfirmDialogCopy = {
  title: '',
  description: '',
  confirmLabel: '',
  cancelLabel: '',
};

/** Resolves localized heading, body prose, and button labels by reset kind. */
function resolveConfirmCopy(
  context: ConfirmResetContext,
  messages: ConfirmResetMessages,
): ConfirmDialogCopy {
  switch (context.kind) {
    case ConfirmResetKind.RESTART_RUN:
      return {
        title: messages.restartTitle,
        description: messages.formatRestartDescription(context.score),
        confirmLabel: messages.restartConfirm,
        cancelLabel: messages.restartCancel,
      };
    case ConfirmResetKind.NEW_GAME:
      return {
        title: messages.newGameTitle,
        description: messages.formatNewGameDescription(context.score),
        confirmLabel: messages.newGameConfirm,
        cancelLabel: messages.newGameCancel,
      };
    default: {
      const unexpected: never = context.kind;
      throw new RangeError(
        `Unexpected confirm reset kind: ${String(unexpected)}`,
      );
    }
  }
}

/**
 * Retains the last non-null context so `resolveTriggerRef` still knows the
 * originating trigger on the closing render after Redux clears
 * `confirmResetContext`.
 */
function useRetainedConfirmContext(
  context: ConfirmResetContext | null,
): ConfirmResetContext | null {
  const [retained, setRetained] = useState<ConfirmResetContext | null>(null);
  if (
    context !== null &&
    (retained === null ||
      context.kind !== retained.kind ||
      context.score !== retained.score)
  ) {
    setRetained(context);
  }
  return context ?? retained;
}

/** Resolves the originating trigger ref to focus when cancelling synchronously. */
function resolveTriggerRef(
  context: ConfirmResetContext | null,
  refs: ConfirmDialogProps,
): RefObject<HTMLButtonElement | null> | undefined {
  if (context === null) {
    return undefined;
  }
  switch (context.kind) {
    case ConfirmResetKind.NEW_GAME:
      return refs.newGameButtonRef;
    case ConfirmResetKind.RESTART_RUN:
      return refs.reloadButtonRef;
    default: {
      const unexpected: never = context.kind;
      throw new RangeError(
        `Unexpected confirm reset kind: ${String(unexpected)}`,
      );
    }
  }
}

/** Renders safe Cancel and danger-tinted Confirm actions inside the card. */
function ConfirmDialogActions({
  cancelButtonRef,
  cancelLabel,
  confirmLabel,
  onCancel,
  onConfirm,
}: ConfirmDialogActionsProps) {
  return (
    <div className={styles['confirm-dialog__actions']}>
      <SketchButton
        id={CONFIRM_RESET_CANCEL_BUTTON_ID}
        ref={cancelButtonRef}
        className={styles['confirm-dialog__button']}
        onClick={onCancel}
      >
        {cancelLabel}
      </SketchButton>
      <SketchButton
        id={CONFIRM_RESET_CONFIRM_BUTTON_ID}
        variant={SketchButtonVariant.DANGER}
        className={styles['confirm-dialog__button']}
        onClick={onConfirm}
      >
        {confirmLabel}
      </SketchButton>
    </div>
  );
}

/** Renders the translucent paper confirmation modal for destructive resets. */
export function ConfirmDialog({
  newGameButtonRef,
  reloadButtonRef,
}: ConfirmDialogProps = {}): ReactElement {
  const visible = useSelector(selectConfirmResetVisible);
  const context = useSelector(selectConfirmResetContext);
  const suppressReturnFocus = useSelector(
    selectConfirmResetSuppressReturnFocus,
  );
  const busy = useSelector(selectBusy);
  const locale = useSelector(selectLocale);
  const { confirmReset } = getMessages(locale);
  const soundAnnouncement = formatSoundAnnouncement(
    useSelector(selectConfirmResetSoundAnnouncement),
    locale,
  );
  const { onConfirmReset, onCancelConfirmReset } = useUiCallbacks();
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const displayContext = useRetainedConfirmContext(context);
  const hasContext = displayContext !== null;
  const copy = hasContext
    ? resolveConfirmCopy(displayContext, confirmReset)
    : EMPTY_CONFIRM_COPY;
  const activeTriggerRef = resolveTriggerRef(displayContext, {
    newGameButtonRef,
    reloadButtonRef,
  });
  // Busy, cross-screen, and modal-switch closes focus the destination screen;
  // only an idle synchronous Cancel restores focus to the trigger.
  const returnFocusRef =
    busy || suppressReturnFocus ? undefined : activeTriggerRef;

  return (
    <SketchDialog
      open={visible && context !== null}
      id={CONFIRM_RESET_ELEMENT_ID}
      ariaLabelledBy={CONFIRM_RESET_HEADING_ID}
      ariaDescribedBy={hasContext ? CONFIRM_RESET_BODY_ID : undefined}
      inert={busy}
      cardClassName={styles['confirm-dialog__card']}
      initialFocusRef={cancelButtonRef}
      returnFocusRef={returnFocusRef}
      onCancel={onCancelConfirmReset}
      statusAnnouncement={soundAnnouncement}
    >
      <h2
        id={CONFIRM_RESET_HEADING_ID}
        className={styles['confirm-dialog__title']}
      >
        {copy.title}
      </h2>
      {hasContext && (
        <p
          id={CONFIRM_RESET_BODY_ID}
          className={styles['confirm-dialog__body']}
        >
          {copy.description}
        </p>
      )}
      <ConfirmDialogActions
        cancelButtonRef={cancelButtonRef}
        cancelLabel={copy.cancelLabel}
        confirmLabel={copy.confirmLabel}
        onCancel={onCancelConfirmReset}
        onConfirm={onConfirmReset}
      />
    </SketchDialog>
  );
}
