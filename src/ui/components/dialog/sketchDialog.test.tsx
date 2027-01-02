/**
 * Unit tests for the pure leaf `SketchDialog` modal wrapper
 * (`src/ui/components/dialog/sketchDialog.tsx`).
 */
import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';
import { render } from '@testing-library/react';
import { createRef, type ReactElement, type RefObject } from 'react';

import { SketchDialog } from './sketchDialog';
import styles from './sketchDialog.module.css';

const CANCEL_EVENT = 'cancel';
const CLOSE_EVENT = 'close';

interface TwoButtonProps {
  readonly open: boolean;
  readonly inert?: boolean;
  readonly id?: string;
  readonly ariaLabelledBy?: string;
  readonly ariaLabel?: string;
  readonly className?: string;
  readonly cardClassName?: string;
  readonly initialFocusRef?: RefObject<HTMLElement | null>;
  readonly onCancel?: () => void;
  readonly primaryRef: RefObject<HTMLButtonElement | null>;
  readonly secondaryRef: RefObject<HTMLButtonElement | null>;
}

interface TriggerDialogProps {
  readonly open: boolean;
  readonly inert?: boolean;
  readonly restoreFocusOnClose?: boolean;
  readonly returnFocusRef?: RefObject<HTMLElement | null>;
  readonly onCancel?: () => void;
  readonly triggerHidden?: boolean;
  readonly triggerDisabled?: boolean;
  readonly triggerInert?: boolean;
  readonly showTrigger?: boolean;
  readonly triggerRef: RefObject<HTMLButtonElement | null>;
  readonly explicitReturnRef: RefObject<HTMLButtonElement | null>;
  readonly closeRef: RefObject<HTMLButtonElement | null>;
}

/** Queries the single rendered `<dialog>` element or throws loudly. */
function getDialog(container: HTMLElement): HTMLDialogElement {
  const dialog = container.querySelector('dialog');
  if (!(dialog instanceof HTMLDialogElement)) {
    throw new Error('Expected rendered <dialog> element.');
  }
  return dialog;
}

/** Renders a two-button `SketchDialog` fixture for dialog tests. */
function renderTwoButtonDialog(props: TwoButtonProps): ReactElement {
  const commonProps = {
    open: props.open,
    inert: props.inert,
    id: props.id,
    className: props.className,
    cardClassName: props.cardClassName,
    initialFocusRef: props.initialFocusRef,
    onCancel: props.onCancel,
  };
  const content = (
    <>
      {props.ariaLabelledBy !== undefined ? (
        <h2 id={props.ariaLabelledBy}>Title</h2>
      ) : null}
      <button ref={props.primaryRef} type="button">
        Primary
      </button>
      <button ref={props.secondaryRef} type="button">
        Secondary
      </button>
    </>
  );
  if (props.ariaLabelledBy !== undefined) {
    return (
      <SketchDialog {...commonProps} ariaLabelledBy={props.ariaLabelledBy}>
        {content}
      </SketchDialog>
    );
  }
  const ariaLabel = props.ariaLabel ?? 'Test dialog';
  return (
    <SketchDialog {...commonProps} ariaLabel={ariaLabel}>
      {content}
    </SketchDialog>
  );
}

/** Renders external trigger controls alongside a `SketchDialog` fixture. */
function renderTriggerDialog(props: TriggerDialogProps): ReactElement {
  const { showTrigger = true } = props;
  return (
    <div>
      <div inert={props.triggerInert}>
        {showTrigger ? (
          <button
            ref={props.triggerRef}
            type="button"
            hidden={props.triggerHidden}
            disabled={props.triggerDisabled}
          >
            Trigger
          </button>
        ) : null}
      </div>
      <button ref={props.explicitReturnRef} type="button">
        Return target
      </button>
      <SketchDialog
        open={props.open}
        inert={props.inert}
        ariaLabel="Trigger dialog"
        initialFocusRef={props.closeRef}
        returnFocusRef={props.returnFocusRef}
        restoreFocusOnClose={props.restoreFocusOnClose}
        onCancel={props.onCancel}
      >
        <button ref={props.closeRef} type="button">
          Close
        </button>
      </SketchDialog>
    </div>
  );
}

