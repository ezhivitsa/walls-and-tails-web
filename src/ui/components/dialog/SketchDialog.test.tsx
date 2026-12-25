/**
 * Unit tests for the pure leaf `SketchDialog` modal wrapper
 * (`src/ui/components/dialog/SketchDialog.tsx`).
 */
import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';
import { render } from '@testing-library/react';
import { createRef } from 'react';

import { SketchDialog } from './SketchDialog';
import styles from './SketchDialog.module.css';

const CANCEL_EVENT = 'cancel';

/** Queries the single rendered `<dialog>` element or throws loudly. */
function getDialog(container: HTMLElement): HTMLDialogElement {
  const dialog = container.querySelector('dialog');
  if (!(dialog instanceof HTMLDialogElement)) {
    throw new Error('Expected rendered <dialog> element.');
  }
  return dialog;
}

describe('SketchDialog', () => {
  afterEach(() => {
    mock.restore();
  });

  it('syncs open/close via showModal/close, toggles hidden class, and closes on unmount', () => {
    const primaryRef = createRef<HTMLButtonElement>();
    const { container, rerender, unmount } = render(
      <SketchDialog
        open={false}
        id="test-dialog"
        ariaLabelledBy="test-heading"
        className="custom-dialog"
        cardClassName="custom-card"
        initialFocusRef={primaryRef}
      >
        <h2 id="test-heading">Title</h2>
        <button ref={primaryRef} type="button">
          Primary
        </button>
      </SketchDialog>,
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

    rerender(
      <SketchDialog
        open
        id="test-dialog"
        ariaLabelledBy="test-heading"
        initialFocusRef={primaryRef}
      >
        <h2 id="test-heading">Title</h2>
        <button ref={primaryRef} type="button">
          Primary
        </button>
      </SketchDialog>,
    );

    expect(dialog.open).toBe(true);
    expect(dialog.classList.contains(styles['sketch-dialog--hidden'])).toBe(
      false,
    );
    expect(document.activeElement).toBe(primaryRef.current);

    rerender(
      <SketchDialog
        open={false}
        id="test-dialog"
        ariaLabelledBy="test-heading"
        initialFocusRef={primaryRef}
      >
        <h2 id="test-heading">Title</h2>
        <button ref={primaryRef} type="button">
          Primary
        </button>
      </SketchDialog>,
    );
    expect(dialog.open).toBe(false);

    rerender(
      <SketchDialog
        open
        id="test-dialog"
        ariaLabelledBy="test-heading"
        initialFocusRef={primaryRef}
      >
        <h2 id="test-heading">Title</h2>
        <button ref={primaryRef} type="button">
          Primary
        </button>
      </SketchDialog>,
    );
    expect(dialog.open).toBe(true);
    unmount();
    expect(dialog.open).toBe(false);
  });

  it('intercepts native cancel events and suppresses onCancel while inert', () => {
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
    expect(dialog.inert).toBe(true);

    const inertCancel = new Event(CANCEL_EVENT, { cancelable: true });
    dialog.dispatchEvent(inertCancel);
    expect(inertCancel.defaultPrevented).toBe(true);
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('propagates inert, defers initial focus until clear, and preserves in-dialog focus', () => {
    const primaryRef = createRef<HTMLButtonElement>();
    const secondaryRef = createRef<HTMLButtonElement>();
    const { container, rerender } = render(
      <SketchDialog open inert initialFocusRef={primaryRef}>
        <button ref={primaryRef} type="button">
          Primary
        </button>
        <button ref={secondaryRef} type="button">
          Secondary
        </button>
      </SketchDialog>,
    );

    const dialog = getDialog(container);
    const focusSpy = spyOn(primaryRef.current!, 'focus');
    expect(dialog.open).toBe(true);
    expect(dialog.inert).toBe(true);
    expect(document.activeElement).not.toBe(primaryRef.current);

    rerender(
      <SketchDialog open inert={false} initialFocusRef={primaryRef}>
        <button ref={primaryRef} type="button">
          Primary
        </button>
        <button ref={secondaryRef} type="button">
          Secondary
        </button>
      </SketchDialog>,
    );
    expect(dialog.inert).toBe(false);
    expect(focusSpy).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(primaryRef.current);

    // Keeps in-dialog focus when inert toggles without blurring.
    secondaryRef.current!.focus();
    rerender(
      <SketchDialog open inert initialFocusRef={primaryRef}>
        <button ref={primaryRef} type="button">
          Primary
        </button>
        <button ref={secondaryRef} type="button">
          Secondary
        </button>
      </SketchDialog>,
    );
    rerender(
      <SketchDialog open inert={false} initialFocusRef={primaryRef}>
        <button ref={primaryRef} type="button">
          Primary
        </button>
        <button ref={secondaryRef} type="button">
          Secondary
        </button>
      </SketchDialog>,
    );
    expect(document.activeElement).toBe(secondaryRef.current);
  });

  it('restores focus to previous active element or explicit returnFocusRef on close', () => {
    const triggerRef = createRef<HTMLButtonElement>();
    const explicitReturnRef = createRef<HTMLButtonElement>();
    const closeRef = createRef<HTMLButtonElement>();

    const { rerender } = render(
      <div>
        <button ref={triggerRef} type="button">
          Trigger
        </button>
        <button ref={explicitReturnRef} type="button">
          Return target
        </button>
        <SketchDialog
          open={false}
          initialFocusRef={closeRef}
          restoreFocusOnClose
        >
          <button ref={closeRef} type="button">
            Close
          </button>
        </SketchDialog>
      </div>,
    );

    triggerRef.current!.focus();
    expect(document.activeElement).toBe(triggerRef.current);

    rerender(
      <div>
        <button ref={triggerRef} type="button">
          Trigger
        </button>
        <button ref={explicitReturnRef} type="button">
          Return target
        </button>
        <SketchDialog open initialFocusRef={closeRef} restoreFocusOnClose>
          <button ref={closeRef} type="button">
            Close
          </button>
        </SketchDialog>
      </div>,
    );
    expect(document.activeElement).toBe(closeRef.current);

    rerender(
      <div>
        <button ref={triggerRef} type="button">
          Trigger
        </button>
        <button ref={explicitReturnRef} type="button">
          Return target
        </button>
        <SketchDialog
          open={false}
          initialFocusRef={closeRef}
          restoreFocusOnClose
        >
          <button ref={closeRef} type="button">
            Close
          </button>
        </SketchDialog>
      </div>,
    );
    expect(document.activeElement).toBe(triggerRef.current);

    // Explicit returnFocusRef overrides previously active element.
    rerender(
      <div>
        <button ref={triggerRef} type="button">
          Trigger
        </button>
        <button ref={explicitReturnRef} type="button">
          Return target
        </button>
        <SketchDialog
          open
          initialFocusRef={closeRef}
          returnFocusRef={explicitReturnRef}
        >
          <button ref={closeRef} type="button">
            Close
          </button>
        </SketchDialog>
      </div>,
    );
    expect(document.activeElement).toBe(closeRef.current);

    rerender(
      <div>
        <button ref={triggerRef} type="button">
          Trigger
        </button>
        <button ref={explicitReturnRef} type="button">
          Return target
        </button>
        <SketchDialog
          open={false}
          initialFocusRef={closeRef}
          returnFocusRef={explicitReturnRef}
        >
          <button ref={closeRef} type="button">
            Close
          </button>
        </SketchDialog>
      </div>,
    );
    expect(document.activeElement).toBe(explicitReturnRef.current);
  });

  it('skips return focus when trigger becomes hidden or restoreFocusOnClose is false', () => {
    const triggerRef = createRef<HTMLButtonElement>();
    const closeRef = createRef<HTMLButtonElement>();

    const { rerender } = render(
      <div>
        <button ref={triggerRef} type="button">
          Trigger
        </button>
        <SketchDialog open={false} initialFocusRef={closeRef}>
          <button ref={closeRef} type="button">
            Close
          </button>
        </SketchDialog>
      </div>,
    );

    triggerRef.current!.focus();
    rerender(
      <div>
        <button ref={triggerRef} type="button">
          Trigger
        </button>
        <SketchDialog open initialFocusRef={closeRef}>
          <button ref={closeRef} type="button">
            Close
          </button>
        </SketchDialog>
      </div>,
    );
    expect(document.activeElement).toBe(closeRef.current);

    const focusSpy = spyOn(triggerRef.current!, 'focus');
    rerender(
      <div>
        <button ref={triggerRef} type="button">
          Trigger
        </button>
        <SketchDialog open={false} initialFocusRef={closeRef}>
          <button ref={closeRef} type="button">
            Close
          </button>
        </SketchDialog>
      </div>,
    );
    expect(focusSpy).not.toHaveBeenCalled();

    // Hidden trigger is never focused even when restoreFocusOnClose is true.
    rerender(
      <div>
        <button ref={triggerRef} type="button">
          Trigger
        </button>
        <SketchDialog open initialFocusRef={closeRef} restoreFocusOnClose>
          <button ref={closeRef} type="button">
            Close
          </button>
        </SketchDialog>
      </div>,
    );
    rerender(
      <div>
        <button ref={triggerRef} type="button" hidden>
          Trigger
        </button>
        <SketchDialog
          open={false}
          initialFocusRef={closeRef}
          restoreFocusOnClose
        >
          <button ref={closeRef} type="button">
            Close
          </button>
        </SketchDialog>
      </div>,
    );
    expect(focusSpy).not.toHaveBeenCalled();
  });
});
