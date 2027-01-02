/**
 * Narrow browser `gtag.js` Consent Mode v2 adapter confining all `window` and
 * `document` access inside `src/analytics/` to one storage-free file
 * (`src/analytics/browserGtagAdapter.ts`).
 *
 * Enforces Basic Consent Mode v2 (zero network requests, zero cookies, and
 * zero `window.dataLayer` creation before explicit opt-in), scoped host-only
 * `walls_and_tails_ga*` cookies, bounded pre-load event queueing, late-load
 * cookie re-cleanup, and idempotent teardown.
 */
import {
  ANALYTICS_COOKIE_PREFIX,
  buildAnalyticsCookieExpirationDirectives,
  parseMeasurementId,
  sanitizePageLocation,
  sanitizePageReferrer,
  serializeAnalyticsEvent,
} from './config';
import type {
  AnalyticsEvent,
  AnalyticsTracker,
  CreateBrowserGtagTrackerOptions,
  GtagContainerLike,
  GtagDocumentTarget,
  GtagLocationLike,
  GtagScriptElementLike,
  GtagWindowTarget,
  SerializedAnalyticsEvent,
} from './types';

/** Official Google Tag script loader URL (appended strictly after opt-in). */
export const GTAG_SCRIPT_BASE_URL = 'https://www.googletagmanager.com/gtag/js';

/** Maximum pre-load events retained in memory before `gtag.js` finishes loading. */
export const MAX_QUEUED_EVENTS = 50;

const GA_DISABLE_KEY_PREFIX = 'ga-disable-';
const COOKIE_DOMAIN_NONE = 'none';
const COOKIE_PATH_ROOT = '/';
const HTTPS_PROTOCOL = 'https:';
const COOKIE_FLAGS_HTTPS = 'SameSite=Lax;Secure';
const COOKIE_FLAGS_HTTP = 'SameSite=Lax';

/** Consent Mode v2 payload denying all 4 mandatory storage/ad signals. */
const CONSENT_ALL_DENIED = {
  ad_storage: 'denied',
  ad_user_data: 'denied',
  ad_personalization: 'denied',
  analytics_storage: 'denied',
} as const;

/** Consent Mode v2 payload granting strictly `analytics_storage`. */
const CONSENT_ANALYTICS_GRANTED = {
  ad_storage: 'denied',
  ad_user_data: 'denied',
  ad_personalization: 'denied',
  analytics_storage: 'granted',
} as const;

/** Lifecycle state of the dynamically injected `gtag.js` `<script>` element. */
enum ScriptLoadState {
  IDLE = 'idle',
  LOADING = 'loading',
  LOADED = 'loaded',
  FAILED = 'failed',
}

type GtagFn = (...args: readonly unknown[]) => void;
type GaDisableKey = `${typeof GA_DISABLE_KEY_PREFIX}${string}`;

interface GtagConfigParams {
  readonly send_page_view: true;
  readonly allow_google_signals: false;
  readonly allow_ad_personalization_signals: false;
  readonly cookie_domain: string;
  readonly cookie_path: string;
  readonly cookie_prefix: string;
  readonly cookie_flags: string;
  readonly page_location?: string;
  readonly page_referrer?: string;
}

/** Safely resolves global `window`, returning `null` if unavailable or throwing. */
function resolveBrowserWindow(): GtagWindowTarget | null {
  try {
    if (typeof window === 'undefined' || window === null) {
      return null;
    }
    // `Window & typeof globalThis` lacks `dataLayer` and the `ga-disable-*`
    // template index signature; `ensureDataLayer` validates `dataLayer` with
    // `Array.isArray` at runtime.
    return window as unknown as GtagWindowTarget;
  } catch {
    return null;
  }
}

/** Safely resolves global `document`, returning `null` if unavailable or throwing. */
function resolveBrowserDocument(): GtagDocumentTarget | null {
  try {
    if (typeof document === 'undefined' || document === null) {
      return null;
    }
    // `appendChild` is contravariant (`Node` vs `GtagScriptElementLike`), but
    // this adapter only appends nodes created via `createElement('script')`.
    return document as unknown as GtagDocumentTarget;
  } catch {
    return null;
  }
}

