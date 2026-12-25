/**
 * Reusable pure leaf modal `<dialog>` wrapper synchronizing native
 * `showModal()`/`close()` lifecycle, unmount cleanup, `cancel` interception,
 * `inert` propagation, backdrop styling, and initial/return focus management
 * (`src/ui/components/dialog/`).
 */
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
} from 'react';

import styles from './SketchDialog.module.css';

const CANCEL_EVENT = 'cancel';

/** Props accepted by the shared `SketchDialog` modal wrapper. */
export interface SketchDialogProps {
  /** Controls whether the native `<dialog>` is open via `showModal()`. */
  readonly open: boolean;
  /** Optional DOM `id` placed on the native `<dialog>` element. */
  readonly id?: string;
  /** Accessible heading element ID referenced by `aria-labelledby`. */
  readonly ariaLabelledBy?: string;
  /** Accessible label used when no visible heading ID is provided. */
  readonly ariaLabel?: string;
  /** Disables interaction and defers initial focus while `true`. */
  readonly inert?: boolean;
  /** Optional extra BEM class appended to the outer `<dialog>` element. */
  readonly className?: string;
  /** Optional extra BEM class appended to the inner paper card container. */
  readonly cardClassName?: string;
  /** Element focused when the dialog opens and is no longer inert. */
  readonly initialFocusRef?: RefObject<HTMLElement | null>;
  /** Explicit element focused after the dialog transitions from open to closed. */
  readonly returnFocusRef?: RefObject<HTMLElement | null>;
  /** Restores focus to the previously active element on close when `true`. */
  readonly restoreFocusOnClose?: boolean;
  /** Called when the browser fires a native `cancel` event while non-inert. */
  readonly onCancel?: () => void;
  /** Dialog body rendered inside the hand-drawn paper card. */
  readonly children: ReactNode;
}

interface DialogVisibilityOptions {
  readonly dialogRef: RefObject<HTMLDialogElement | null>;
  readonly open: boolean;
  readonly returnFocusRef?: RefObject<HTMLElement | null>;
  readonly restoreFocusOnClose: boolean;
}

interface DialogFocusOptions {
  readonly dialogRef: RefObject<HTMLDialogElement | null>;
  readonly initialFocusRef?: RefObject<HTMLElement | null>;
  readonly open: boolean;
  readonly inert: boolean;
}

interface DialogCancelOptions {
  readonly dialogRef: RefObject<HTMLDialogElement | null>;
  readonly inert: boolean;
  readonly onCancel?: () => void;
}

/** Reports whether `node` is connected and not inside an inert/hidden tree. */
function isRestorableFocusTarget(
  node: HTMLElement | null,
): node is HTMLElement {
  return (
    node !== null &&
    node.isConnected &&
    node.closest('[inert]') === null &&
    node.closest('[hidden]') === null
  );
}

/** Captures the active element outside `dialog` before opening as a modal. */
function capturePreviousFocus(dialog: HTMLDialogElement): HTMLElement | null {
  const active = dialog.ownerDocument.activeElement;
  if (active instanceof HTMLElement && !dialog.contains(active)) {
    return active;
  }
  return null;
}

/** Closes `dialog` if open and restores focus when configured on close. */
function restoreFocusAfterClose(options: {
  readonly previousFocus: HTMLElement | null;
  readonly returnFocusRef?: RefObject<HTMLElement | null>;
  readonly restoreFocusOnClose: boolean;
}): void {
  const { previousFocus, returnFocusRef, restoreFocusOnClose } = options;
  if (!restoreFocusOnClose && returnFocusRef === undefined) {
    return;
  }
  const target = returnFocusRef?.current ?? previousFocus;
  if (isRestorableFocusTarget(target)) {
    target.focus();
  }
}

/** Ensures an open native `<dialog>` closes cleanly if the host unmounts. */
function useDialogUnmountClose(
  dialogRef: RefObject<HTMLDialogElement | null>,
): void {
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    return () => {
      if (dialog?.open) {
        dialog.close();
      }
    };
  }, [dialogRef]);
}

/** Syncs native `<dialog>` open/close, unmount cleanup, and return focus. */
function useDialogVisibility({
  dialogRef,
  open,
  returnFocusRef,
  restoreFocusOnClose,
}: DialogVisibilityOptions): void {
  const wasOpenRef = useRef(false);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }
    if (open) {
      if (!dialog.open) {
        previousFocusRef.current = capturePreviousFocus(dialog);
        dialog.showModal();
      }
      wasOpenRef.current = true;
      return;
    }
    if (dialog.open) {
      dialog.close();
    }
    if (wasOpenRef.current) {
      wasOpenRef.current = false;
      const previousFocus = previousFocusRef.current;
      previousFocusRef.current = null;
      restoreFocusAfterClose({
        previousFocus,
        returnFocusRef,
        restoreFocusOnClose,
      });
    }
  }, [dialogRef, open, returnFocusRef, restoreFocusOnClose]);

  useDialogUnmountClose(dialogRef);
}

/** Focuses `initialFocusRef` when the open dialog is non-inert and unfocused. */
function useDialogFocus({
  dialogRef,
  initialFocusRef,
  open,
  inert,
}: DialogFocusOptions): void {
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || inert || !dialog?.open) {
      return;
    }
    if (dialog.contains(dialog.ownerDocument.activeElement)) {
      return;
    }
    initialFocusRef?.current?.focus();
  }, [dialogRef, initialFocusRef, open, inert]);
}

/** Intercepts native `<dialog>` cancel events so React controls visibility. */
function useDialogCancel({
  dialogRef,
  inert,
  onCancel,
}: DialogCancelOptions): void {
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }
    const handleCancel = (event: Event): void => {
      event.preventDefault();
      if (!inert) {
        onCancel?.();
      }
    };
    dialog.addEventListener(CANCEL_EVENT, handleCancel);
    return () => {
      dialog.removeEventListener(CANCEL_EVENT, handleCancel);
    };
  }, [dialogRef, inert, onCancel]);
}

/** Combines scoped dialog visibility classes with an optional extra class. */
function buildDialogClassName(open: boolean, className?: string): string {
  const base = open
    ? styles['sketch-dialog']
    : `${styles['sketch-dialog']} ${styles['sketch-dialog--hidden']}`;
  return className ? `${base} ${className}` : base;
}

/** Renders a controlled translucent paper modal dialog with focus safety. */
export function SketchDialog(props: SketchDialogProps) {
  const { open, id, ariaLabelledBy, ariaLabel, inert = false } = props;
  const { className, cardClassName, initialFocusRef, returnFocusRef } = props;
  const { restoreFocusOnClose = false, onCancel, children } = props;
  const dialogRef = useRef<HTMLDialogElement>(null);

  useDialogVisibility({
    dialogRef,
    open,
    returnFocusRef,
    restoreFocusOnClose,
  });
  useDialogFocus({ dialogRef, initialFocusRef, open, inert });
  useDialogCancel({ dialogRef, inert, onCancel });

  const cardClass = cardClassName
    ? `${styles['sketch-dialog__card']} ${cardClassName}`
    : styles['sketch-dialog__card'];

  return (
    <dialog
      ref={dialogRef}
      id={id}
      className={buildDialogClassName(open, className)}
      aria-labelledby={ariaLabelledBy}
      aria-label={ariaLabel}
      inert={inert}
    >
      <div className={cardClass}>{children}</div>
    </dialog>
  );
}
