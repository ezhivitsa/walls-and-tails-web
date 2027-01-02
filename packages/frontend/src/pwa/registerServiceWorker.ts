/**
 * Pure, DOM-free client Service Worker registration helper
 * (`src/pwa/registerServiceWorker.ts`).
 */

/** Default relative Service Worker script URL resolved against page scope. */
export const DEFAULT_SERVICE_WORKER_URL = './sw.js';

/** Subset of `RegistrationOptions` passed to `serviceWorker.register()`. */
export interface ServiceWorkerRegisterOptions {
  readonly updateViaCache?: 'all' | 'imports' | 'none';
}

/** Narrow `navigator.serviceWorker` surface required for registration. */
export interface ServiceWorkerContainerLike {
  register(
    scriptURL: string,
    options?: ServiceWorkerRegisterOptions,
  ): Promise<unknown>;
}

/** Narrow `window` event target surface used to defer registration to `load`. */
export interface ServiceWorkerLoadTarget {
  addEventListener(
    type: 'load',
    listener: () => void,
    options?: { readonly once?: boolean },
  ): void;
}

/** Standard `document.readyState` values supported by registration scheduling. */
export type DocumentReadyStateLike = 'loading' | 'interactive' | 'complete';

/** Injectable options for `registerServiceWorker`. */
export interface RegisterServiceWorkerOptions {
  readonly serviceWorker?: ServiceWorkerContainerLike | null;
  readonly windowTarget: ServiceWorkerLoadTarget;
  readonly documentReadyState: DocumentReadyStateLike;
  readonly isOnline: () => boolean;
  readonly isDev: boolean;
  readonly swUrl?: string;
  readonly onError?: (error: unknown) => void;
}

/** Validates an explicit `swUrl` or falls back to `./sw.js` when omitted. */
function resolveServiceWorkerUrl(swUrl: string | undefined): string {
  if (swUrl === undefined) {
    return DEFAULT_SERVICE_WORKER_URL;
  }
  const trimmed = swUrl.trim();
  if (trimmed.length === 0) {
    throw new Error('Service Worker swUrl must be a non-empty URL');
  }
  return trimmed;
}

/** Suppresses expected offline `TypeError` failures and forwards all others. */
function handleRegistrationError(
  error: unknown,
  isOnline: () => boolean,
  onError?: (error: unknown) => void,
): void {
  if (error instanceof TypeError && !isOnline()) {
    return;
  }
  onError?.(error);
}

/** Invokes `serviceWorker.register` with `updateViaCache: 'none'`. */
async function invokeRegistration(
  serviceWorker: ServiceWorkerContainerLike,
  swUrl: string,
  onFailure: (error: unknown) => void,
): Promise<void> {
  try {
    await serviceWorker.register(swUrl, { updateViaCache: 'none' });
  } catch (error: unknown) {
    onFailure(error);
  }
}

/**
 * Registers the precaching Service Worker with `updateViaCache: 'none'`
 * outside dev builds (no-oping when `serviceWorker` is absent), deferring
 * until the window `'load'` event unless the document is already `'complete'`.
 *
 * Throws synchronously if an explicit `swUrl` is empty or blank. Otherwise
 * never throws: suppresses `TypeError` failures when `!isOnline()` at failure
 * time and forwards all other synchronous or rejected errors to `onError`.
 */
export function registerServiceWorker(
  options: RegisterServiceWorkerOptions,
): void {
  const swUrl = resolveServiceWorkerUrl(options.swUrl);
  if (options.isDev) {
    return;
  }
  const { serviceWorker } = options;
  if (!serviceWorker) {
    return;
  }

  const onFailure = (error: unknown): void => {
    handleRegistrationError(error, options.isOnline, options.onError);
  };
  const registerNow = (): void => {
    void invokeRegistration(serviceWorker, swUrl, onFailure);
  };

  if (options.documentReadyState === 'complete') {
    registerNow();
    return;
  }
  options.windowTarget.addEventListener('load', registerNow, { once: true });
}