/** Ensures `windowTarget.dataLayer` is an array, replacing corrupt non-arrays. */
function ensureDataLayer(windowTarget: GtagWindowTarget): unknown[] {
  const existing = windowTarget.dataLayer;
  if (Array.isArray(existing)) {
    return existing;
  }
  const created: unknown[] = [];
  windowTarget.dataLayer = created;
  return created;
}

/**
 * Creates a classic-function `gtag` wrapper pushing real `IArguments` objects
 * into `windowTarget.dataLayer`. Looks up `dataLayer` dynamically on each call
 * so `gtag.js`'s rebound `.push` handler runs once loaded.
 */
function createGtagFn(windowTarget: GtagWindowTarget): GtagFn {
  const pushArguments: GtagFn = function gtag() {
    const layer = ensureDataLayer(windowTarget);
    layer.push(arguments);
  };
  return pushArguments;
}

/** Safely reads `windowTarget.location`, returning `null` if absent or throwing. */
function readLocation(
  windowTarget: GtagWindowTarget | null,
): GtagLocationLike | null {
  if (windowTarget === null) {
    return null;
  }
  try {
    return windowTarget.location ?? null;
  } catch {
    return null;
  }
}

/** Safely reads `documentTarget.referrer`, returning `undefined` on absence/error. */
function readReferrer(
  documentTarget: GtagDocumentTarget | null,
): string | undefined {
  if (documentTarget === null) {
    return undefined;
  }
  try {
    return typeof documentTarget.referrer === 'string'
      ? documentTarget.referrer
      : undefined;
  } catch {
    return undefined;
  }
}

/** Reports whether `location` uses HTTPS, returning `false` on error or absence. */
function isHttpsLocation(location: GtagLocationLike | null): boolean {
  if (location === null) {
    return false;
  }
  try {
    return location.protocol === HTTPS_PROTOCOL;
  } catch {
    return false;
  }
}

/** Safely reads `location.pathname`, falling back to `'/'` on error or absence. */
function readPathname(location: GtagLocationLike | null): string {
  if (location === null) {
    return COOKIE_PATH_ROOT;
  }
  try {
    return typeof location.pathname === 'string'
      ? location.pathname
      : COOKIE_PATH_ROOT;
  } catch {
    return COOKIE_PATH_ROOT;
  }
}

/** Resolves the DOM container (`head` or `documentElement`) for `<script>`. */
function resolveScriptContainer(
  documentTarget: GtagDocumentTarget,
): GtagContainerLike | null {
  const container = documentTarget.head ?? documentTarget.documentElement;
  return container ?? null;
}

/** Captures current `dataLayer` length (`0` if absent/non-array, `null` on throw). */
function readDataLayerLength(windowTarget: GtagWindowTarget): number | null {
  try {
    return Array.isArray(windowTarget.dataLayer)
      ? windowTarget.dataLayer.length
      : 0;
  } catch {
    return null;
  }
}

/** Best-effort trims partially pushed bootstrap entries after a mid-init throw. */
function rollbackPartialDataLayer(
  windowTarget: GtagWindowTarget,
  priorLength: number | null,
): void {
  if (priorLength === null) {
    return;
  }
  try {
    if (
      Array.isArray(windowTarget.dataLayer) &&
      windowTarget.dataLayer.length > priorLength
    ) {
      windowTarget.dataLayer.length = priorLength;
    }
  } catch {
    // Ignore restricted dataLayer setters during rollback.
  }
}