/** Simulates real-browser `showModal()` focusing the first focusable child. */
function stubShowModalFocusingFirst(
  dialog: HTMLDialogElement,
  firstTarget: HTMLElement,
): void {
  const nativeShowModal = dialog.showModal.bind(dialog);
  spyOn(dialog, 'showModal').mockImplementation(() => {
    nativeShowModal();
    firstTarget.focus();
  });
}

describe('SketchDialog', () => {
  afterEach(() => {
    mock.restore();
  });

  it('applies id, accessible label attributes, and custom dialog/card classes', () => {
    const primaryRef = createRef<HTMLButtonElement>();
    const secondaryRef = createRef<HTMLButtonElement>();
    const { container } = render(
      renderTwoButtonDialog({
        open: false,
        id: 'test-dialog',
        ariaLabelledBy: 'test-heading',
        className: 'custom-dialog',
        cardClassName: 'custom-card',
        primaryRef,
        secondaryRef,
      }),
    );

    const dialog = getDialog(container);
    expect(dialog.id).toBe('test-dialog');
    expect(dialog.getAttribute('aria-labelledby')).toBe('test-heading');
    expect(dialog.classList.contains(styles['sketch-dialog'])).toBe(true);
    expect(dialog.classList.contains(styles['sketch-dialog--hidden'])).toBe(
      true,
    );
    expect(dialog.classList.contains('custom-dialog')).toBe(true);
    expect(dialog.firstElementChild?.classList.contains('custom-card')).toBe(
      true,
    );
    expect(dialog.open).toBe(false);
  });

  it('syncs open/close via showModal/close and toggles the hidden class', () => {
    const primaryRef = createRef<HTMLButtonElement>();
    const secondaryRef = createRef<HTMLButtonElement>();
    const { container, rerender } = render(
      renderTwoButtonDialog({
        open: false,
        initialFocusRef: primaryRef,
        primaryRef,
        secondaryRef,
      }),
    );
    const dialog = getDialog(container);

    rerender(
      renderTwoButtonDialog({
        open: true,
        initialFocusRef: primaryRef,
        primaryRef,
        secondaryRef,
      }),
    );

    expect(dialog.open).toBe(true);
    expect(dialog.classList.contains(styles['sketch-dialog--hidden'])).toBe(
      false,
    );
    expect(document.activeElement).toBe(primaryRef.current);

    rerender(
      renderTwoButtonDialog({
        open: false,
        initialFocusRef: primaryRef,
        primaryRef,
        secondaryRef,
      }),
    );

    expect(dialog.open).toBe(false);
    expect(dialog.classList.contains(styles['sketch-dialog--hidden'])).toBe(
      true,
    );
  });

  it('closes an open native dialog cleanly when unmounted', () => {
    const primaryRef = createRef<HTMLButtonElement>();
    const secondaryRef = createRef<HTMLButtonElement>();
    const onCancel = mock(() => undefined);
    const { container, unmount } = render(
      renderTwoButtonDialog({
        open: true,
        onCancel,
        primaryRef,
        secondaryRef,
      }),
    );
    const dialog = getDialog(container);
    expect(dialog.open).toBe(true);

    unmount();

    expect(dialog.open).toBe(false);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('focuses a non-first initialFocusRef even when showModal focuses the first child', () => {
    const primaryRef = createRef<HTMLButtonElement>();
    const secondaryRef = createRef<HTMLButtonElement>();
    const { container, rerender } = render(
      renderTwoButtonDialog({
        open: false,
        initialFocusRef: secondaryRef,
        primaryRef,
        secondaryRef,
      }),
    );
    const dialog = getDialog(container);
    stubShowModalFocusingFirst(dialog, primaryRef.current!);

    rerender(
      renderTwoButtonDialog({
        open: true,
        initialFocusRef: secondaryRef,
        primaryRef,
        secondaryRef,
      }),
    );

    expect(dialog.open).toBe(true);
    expect(document.activeElement).toBe(secondaryRef.current);
  });

  it('defers initial focus while inert and focuses initialFocusRef once clear', () => {
    const primaryRef = createRef<HTMLButtonElement>();
    const secondaryRef = createRef<HTMLButtonElement>();
    const { container, rerender } = render(
      renderTwoButtonDialog({
        open: false,
        inert: true,
        initialFocusRef: secondaryRef,
        primaryRef,
        secondaryRef,
      }),
    );
    const dialog = getDialog(container);
    const focusSpy = spyOn(secondaryRef.current!, 'focus');

    rerender(
      renderTwoButtonDialog({
        open: true,
        inert: true,
        initialFocusRef: secondaryRef,
        primaryRef,
        secondaryRef,
      }),
    );

    expect(dialog.open).toBe(true);
    expect(dialog.inert).toBe(true);
    expect(focusSpy).not.toHaveBeenCalled();

    rerender(
      renderTwoButtonDialog({
        open: true,
        inert: false,
        initialFocusRef: secondaryRef,
        primaryRef,
        secondaryRef,
      }),
    );

    expect(dialog.inert).toBe(false);
    expect(focusSpy).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(secondaryRef.current);
  });

  it('preserves in-dialog focus when inert toggles without blurring', () => {
    const primaryRef = createRef<HTMLButtonElement>();
    const secondaryRef = createRef<HTMLButtonElement>();
    const { rerender } = render(
      renderTwoButtonDialog({
        open: true,
        inert: false,
        initialFocusRef: primaryRef,
        primaryRef,
        secondaryRef,
      }),
    );
    secondaryRef.current!.focus();
    const primaryFocusSpy = spyOn(primaryRef.current!, 'focus');

    rerender(
      renderTwoButtonDialog({
        open: true,
        inert: true,
        initialFocusRef: primaryRef,
        primaryRef,
        secondaryRef,
      }),
    );
    rerender(
      renderTwoButtonDialog({
        open: true,
        inert: false,
        initialFocusRef: primaryRef,
        primaryRef,
        secondaryRef,
      }),
    );

    expect(primaryFocusSpy).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(secondaryRef.current);
  });

  it('intercepts native cancel events when open and suppresses onCancel while inert', () => {
    const onCancel = mock(() => undefined);
    const { container, rerender } = render(
      <SketchDialog open ariaLabel="Guide" onCancel={onCancel}>
        <p>Body</p>
      </SketchDialog>,
    );
    const dialog = getDialog(container);
    expect(dialog.getAttribute('aria-label')).toBe('Guide');

    const activeCancel = new Event(CANCEL_EVENT, { cancelable: true });
    dialog.dispatchEvent(activeCancel);

    expect(activeCancel.defaultPrevented).toBe(true);
    expect(onCancel).toHaveBeenCalledTimes(1);

    rerender(
      <SketchDialog open inert ariaLabel="Guide" onCancel={onCancel}>
        <p>Body</p>
      </SketchDialog>,
    );
    const inertCancel = new Event(CANCEL_EVENT, { cancelable: true });
    dialog.dispatchEvent(inertCancel);

    expect(inertCancel.defaultPrevented).toBe(true);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('ignores native cancel events while the dialog is closed', () => {
    const onCancel = mock(() => undefined);
    const { container } = render(
      <SketchDialog open={false} ariaLabel="Guide" onCancel={onCancel}>
        <p>Body</p>
      </SketchDialog>,
    );
    const dialog = getDialog(container);
    const cancelEvent = new Event(CANCEL_EVENT, { cancelable: true });

    dialog.dispatchEvent(cancelEvent);

    expect(cancelEvent.defaultPrevented).toBe(false);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('reconciles unexpected native close without overwriting stored trigger focus', () => {
    const triggerRef = createRef<HTMLButtonElement>();
    const explicitReturnRef = createRef<HTMLButtonElement>();
    const closeRef = createRef<HTMLButtonElement>();
    const onCancel = mock(() => undefined);
    const { container, rerender } = render(
      renderTriggerDialog({
        open: false,
        restoreFocusOnClose: true,
        onCancel,
        triggerRef,
        explicitReturnRef,
        closeRef,
      }),
    );
    const dialog = getDialog(container);
    triggerRef.current!.focus();

    rerender(
      renderTriggerDialog({
        open: true,
        restoreFocusOnClose: true,
        onCancel,
        triggerRef,
        explicitReturnRef,
        closeRef,
      }),
    );
    dialog.close();

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(dialog.open).toBe(true);

    rerender(
      renderTriggerDialog({
        open: false,
        restoreFocusOnClose: true,
        onCancel,
        triggerRef,
        explicitReturnRef,
        closeRef,
      }),
    );

    expect(dialog.open).toBe(false);
    expect(document.activeElement).toBe(triggerRef.current);
  });

  it('does not double-fire onCancel when non-cancelable cancel precedes native close', () => {
    const onCancel = mock(() => undefined);
    const { container } = render(
      <SketchDialog open ariaLabel="Guide" onCancel={onCancel}>
        <p>Body</p>
      </SketchDialog>,
    );
    const dialog = getDialog(container);

    dialog.dispatchEvent(new Event(CANCEL_EVENT, { cancelable: false }));
    dialog.close();

    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(dialog.open).toBe(true);
  });

  it('re-shows an inert dialog on unexpected native close without calling onCancel', () => {
    const primaryRef = createRef<HTMLButtonElement>();
    const secondaryRef = createRef<HTMLButtonElement>();
    const onCancel = mock(() => undefined);
    const { container, rerender } = render(
      renderTwoButtonDialog({
        open: false,
        inert: true,
        initialFocusRef: primaryRef,
        onCancel,
        primaryRef,
        secondaryRef,
      }),
    );
    const dialog = getDialog(container);
    const focusSpy = spyOn(primaryRef.current!, 'focus');

    rerender(
      renderTwoButtonDialog({
        open: true,
        inert: true,
        initialFocusRef: primaryRef,
        onCancel,
        primaryRef,
        secondaryRef,
      }),
    );
    dialog.close();

    expect(dialog.open).toBe(true);
    expect(onCancel).not.toHaveBeenCalled();
    expect(focusSpy).not.toHaveBeenCalled();

    rerender(
      renderTwoButtonDialog({
        open: true,
        inert: false,
        initialFocusRef: primaryRef,
        onCancel,
        primaryRef,
        secondaryRef,
      }),
    );

    expect(focusSpy).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(primaryRef.current);
  });

  it('ignores stale close events after a controlled close or reopen', () => {
    const onCancel = mock(() => undefined);
    const { container, rerender } = render(
      <SketchDialog open ariaLabel="Guide" onCancel={onCancel}>
        <p>Body</p>
      </SketchDialog>,
    );
    const dialog = getDialog(container);

    rerender(
      <SketchDialog open={false} ariaLabel="Guide" onCancel={onCancel}>
        <p>Body</p>
      </SketchDialog>,
    );
    dialog.dispatchEvent(new Event(CLOSE_EVENT));

    rerender(
      <SketchDialog open ariaLabel="Guide" onCancel={onCancel}>
        <p>Body</p>
      </SketchDialog>,
    );
    dialog.dispatchEvent(new Event(CLOSE_EVENT));

    expect(onCancel).not.toHaveBeenCalled();
    expect(dialog.open).toBe(true);
  });

  it('restores focus to the previously active element when restoreFocusOnClose is true', () => {
    const triggerRef = createRef<HTMLButtonElement>();
    const explicitReturnRef = createRef<HTMLButtonElement>();
    const closeRef = createRef<HTMLButtonElement>();
    const { rerender } = render(
      renderTriggerDialog({
        open: false,
        restoreFocusOnClose: true,
        triggerRef,
        explicitReturnRef,
        closeRef,
      }),
    );
    triggerRef.current!.focus();

    rerender(
      renderTriggerDialog({
        open: true,
        restoreFocusOnClose: true,
        triggerRef,
        explicitReturnRef,
        closeRef,
      }),
    );
    expect(document.activeElement).toBe(closeRef.current);

    rerender(
      renderTriggerDialog({
        open: false,
        restoreFocusOnClose: true,
        triggerRef,
        explicitReturnRef,
        closeRef,
      }),
    );

    expect(document.activeElement).toBe(triggerRef.current);
  });

  it('prefers explicit returnFocusRef over the previously active element on close', () => {
    const triggerRef = createRef<HTMLButtonElement>();
    const explicitReturnRef = createRef<HTMLButtonElement>();
    const closeRef = createRef<HTMLButtonElement>();
    const { rerender } = render(
      renderTriggerDialog({
        open: false,
        returnFocusRef: explicitReturnRef,
        triggerRef,
        explicitReturnRef,
        closeRef,
      }),
    );
    triggerRef.current!.focus();

    rerender(
      renderTriggerDialog({
        open: true,
        returnFocusRef: explicitReturnRef,
        triggerRef,
        explicitReturnRef,
        closeRef,
      }),
    );
    rerender(
      renderTriggerDialog({
        open: false,
        returnFocusRef: explicitReturnRef,
        triggerRef,
        explicitReturnRef,
        closeRef,
      }),
    );

    expect(document.activeElement).toBe(explicitReturnRef.current);
  });

  it('does not fall back to previous focus when restoreFocusOnClose is false', () => {
    const triggerRef = createRef<HTMLButtonElement>();
    const explicitReturnRef = createRef<HTMLButtonElement>();
    const closeRef = createRef<HTMLButtonElement>();
    const nullReturnRef: RefObject<HTMLElement | null> = { current: null };
    const { rerender } = render(
      renderTriggerDialog({
        open: false,
        returnFocusRef: nullReturnRef,
        triggerRef,
        explicitReturnRef,
        closeRef,
      }),
    );
    triggerRef.current!.focus();
    const focusSpy = spyOn(triggerRef.current!, 'focus');

    rerender(
      renderTriggerDialog({
        open: true,
        returnFocusRef: nullReturnRef,
        triggerRef,
        explicitReturnRef,
        closeRef,
      }),
    );
    rerender(
      renderTriggerDialog({
        open: false,
        returnFocusRef: nullReturnRef,
        triggerRef,
        explicitReturnRef,
        closeRef,
      }),
    );

    expect(focusSpy).not.toHaveBeenCalled();
  });

  it('falls back to previous focus when returnFocusRef.current is null and restoreFocusOnClose is true', () => {
    const triggerRef = createRef<HTMLButtonElement>();
    const explicitReturnRef = createRef<HTMLButtonElement>();
    const closeRef = createRef<HTMLButtonElement>();
    const nullReturnRef: RefObject<HTMLElement | null> = { current: null };
    const { rerender } = render(
      renderTriggerDialog({
        open: false,
        restoreFocusOnClose: true,
        returnFocusRef: nullReturnRef,
        triggerRef,
        explicitReturnRef,
        closeRef,
      }),
    );
    triggerRef.current!.focus();

    rerender(
      renderTriggerDialog({
        open: true,
        restoreFocusOnClose: true,
        returnFocusRef: nullReturnRef,
        triggerRef,
        explicitReturnRef,
        closeRef,
      }),
    );
    rerender(
      renderTriggerDialog({
        open: false,
        restoreFocusOnClose: true,
        returnFocusRef: nullReturnRef,
        triggerRef,
        explicitReturnRef,
        closeRef,
      }),
    );

    expect(document.activeElement).toBe(triggerRef.current);
  });

  it('skips return focus when the captured trigger becomes hidden before close', () => {
    const triggerRef = createRef<HTMLButtonElement>();
    const explicitReturnRef = createRef<HTMLButtonElement>();
    const closeRef = createRef<HTMLButtonElement>();
    const { rerender } = render(
      renderTriggerDialog({
        open: false,
        restoreFocusOnClose: true,
        triggerRef,
        explicitReturnRef,
        closeRef,
      }),
    );
    triggerRef.current!.focus();
    const focusSpy = spyOn(triggerRef.current!, 'focus');

    rerender(
      renderTriggerDialog({
        open: true,
        restoreFocusOnClose: true,
        triggerRef,
        explicitReturnRef,
        closeRef,
      }),
    );
    rerender(
      renderTriggerDialog({
        open: false,
        restoreFocusOnClose: true,
        triggerHidden: true,
        triggerRef,
        explicitReturnRef,
        closeRef,
      }),
    );

    expect(focusSpy).not.toHaveBeenCalled();
  });

  it('skips return focus when the captured trigger becomes disabled before close', () => {
    const triggerRef = createRef<HTMLButtonElement>();
    const explicitReturnRef = createRef<HTMLButtonElement>();
    const closeRef = createRef<HTMLButtonElement>();
    const { rerender } = render(
      renderTriggerDialog({
        open: false,
        restoreFocusOnClose: true,
        triggerRef,
        explicitReturnRef,
        closeRef,
      }),
    );
    triggerRef.current!.focus();
    const triggerFocusSpy = spyOn(triggerRef.current!, 'focus');

    rerender(
      renderTriggerDialog({
        open: true,
        restoreFocusOnClose: true,
        triggerRef,
        explicitReturnRef,
        closeRef,
      }),
    );
    rerender(
      renderTriggerDialog({
        open: false,
        restoreFocusOnClose: true,
        triggerDisabled: true,
        triggerRef,
        explicitReturnRef,
        closeRef,
      }),
    );

    expect(triggerFocusSpy).not.toHaveBeenCalled();
  });

  it('skips return focus when returnFocusRef targets a node inside the closing dialog', () => {
    const triggerRef = createRef<HTMLButtonElement>();
    const explicitReturnRef = createRef<HTMLButtonElement>();
    const closeRef = createRef<HTMLButtonElement>();
    const { rerender } = render(
      renderTriggerDialog({
        open: true,
        returnFocusRef: closeRef,
        triggerRef,
        explicitReturnRef,
        closeRef,
      }),
    );
    const inDialogFocusSpy = spyOn(closeRef.current!, 'focus');

    rerender(
      renderTriggerDialog({
        open: false,
        returnFocusRef: closeRef,
        triggerRef,
        explicitReturnRef,
        closeRef,
      }),
    );

    expect(inDialogFocusSpy).not.toHaveBeenCalled();
  });

  it('skips return focus when the captured trigger is permanently inert on close', () => {
    const triggerRef = createRef<HTMLButtonElement>();
    const explicitReturnRef = createRef<HTMLButtonElement>();
    const closeRef = createRef<HTMLButtonElement>();
    const { rerender } = render(
      renderTriggerDialog({
        open: false,
        restoreFocusOnClose: true,
        triggerRef,
        explicitReturnRef,
        closeRef,
      }),
    );
    triggerRef.current!.focus();
    const focusSpy = spyOn(triggerRef.current!, 'focus');

    rerender(
      renderTriggerDialog({
        open: true,
        restoreFocusOnClose: true,
        triggerRef,
        explicitReturnRef,
        closeRef,
      }),
    );
    rerender(
      renderTriggerDialog({
        open: false,
        restoreFocusOnClose: true,
        triggerInert: true,
        triggerRef,
        explicitReturnRef,
        closeRef,
      }),
    );

    expect(focusSpy).not.toHaveBeenCalled();
  });

  it('skips return focus when the captured trigger disconnects before close', () => {
    const triggerRef = createRef<HTMLButtonElement>();
    const explicitReturnRef = createRef<HTMLButtonElement>();
    const closeRef = createRef<HTMLButtonElement>();
    const { rerender } = render(
      renderTriggerDialog({
        open: false,
        restoreFocusOnClose: true,
        triggerRef,
        explicitReturnRef,
        closeRef,
      }),
    );
    const triggerNode = triggerRef.current!;
    triggerNode.focus();
    const focusSpy = spyOn(triggerNode, 'focus');

    rerender(
      renderTriggerDialog({
        open: true,
        restoreFocusOnClose: true,
        triggerRef,
        explicitReturnRef,
        closeRef,
      }),
    );
    rerender(
      renderTriggerDialog({
        open: false,
        restoreFocusOnClose: true,
        showTrigger: false,
        triggerRef,
        explicitReturnRef,
        closeRef,
      }),
    );

    expect(focusSpy).not.toHaveBeenCalled();
  });

  it('defers return focus until inert clears when closing during an inert transition', () => {
    const triggerRef = createRef<HTMLButtonElement>();
    const explicitReturnRef = createRef<HTMLButtonElement>();
    const closeRef = createRef<HTMLButtonElement>();
    const { rerender } = render(
      renderTriggerDialog({
        open: false,
        restoreFocusOnClose: true,
        triggerRef,
        explicitReturnRef,
        closeRef,
      }),
    );
    triggerRef.current!.focus();
    const focusSpy = spyOn(triggerRef.current!, 'focus');

    rerender(
      renderTriggerDialog({
        open: true,
        restoreFocusOnClose: true,
        triggerRef,
        explicitReturnRef,
        closeRef,
      }),
    );
    rerender(
      renderTriggerDialog({
        open: false,
        inert: true,
        restoreFocusOnClose: true,
        triggerInert: true,
        triggerRef,
        explicitReturnRef,
        closeRef,
      }),
    );

    expect(focusSpy).not.toHaveBeenCalled();

    rerender(
      renderTriggerDialog({
        open: false,
        inert: false,
        restoreFocusOnClose: true,
        triggerInert: false,
        triggerRef,
        explicitReturnRef,
        closeRef,
      }),
    );

    expect(focusSpy).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(triggerRef.current);
  });

  it('discards deferred return focus if another element receives focus before inert clears', () => {
    const triggerRef = createRef<HTMLButtonElement>();
    const explicitReturnRef = createRef<HTMLButtonElement>();
    const closeRef = createRef<HTMLButtonElement>();
    const { rerender } = render(
      renderTriggerDialog({
        open: false,
        restoreFocusOnClose: true,
        triggerRef,
        explicitReturnRef,
        closeRef,
      }),
    );
    triggerRef.current!.focus();
    const focusSpy = spyOn(triggerRef.current!, 'focus');

    rerender(
      renderTriggerDialog({
        open: true,
        restoreFocusOnClose: true,
        triggerRef,
        explicitReturnRef,
        closeRef,
      }),
    );
    rerender(
      renderTriggerDialog({
        open: false,
        inert: true,
        restoreFocusOnClose: true,
        triggerInert: true,
        triggerRef,
        explicitReturnRef,
        closeRef,
      }),
    );
    explicitReturnRef.current!.focus();
    rerender(
      renderTriggerDialog({
        open: false,
        inert: false,
        restoreFocusOnClose: true,
        triggerInert: false,
        triggerRef,
        explicitReturnRef,
        closeRef,
      }),
    );

    expect(focusSpy).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(explicitReturnRef.current);
  });

  it('discards deferred return focus if the trigger becomes hidden before inert clears', () => {
    const triggerRef = createRef<HTMLButtonElement>();
    const explicitReturnRef = createRef<HTMLButtonElement>();
    const closeRef = createRef<HTMLButtonElement>();
    const { rerender } = render(
      renderTriggerDialog({
        open: false,
        restoreFocusOnClose: true,
        triggerRef,
        explicitReturnRef,
        closeRef,
      }),
    );
    triggerRef.current!.focus();
    const focusSpy = spyOn(triggerRef.current!, 'focus');

    rerender(
      renderTriggerDialog({
        open: true,
        restoreFocusOnClose: true,
        triggerRef,
        explicitReturnRef,
        closeRef,
      }),
    );
    rerender(
      renderTriggerDialog({
        open: false,
        inert: true,
        restoreFocusOnClose: true,
        triggerInert: true,
        triggerRef,
        explicitReturnRef,
        closeRef,
      }),
    );
    rerender(
      renderTriggerDialog({
        open: false,
        inert: false,
        restoreFocusOnClose: true,
        triggerHidden: true,
        triggerInert: false,
        triggerRef,
        explicitReturnRef,
        closeRef,
      }),
    );

    expect(focusSpy).not.toHaveBeenCalled();
  });

  it('omits status region when statusAnnouncement is undefined and clears text while closed', () => {
    const primaryRef = createRef<HTMLButtonElement>();
    const secondaryRef = createRef<HTMLButtonElement>();
    const { container, rerender } = render(
      renderTwoButtonDialog({
        open: true,
        primaryRef,
        secondaryRef,
      }),
    );

    const dialog = getDialog(container);
    expect(dialog.querySelector('[role="status"]')).toBeNull();

    rerender(
      <SketchDialog
        open={false}
        ariaLabel="Status dialog"
        statusAnnouncement="Sound effects off"
      >
        <button ref={primaryRef} type="button">
          Close
        </button>
      </SketchDialog>,
    );
    const closedStatus = dialog.querySelector('[role="status"]');
    expect(closedStatus).not.toBeNull();
    expect(closedStatus?.textContent).toBe('');

    rerender(
      <SketchDialog
        open
        ariaLabel="Status dialog"
        statusAnnouncement="Sound effects off"
      >
        <button ref={primaryRef} type="button">
          Close
        </button>
      </SketchDialog>,
    );
    expect(dialog.querySelector('[role="status"]')?.textContent).toBe(
      'Sound effects off',
    );
  });

  it('forwards optional ariaDescribedBy to aria-describedby and omits it when undefined', () => {
    const { container, rerender } = render(
      <SketchDialog open ariaLabel="Confirm dialog">
        <p id="confirm-body">Description</p>
      </SketchDialog>,
    );
    const dialog = getDialog(container);
    expect(dialog.hasAttribute('aria-describedby')).toBe(false);

    rerender(
      <SketchDialog
        open
        ariaLabel="Confirm dialog"
        ariaDescribedBy="confirm-body"
      >
        <p id="confirm-body">Description</p>
      </SketchDialog>,
    );
    expect(dialog.getAttribute('aria-describedby')).toBe('confirm-body');
  });
});
