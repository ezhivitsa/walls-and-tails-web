/**
 * Reusable pure leaf modal `<dialog>` wrapper synchronizing native
 * `showModal()`/`close()` lifecycle, unmount cleanup, `cancel` interception,
 * `inert` propagation, backdrop styling, and initial/return focus management
 * (`src/ui/components/dialog/`).
 */
import {
  type ReactElement,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
} from 'react';

import visuallyHiddenStyles from 'src/ui/styles/visuallyHidden.module.css';

import styles from './sketchDialog.module.css';

const CANCEL_EVENT = 'cancel';
const CLOSE_EVENT = 'close';

interface SketchDialogBaseProps {
  /** Controls whether the native `<dialog>` is open via `showModal()`. */
  readonly open: boolean;
  /** Optional DOM `id` placed on the native `<dialog>` element. */
  readonly id?: string;
  /** Optional element ID referenced by `aria-describedby` on `<dialog>`. */
  readonly ariaDescribedBy?: string;
  /** Disables interaction and defers initial focus while `true`. */
  readonly inert?: boolean;
  /** Optional extra BEM class appended to the outer `<dialog>` element. */
  readonly className?: string;
  /** Optional extra BEM class appended to the inner paper card container. */
  readonly cardClassName?: string;
  /** Element focused when the dialog opens and is no longer inert. */
  readonly initialFocusRef?: RefObject<HTMLElement | null>;
  /**
   * Explicit element focused after the dialog transitions from open to closed.
   * When the target is inside an `[inert]` tree while `inert` is `true`,
   * restoration waits until `inert` clears unless focus moves elsewhere first.
   */
  readonly returnFocusRef?: RefObject<HTMLElement | null>;
  /**
   * Restores focus to the previously active element on close when `true`.
   * Pass `returnFocusRef` when an `[inert]` ancestor may blur the trigger
   * before open.
   */
  readonly restoreFocusOnClose?: boolean;
  /** Called when the browser fires a native `cancel` event while non-inert. */
  readonly onCancel?: () => void;
  /** Optional polite status text announced inside the top-layer `<dialog>`. */
  readonly statusAnnouncement?: string;
  /** Dialog body rendered inside the hand-drawn paper card. */
  readonly children: ReactNode;
}

interface LabelledByProps {
  /** Accessible heading element ID referenced by `aria-labelledby`. */
  readonly ariaLabelledBy: string;
  readonly ariaLabel?: never;
}

interface AriaLabelProps {
  /** Accessible label used when no visible heading ID is provided. */
  readonly ariaLabel: string;
  readonly ariaLabelledBy?: never;
}

type SketchDialogLabelProps = LabelledByProps | AriaLabelProps;

/** Props accepted by the shared `SketchDialog` modal wrapper. */
export type SketchDialogProps = SketchDialogBaseProps & SketchDialogLabelProps;

interface DialogLatestProps {
  readonly open: boolean;
  readonly inert: boolean;
  readonly onCancel?: () => void;
  readonly initialFocusRef?: RefObject<HTMLElement | null>;
  readonly returnFocusRef?: RefObject<HTMLElement | null>;
  readonly restoreFocusOnClose: boolean;
}

interface DialogVisibilityOptions {
  readonly dialogRef: RefObject<HTMLDialogElement | null>;
  readonly open: boolean;
  readonly inert: boolean;
  readonly latestRef: RefObject<DialogLatestProps>;
  readonly cancelHandledRef: RefObject<boolean>;
}

interface PendingReturnFocusOptions {
  readonly dialogRef: RefObject<HTMLDialogElement | null>;
  readonly open: boolean;
  readonly inert: boolean;
  readonly pendingReturnFocusRef: RefObject<HTMLElement | null>;
}

interface DialogFocusOptions {
  readonly dialogRef: RefObject<HTMLDialogElement | null>;
  readonly initialFocusRef?: RefObject<HTMLElement | null>;
  readonly open: boolean;
  readonly inert: boolean;
}