/** Builds tag-scoped GA4 `config` parameters with host-only cookie flags. */
function buildConfigParams(
  location: GtagLocationLike | null,
  referrer: string | undefined,
): GtagConfigParams {
  const sanitizedLocation = sanitizePageLocation(location);
  const sanitizedReferrer = sanitizePageReferrer(referrer);
  return {
    send_page_view: true,
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
    cookie_domain: COOKIE_DOMAIN_NONE,
    cookie_path: COOKIE_PATH_ROOT,
    cookie_prefix: ANALYTICS_COOKIE_PREFIX,
    cookie_flags: isHttpsLocation(location)
      ? COOKIE_FLAGS_HTTPS
      : COOKIE_FLAGS_HTTP,
    ...(sanitizedLocation !== undefined
      ? { page_location: sanitizedLocation }
      : {}),
    ...(sanitizedReferrer !== undefined
      ? { page_referrer: sanitizedReferrer }
      : {}),
  };
}

/** Stateful GA4 Consent Mode v2 tracker over injectable browser targets. */
class BrowserGtagTracker implements AnalyticsTracker {
  private readonly measurementId: string;
  private readonly disableKey: GaDisableKey;
  private readonly injectedWindow?: GtagWindowTarget | null;
  private readonly injectedDocument?: GtagDocumentTarget | null;
  private readonly onError?: (error: unknown) => void;
  private consent: boolean | null = null;
  private initialized = false;
  private configSkippedWhileDisabled = false;
  private scriptState: ScriptLoadState = ScriptLoadState.IDLE;
  private destroyed = false;
  private activeScript: GtagScriptElementLike | null = null;
  private gtagFn: GtagFn | null = null;
  private readonly pendingEvents: SerializedAnalyticsEvent[] = [];

  /**
   * Constructs a side-effect-free GA4 tracker after validating `measurementId`.
   * Zero DOM, cookie, or global writes occur until `setConsent(...)` is called.
   */
  constructor(options: CreateBrowserGtagTrackerOptions) {
    const validated = parseMeasurementId(options.measurementId);
    if (validated === null) {
      throw new RangeError('Invalid GA4 measurement ID');
    }
    this.measurementId = validated;
    this.disableKey = `${GA_DISABLE_KEY_PREFIX}${validated}`;
    this.injectedWindow = options.windowTarget;
    this.injectedDocument = options.documentTarget;
    this.onError = options.onError;
  }

  /** Transitions consent synchronously, initializing, updating, or revoking GA4. */
  setConsent(granted: boolean): void {
    const normalized = granted === true;
    if (this.destroyed || this.consent === normalized) {
      return;
    }
    if (normalized) {
      this.grantConsent();
    } else {
      this.revokeConsent();
    }
  }

  /** Emits or queues a coarse event when consent is granted. */
  track(event: AnalyticsEvent): void {
    if (
      this.destroyed ||
      this.consent !== true ||
      this.scriptState === ScriptLoadState.FAILED
    ) {
      return;
    }
    const serialized = serializeAnalyticsEvent(event);
    if (this.scriptState === ScriptLoadState.LOADED) {
      this.emitSerializedEvent(serialized);
      return;
    }
    this.enqueuePendingEvent(serialized);
  }

  /** Idempotently halts tracking without deleting cookies or persisted consent. */
  destroy(): void {
    if (this.destroyed) {
      return;
    }
    this.destroyed = true;
    this.pendingEvents.length = 0;
    this.detachActiveScriptHandlers();
    if (this.initialized) {
      this.setGaDisableFlag(/* disabled= */ true);
    }
  }

  /** Forwards unexpected adapter errors to `onError` without ever throwing. */
  private reportError(error: unknown): void {
    if (!this.onError) {
      return;
    }
    try {
      this.onError(error);
    } catch {
      // Never allow an error sink failure to escape analytics calls.
    }
  }

  /** Resolves the configured or global `window` target lazily. */
  private getWindowTarget(): GtagWindowTarget | null {
    return this.injectedWindow !== undefined
      ? this.injectedWindow
      : resolveBrowserWindow();
  }

  /** Resolves the configured or global `document` target lazily. */
  private getDocumentTarget(): GtagDocumentTarget | null {
    return this.injectedDocument !== undefined
      ? this.injectedDocument
      : resolveBrowserDocument();
  }

