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
function invokeRegistration(
  serviceWorker: ServiceWorkerContainerLike,
  swUrl: string,
  onFailure: (error: unknown) => void,
): void {
  try {
    void Promise.resolve(
      serviceWorker.register(swUrl, { updateViaCache: 'none' }),
    ).catch(onFailure);
  } catch (error: unknown) {
    onFailure(error);
  }
}

/**
 * Registers the precaching Service Worker outside dev builds, deferring until
 * the window `'load'` event unless the document is already `'complete'`.
 */
export function registerServiceWorker(
  options: RegisterServiceWorkerOptions,
): void {
  if (options.isDev) {
    return;
  }
  const { serviceWorker } = options;
  if (!serviceWorker || typeof serviceWorker.register !== 'function') {
    return;
  }

  const swUrl = options.swUrl ?? DEFAULT_SERVICE_WORKER_URL;
  const onFailure = (error: unknown): void => {
    handleRegistrationError(error, options.isOnline, options.onError);
  };
  const registerNow = (): void => {
    invokeRegistration(serviceWorker, swUrl, onFailure);
  };

  if (options.documentReadyState === 'complete') {
    registerNow();
    return;
  }
  options.windowTarget.addEventListener('load', registerNow, { once: true });
}