interface DialogCancelOptions {
  readonly dialogRef: RefObject<HTMLDialogElement | null>;
  readonly open: boolean;
  readonly inert: boolean;
  readonly onCancel?: () => void;
  readonly cancelHandledRef: RefObject<boolean>;
}

interface DialogCloseSyncOptions {
  readonly dialogRef: RefObject<HTMLDialogElement | null>;
  readonly latestRef: RefObject<DialogLatestProps>;
  readonly cancelHandledRef: RefObject<boolean>;
}

/** Checks whether `node` can receive return focus aside from `[inert]`. */
function isEligibleFocusTarget(
  node: HTMLElement,
  dialog: HTMLDialogElement,
): boolean {
  return (
    node.isConnected &&
    !dialog.contains(node) &&
    node.closest('[hidden]') === null &&
    !node.matches(':disabled')
  );
}

/** Reports whether `node` is outside `dialog` and immediately focusable. */
function isRestorableFocusTarget(
  node: HTMLElement,
  dialog: HTMLDialogElement,
): boolean {
  const inInertTree = node.closest('[inert]') !== null;
  return isEligibleFocusTarget(node, dialog) && !inInertTree;
}

/** Reports whether `node` is temporarily blocked only by an `[inert]` tree. */
function isDeferredInertFocusTarget(
  node: HTMLElement,
  dialog: HTMLDialogElement,
): boolean {
  const inInertTree = node.closest('[inert]') !== null;
  return isEligibleFocusTarget(node, dialog) && inInertTree;
}

/** Captures the active element outside `dialog` and document root/body. */
function capturePreviousFocus(dialog: HTMLDialogElement): HTMLElement | null {
  const doc = dialog.ownerDocument;
  const active = doc.activeElement;
  if (
    active instanceof HTMLElement &&
    active !== doc.body &&
    active !== doc.documentElement &&
    !dialog.contains(active)
  ) {
    return active;
  }
  return null;
}

interface RestoreFocusOptions {
  readonly dialog: HTMLDialogElement;
  readonly inert: boolean;
  readonly previousFocus: HTMLElement | null;
  readonly returnFocusRef?: RefObject<HTMLElement | null>;
  readonly restoreFocusOnClose: boolean;
}

/** Focuses the configured return target after the dialog has closed. */
function restoreFocusAfterClose(
  options: RestoreFocusOptions,
): HTMLElement | null {
  const { dialog, inert, previousFocus } = options;
  const { returnFocusRef, restoreFocusOnClose } = options;
  const fallback = restoreFocusOnClose ? previousFocus : null;
  const target = returnFocusRef?.current ?? fallback;
  if (target === null) {
    return null;
  }
  if (isRestorableFocusTarget(target, dialog)) {
    target.focus();
    return null;
  }
  if (inert && isDeferredInertFocusTarget(target, dialog)) {
    return target;
  }
  return null;
}

/** Keeps latest controlled dialog props synced for native event listeners. */
function useLatestDialogProps(
  props: DialogLatestProps,
): RefObject<DialogLatestProps> {
  const latestRef = useRef(props);
  useLayoutEffect(() => {
    latestRef.current = props;
  });
  return latestRef;
}

/** Reports whether a native `close` event is stale or already reconciled. */
function isStaleCloseEvent(
  dialog: HTMLDialogElement,
  latest: DialogLatestProps,
): boolean {
  return !dialog.isConnected || !latest.open || dialog.open;
}

interface ReconcileCloseOptions {
  readonly dialog: HTMLDialogElement;
  readonly latestRef: RefObject<DialogLatestProps>;
  readonly cancelHandledRef: RefObject<boolean>;
}

/** Reconciles an unexpected native `close` while React still wants open. */
function reconcileUnexpectedClose(options: ReconcileCloseOptions): void {
  const { dialog, latestRef, cancelHandledRef } = options;
  const latest = latestRef.current;
  if (isStaleCloseEvent(dialog, latest)) {
    return;
  }
  const alreadyHandled = cancelHandledRef.current;
  cancelHandledRef.current = false;
  if (!latest.inert && !alreadyHandled) {
    latest.onCancel?.();
  }
  const afterCancel = latestRef.current;
  if (isStaleCloseEvent(dialog, afterCancel)) {
    return;
  }
  dialog.showModal();
  if (!afterCancel.inert) {
    afterCancel.initialFocusRef?.current?.focus();
  }
}