  /** Sets `window['ga-disable-<ID>']` best-effort inside `try/catch`. */
  private setGaDisableFlag(disabled: boolean): void {
    const windowTarget = this.getWindowTarget();
    if (windowTarget === null) {
      return;
    }
    try {
      windowTarget[this.disableKey] = disabled;
    } catch (error) {
      this.reportError(error);
    }
  }

  /** Runs first-time initialization or same-session consent re-grant. */
  private grantConsent(): void {
    this.consent = true;
    if (!this.initialized) {
      this.initializeFirstGrant();
      return;
    }
    this.setGaDisableFlag(/* disabled= */ false);
    this.safeCallGtag('consent', 'update', CONSENT_ANALYTICS_GRANTED);
    if (this.configSkippedWhileDisabled) {
      const location = readLocation(this.getWindowTarget());
      const referrer = readReferrer(this.getDocumentTarget());
      const emitted = this.safeCallGtag(
        'config',
        this.measurementId,
        buildConfigParams(location, referrer),
      );
      if (emitted) {
        this.configSkippedWhileDisabled = false;
      }
    }
    if (this.scriptState === ScriptLoadState.FAILED) {
      this.injectGtagScript();
    }
  }

  /** Initializes Basic Consent Mode v2, tag-scoped config, and `gtag.js`. */
  private initializeFirstGrant(): void {
    const windowTarget = this.getWindowTarget();
    if (windowTarget === null) {
      this.markScriptFailed();
      return;
    }
    this.setGaDisableFlag(/* disabled= */ false);
    const gtag = createGtagFn(windowTarget);
    this.gtagFn = gtag;
    const location = readLocation(windowTarget);
    const referrer = readReferrer(this.getDocumentTarget());
    const configParams = buildConfigParams(location, referrer);
    const priorLength = readDataLayerLength(windowTarget);
    try {
      gtag('consent', 'default', CONSENT_ALL_DENIED);
      gtag('consent', 'update', CONSENT_ANALYTICS_GRANTED);
      gtag('js', new Date());
      gtag('config', this.measurementId, configParams);
      this.initialized = true;
    } catch (error) {
      rollbackPartialDataLayer(windowTarget, priorLength);
      this.reportError(error);
      this.markScriptFailed();
      return;
    }
    this.injectGtagScript();
  }

  /** Revokes consent synchronously (or cleans stranded cookies at boot). */
  private revokeConsent(): void {
    this.consent = false;
    this.pendingEvents.length = 0;
    // Set the hard kill switch BEFORE pushing `consent update denied` so
    // `gtag.js` cannot emit an outbound revocation ping.
    this.setGaDisableFlag(/* disabled= */ true);
    if (this.initialized) {
      this.safeCallGtag('consent', 'update', CONSENT_ALL_DENIED);
    }
    this.expireAppAnalyticsCookies();
  }

  /** Appends `<script async>` for `gtag.js` and wires silent load handlers. */
  private injectGtagScript(): void {
    const documentTarget = this.getDocumentTarget();
    if (documentTarget === null) {
      this.markScriptFailed();
      return;
    }
    try {
      const container = resolveScriptContainer(documentTarget);
      if (container === null) {
        this.markScriptFailed();
        return;
      }
      const script = documentTarget.createElement('script');
      script.async = true;
      script.src = `${GTAG_SCRIPT_BASE_URL}?id=${this.measurementId}`;
      script.onload = () => {
        this.handleScriptLoad(script);
      };
      script.onerror = () => {
        this.handleScriptError(script);
      };
      this.activeScript = script;
      this.scriptState = ScriptLoadState.LOADING;
      container.appendChild(script);
    } catch (error) {
      this.detachActiveScriptHandlers();
      this.reportError(error);
      this.markScriptFailed();
    }
  }

  /** Flushes queued events on load, or re-cleans cookies if revoked mid-load. */
  private handleScriptLoad(script: GtagScriptElementLike): void {
    if (this.activeScript !== script) {
      return;
    }
    this.detachActiveScriptHandlers();
    if (this.destroyed) {
      return;
    }
    this.scriptState = ScriptLoadState.LOADED;
    if (this.consent !== true) {
      this.configSkippedWhileDisabled = true;
      this.pendingEvents.length = 0;
      this.expireAppAnalyticsCookies();
      return;
    }
    const queued = this.pendingEvents.splice(0, this.pendingEvents.length);
    for (const entry of queued) {
      this.emitSerializedEvent(entry);
    }
  }

