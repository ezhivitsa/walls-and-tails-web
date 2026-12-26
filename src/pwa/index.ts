/**
 * Narrow public barrel for the pure PWA Service Worker registration and
 * precaching generator slice (`src/pwa/`).
 */
export {
  DEFAULT_SERVICE_WORKER_URL,
  type DocumentReadyStateLike,
  registerServiceWorker,
  type RegisterServiceWorkerOptions,
  type ServiceWorkerContainerLike,
  type ServiceWorkerLoadTarget,
  type ServiceWorkerRegisterOptions,
} from './registerServiceWorker';
export {
  buildServiceWorkerSource,
  CACHE_NAME_PREFIX,
  type ServiceWorkerSourceOptions,
} from './serviceWorkerSource';