/** Reconciles unexpected native `close` events and closes on unmount. */
function useDialogCloseReconciliation({
  dialogRef,
  latestRef,
  cancelHandledRef,
}: DialogCloseSyncOptions): void {
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }
    const handleClose = (): void => {
      reconcileUnexpectedClose({ dialog, latestRef, cancelHandledRef });
    };
    dialog.addEventListener(CLOSE_EVENT, handleClose);
    return () => {
      dialog.removeEventListener(CLOSE_EVENT, handleClose);
      if (dialog.open) {
        dialog.close();
      }
    };
  }, [dialogRef, latestRef, cancelHandledRef]);
}

/** Flushes deferred return focus once `inert` clears after a close. */
function usePendingReturnFocus({
  dialogRef,
  open,
  inert,
  pendingReturnFocusRef,
}: PendingReturnFocusOptions): void {
  useLayoutEffect(() => {
    if (open) {
      pendingReturnFocusRef.current = null;
      return;
    }
    if (inert) {
      return;
    }
    const pending = pendingReturnFocusRef.current;
    const dialog = dialogRef.current;
    pendingReturnFocusRef.current = null;
    if (
      pending !== null &&
      dialog !== null &&
      capturePreviousFocus(dialog) === null &&
      isRestorableFocusTarget(pending, dialog)
    ) {
      pending.focus();
    }
  }, [dialogRef, open, inert, pendingReturnFocusRef]);
}

interface ApplyDialogVisibilityOptions {
  readonly dialog: HTMLDialogElement;
  readonly open: boolean;
  readonly inert: boolean;
  readonly returnFocusRef?: RefObject<HTMLElement | null>;
  readonly restoreFocusOnClose: boolean;
  readonly wasOpenRef: RefObject<boolean>;
  readonly previousFocusRef: RefObject<HTMLElement | null>;
  readonly pendingReturnFocusRef: RefObject<HTMLElement | null>;
}

/** Applies one open/close visibility step and updates return-focus refs. */
function applyDialogVisibility(options: ApplyDialogVisibilityOptions): void {
  const { dialog, open, inert } = options;
  const { returnFocusRef, restoreFocusOnClose } = options;
  const { wasOpenRef, previousFocusRef, pendingReturnFocusRef } = options;
  if (open) {
    pendingReturnFocusRef.current = null;
    if (!wasOpenRef.current) {
      previousFocusRef.current = capturePreviousFocus(dialog);
    }
    if (!dialog.open) {
      dialog.showModal();
    }
    wasOpenRef.current = true;
    return;
  }
  if (dialog.open) {
    dialog.close();
  }
  if (!wasOpenRef.current) {
    return;
  }
  wasOpenRef.current = false;
  const previousFocus = previousFocusRef.current;
  previousFocusRef.current = null;
  pendingReturnFocusRef.current = restoreFocusAfterClose({
    dialog,
    inert,
    previousFocus,
    returnFocusRef,
    restoreFocusOnClose,
  });
}

/** Syncs native `<dialog>` open/close transitions and return focus. */
function useDialogVisibility({
  dialogRef,
  open,
  inert,
  latestRef,
  cancelHandledRef,
}: DialogVisibilityOptions): void {
  const wasOpenRef = useRef(false);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const pendingReturnFocusRef = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }
    const latest = latestRef.current;
    cancelHandledRef.current = false;
    applyDialogVisibility({
      dialog,
      open,
      inert: latest.inert,
      returnFocusRef: latest.returnFocusRef,
      restoreFocusOnClose: latest.restoreFocusOnClose,
      wasOpenRef,
      previousFocusRef,
      pendingReturnFocusRef,
    });
  }, [dialogRef, open, latestRef, cancelHandledRef]);

  usePendingReturnFocus({ dialogRef, open, inert, pendingReturnFocusRef });
}