  /** Marks script loading failed silently, removes dead node, and drops queue. */
  private handleScriptError(script: GtagScriptElementLike): void {
    if (this.activeScript !== script) {
      return;
    }
    this.detachActiveScriptHandlers();
    this.removeScriptBestEffort(script);
    if (this.destroyed) {
      return;
    }
    this.markScriptFailed();
  }

  /** Transitions to `FAILED` and discards queued pre-load events. */
  private markScriptFailed(): void {
    this.scriptState = ScriptLoadState.FAILED;
    this.pendingEvents.length = 0;
  }

  /** Best-effort removes a failed `<script>` node so retries do not accumulate. */
  private removeScriptBestEffort(script: GtagScriptElementLike): void {
    try {
      script.remove?.();
    } catch (error) {
      this.reportError(error);
    }
  }

  /** Detaches `onload`/`onerror` handlers on the active script without removing it. */
  private detachActiveScriptHandlers(): void {
    const script = this.activeScript;
    this.activeScript = null;
    if (script === null) {
      return;
    }
    try {
      script.onload = null;
      script.onerror = null;
    } catch (error) {
      this.reportError(error);
    }
  }

  /** Appends an event to the bounded pre-load FIFO queue (dropping oldest). */
  private enqueuePendingEvent(event: SerializedAnalyticsEvent): void {
    if (this.pendingEvents.length >= MAX_QUEUED_EVENTS) {
      this.pendingEvents.shift();
    }
    this.pendingEvents.push(event);
  }

  /** Emits one serialized event to `gtag`, omitting undefined params. */
  private emitSerializedEvent(event: SerializedAnalyticsEvent): void {
    if (event.params !== undefined) {
      this.safeCallGtag('event', event.name, event.params);
      return;
    }
    this.safeCallGtag('event', event.name);
  }

  /** Invokes `gtagFn` inside `try/catch`, returning whether the call succeeded. */
  private safeCallGtag(...args: readonly unknown[]): boolean {
    if (this.gtagFn === null) {
      return false;
    }
    try {
      this.gtagFn(...args);
      return true;
    } catch (error) {
      this.reportError(error);
      return false;
    }
  }

  /** Safely reads `documentTarget.cookie` once, returning `null` on failure. */
  private readCookieHeader(documentTarget: GtagDocumentTarget): string | null {
    try {
      const rawCookie = documentTarget.cookie;
      return typeof rawCookie === 'string' ? rawCookie : '';
    } catch (error) {
      this.reportError(error);
      return null;
    }
  }

  /** Writes one `document.cookie` directive best-effort inside its own catch. */
  private tryWriteCookie(
    documentTarget: GtagDocumentTarget,
    directive: string,
  ): void {
    try {
      documentTarget.cookie = directive;
    } catch (error) {
      this.reportError(error);
    }
  }

  /** Best-effort expires host-only `walls_and_tails_ga*` cookies if present. */
  private expireAppAnalyticsCookies(): void {
    const documentTarget = this.getDocumentTarget();
    if (documentTarget === null) {
      return;
    }
    const cookieHeader = this.readCookieHeader(documentTarget);
    if (cookieHeader === null) {
      return;
    }
    const location = readLocation(this.getWindowTarget());
    const directives = buildAnalyticsCookieExpirationDirectives({
      cookieHeader,
      pathname: readPathname(location),
      isHttps: isHttpsLocation(location),
    });
    for (const directive of directives) {
      this.tryWriteCookie(documentTarget, directive);
    }
  }
}

/** Creates a side-effect-free GA4 Consent Mode v2 browser `AnalyticsTracker`. */
export function createBrowserGtagTracker(
  options: CreateBrowserGtagTrackerOptions,
): AnalyticsTracker {
  return new BrowserGtagTracker(options);
}
