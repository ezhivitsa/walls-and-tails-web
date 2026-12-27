/**
 * Browser animation clock, on-demand `requestAnimationFrame`, dynamic
 * `prefers-reduced-motion` media query, and `visibilitychange` adapter
 * (`src/renderer/`).
 *
 * Isolates all browser globals (`window`, `document`, `performance`) beside
 * `viewport.ts` so `src/renderer/index.ts`, `boardRenderer.ts`, and
 * `src/renderer/animation/` stay strictly `PURE_GLOBALS`-clean.
 */

/** Media query string observed for dynamic reduced-motion transitions. */
export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

const CHANGE_EVENT = 'change';
const VISIBILITY_CHANGE_EVENT = 'visibilitychange';
const HIDDEN_VISIBILITY_STATE = 'hidden';

/** Runtime driver providing monotonic time, rAF scheduling, and media events. */
export interface AnimationDriver {
  /** Returns a monotonic timestamp in milliseconds. */
  now(): number;
  /** Returns whether the user currently prefers reduced motion. */
  isReducedMotion(): boolean;
  /** Returns whether the observed document is currently hidden. */
  isHidden(): boolean;
  /** Returns whether `requestAnimationFrame` scheduling is available. */
  canRequestFrame(): boolean;
  /** Schedules one animation frame callback, or returns `null` if unavailable. */
  requestFrame(callback: (timestampMs: number) => void): number | null;
  /** Cancels a previously scheduled animation frame handle. */
  cancelFrame(id: number): void;
  /** Subscribes to live `prefers-reduced-motion` changes and returns cleanup. */
  subscribeReducedMotion(listener: (reduced: boolean) => void): () => void;
  /** Subscribes to tab hide (`visibilityState === 'hidden'`) events. */
  subscribeHidden(listener: () => void): () => void;
}

/** Reports whether high-resolution monotonic `performance.now` is available. */
function hasPerformanceNow(): boolean {
  return (
    typeof performance !== 'undefined' && typeof performance.now === 'function'
  );
}

/** Reads monotonic high-resolution time, falling back to `Date.now()`. */
function readMonotonicNow(): number {
  return hasPerformanceNow() ? performance.now() : Date.now();
}

/** Reports whether `window.requestAnimationFrame` is available. */
function canRequestBrowserFrame(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.requestAnimationFrame === 'function'
  );
}

/** Resolves the reduced-motion MediaQueryList when `window.matchMedia` exists. */
function resolveReducedMotionMediaQuery(): MediaQueryList | null {
  if (
    typeof window === 'undefined' ||
    typeof window.matchMedia !== 'function'
  ) {
    return null;
  }
  return window.matchMedia(REDUCED_MOTION_QUERY);
}

/** Resolves the visibility event document target, falling back to `document`. */
function resolveVisibilityDocument(
  ownerDocument: Document | null,
): Document | null {
  if (ownerDocument) {
    return ownerDocument;
  }
  return typeof document !== 'undefined' ? document : null;
}

/** Requests one browser animation frame, returning `null` when unavailable. */
function requestBrowserFrame(
  callback: (timestampMs: number) => void,
): number | null {
  if (!canRequestBrowserFrame()) {
    return null;
  }
  return window.requestAnimationFrame((timestampMs) => {
    // Only forward rAF's DOMHighResTimeStamp when `performance.now()` shares
    // its timeOrigin; under the `Date.now()` fallback sample from the same clock.
    callback(hasPerformanceNow() ? timestampMs : readMonotonicNow());
  });
}

/** Cancels a browser animation frame handle when `cancelAnimationFrame` exists. */
function cancelBrowserFrame(id: number): void {
  if (
    typeof window !== 'undefined' &&
    typeof window.cancelAnimationFrame === 'function'
  ) {
    window.cancelAnimationFrame(id);
  }
}

/** Attaches a reduced-motion `change` listener and returns its cleanup hook. */
function subscribeMediaQueryChange(
  mediaQuery: MediaQueryList | null,
  listener: (reduced: boolean) => void,
): () => void {
  if (!mediaQuery || typeof mediaQuery.addEventListener !== 'function') {
    return () => undefined;
  }
  const handleChange = (event: MediaQueryListEvent): void => {
    listener(event.matches);
  };
  mediaQuery.addEventListener(CHANGE_EVENT, handleChange);
  return () => {
    mediaQuery.removeEventListener(CHANGE_EVENT, handleChange);
  };
}

/** Attaches a document `visibilitychange` listener firing on `hidden`. */
function subscribeDocumentHidden(
  visibilityDoc: Document | null,
  listener: () => void,
): () => void {
  if (!visibilityDoc || typeof visibilityDoc.addEventListener !== 'function') {
    return () => undefined;
  }
  const handleVisibilityChange = (): void => {
    if (visibilityDoc.visibilityState === HIDDEN_VISIBILITY_STATE) {
      listener();
    }
  };
  visibilityDoc.addEventListener(
    VISIBILITY_CHANGE_EVENT,
    handleVisibilityChange,
  );
  return () => {
    visibilityDoc.removeEventListener(
      VISIBILITY_CHANGE_EVENT,
      handleVisibilityChange,
    );
  };
}

/** Creates an `AnimationDriver` backed by browser rAF, clock, and DOM events. */
export function createBrowserAnimationDriver(
  ownerDocument: Document | null,
): AnimationDriver {
  const mediaQuery = resolveReducedMotionMediaQuery();
  const visibilityDoc = resolveVisibilityDocument(ownerDocument);

  return {
    now: readMonotonicNow,
    isReducedMotion: () => mediaQuery?.matches ?? false,
    isHidden: () => visibilityDoc?.visibilityState === HIDDEN_VISIBILITY_STATE,
    canRequestFrame: canRequestBrowserFrame,
    requestFrame: requestBrowserFrame,
    cancelFrame: cancelBrowserFrame,
    subscribeReducedMotion: (listener) =>
      subscribeMediaQueryChange(mediaQuery, listener),
    subscribeHidden: (listener) =>
      subscribeDocumentHidden(visibilityDoc, listener),
  };
}