/** Focuses `initialFocusRef` on open (once non-inert) or if focus escapes. */
function useDialogFocus({
  dialogRef,
  initialFocusRef,
  open,
  inert,
}: DialogFocusOptions): void {
  const needsInitialFocusRef = useRef(true);

  useEffect(() => {
    if (!open) {
      needsInitialFocusRef.current = true;
      return;
    }
    const dialog = dialogRef.current;
    if (inert || !dialog?.open) {
      return;
    }
    const isInitialOpen = needsInitialFocusRef.current;
    needsInitialFocusRef.current = false;
    const active = dialog.ownerDocument.activeElement;
    if (!isInitialOpen && dialog.contains(active)) {
      return;
    }
    initialFocusRef?.current?.focus();
  }, [dialogRef, initialFocusRef, open, inert]);
}

/** Intercepts native `<dialog>` cancel events so React controls visibility. */
function useDialogCancel({
  dialogRef,
  open,
  inert,
  onCancel,
  cancelHandledRef,
}: DialogCancelOptions): void {
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) {
      return;
    }
    const handleCancel = (event: Event): void => {
      event.preventDefault();
      if (!inert && dialog.open) {
        if (!event.cancelable) {
          cancelHandledRef.current = true;
        }
        onCancel?.();
      }
    };
    dialog.addEventListener(CANCEL_EVENT, handleCancel);
    return () => {
      dialog.removeEventListener(CANCEL_EVENT, handleCancel);
    };
  }, [dialogRef, open, inert, onCancel, cancelHandledRef]);
}

/** Combines scoped dialog visibility classes with an optional extra class. */
function buildDialogClassName(open: boolean, className?: string): string {
  const base = open
    ? styles['sketch-dialog']
    : `${styles['sketch-dialog']} ${styles['sketch-dialog--hidden']}`;
  return className ? `${base} ${className}` : base;
}

/** Combines scoped dialog card classes with an optional extra class. */
function buildCardClassName(cardClassName?: string): string {
  return cardClassName
    ? `${styles['sketch-dialog__card']} ${cardClassName}`
    : styles['sketch-dialog__card'];
}

/** Renders a visually-hidden polite status region inside the top-layer dialog. */
function DialogStatusRegion({ message }: { readonly message: string }) {
  return (
    <p
      className={visuallyHiddenStyles['sr-only']}
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      {message}
    </p>
  );
}

/** Renders a controlled translucent paper modal dialog with focus safety. */
export function SketchDialog(props: SketchDialogProps): ReactElement {
  const { open, id, ariaLabelledBy, ariaLabel, ariaDescribedBy } = props;
  const { inert = false, className, cardClassName, initialFocusRef } = props;
  const { returnFocusRef, restoreFocusOnClose = false, onCancel } = props;
  const { statusAnnouncement, children } = props;
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelHandledRef = useRef(false);
  const latestRef = useLatestDialogProps({
    open,
    inert,
    onCancel,
    initialFocusRef,
    returnFocusRef,
    restoreFocusOnClose,
  });

  useDialogVisibility({ dialogRef, open, inert, latestRef, cancelHandledRef });
  useDialogCloseReconciliation({ dialogRef, latestRef, cancelHandledRef });
  useDialogFocus({ dialogRef, initialFocusRef, open, inert });
  useDialogCancel({ dialogRef, open, inert, onCancel, cancelHandledRef });

  return (
    <dialog
      ref={dialogRef}
      id={id}
      className={buildDialogClassName(open, className)}
      aria-labelledby={ariaLabelledBy}
      aria-label={ariaLabel}
      aria-describedby={ariaDescribedBy}
      inert={inert}
    >
      <div className={buildCardClassName(cardClassName)}>{children}</div>
      {statusAnnouncement !== undefined && (
        <DialogStatusRegion message={open ? statusAnnouncement : ''} />
      )}
    </dialog>
  );
}
