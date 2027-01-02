/**
 * Unit tests for the GA4 Consent Mode v2 browser adapter
 * (`src/analytics/browserGtagAdapter.ts`).
 */
import { afterEach, describe, expect, it } from 'bun:test';

import {
  createBrowserGtagTracker,
  GTAG_SCRIPT_BASE_URL,
  MAX_QUEUED_EVENTS,
} from './browserGtagAdapter';
import {
  AnalyticsEventName,
  AnalyticsTutorialOrigin,
  GameStartSource,
  type GtagDocumentTarget,
  type GtagLocationLike,
  type GtagScriptElementLike,
  type GtagWindowTarget,
} from './types';

const TEST_MEASUREMENT_ID = 'G-TEST123456';
const TEST_DISABLE_KEY = `ga-disable-${TEST_MEASUREMENT_ID}`;
const DEFAULT_HTTPS_LOCATION: GtagLocationLike = {
  href: 'https://walls-and-tails.j-zhivitsa.workers.dev/?utm_source=github&token=secret#play',
  protocol: 'https:',
  pathname: '/',
};

interface FakeScriptNode extends GtagScriptElementLike {
  async: boolean;
  src: string;
  onload: (() => void) | null;
  onerror: (() => void) | null;
}

interface FakeBrowserHost {
  readonly windowTarget: GtagWindowTarget;
  readonly documentTarget: GtagDocumentTarget;
  readonly appendedScripts: FakeScriptNode[];
  readonly cookieWrites: string[];
  readonly cookies: Map<string, string>;
}

interface CreateFakeBrowserHostOptions {
  readonly location?: GtagLocationLike;
  readonly initialCookies?: Readonly<Record<string, string>>;
  readonly useDocumentElementFallback?: boolean;
  readonly initialDataLayer?: unknown;
}

const savedGlobalDescriptors = new Map<
  string,
  PropertyDescriptor | undefined
>();

/** Replaces a global property for one test, restoring it in `afterEach`. */
function setGlobalProperty(
  key: string,
  descriptor: PropertyDescriptor | undefined,
): void {
  if (!savedGlobalDescriptors.has(key)) {
    savedGlobalDescriptors.set(
      key,
      Object.getOwnPropertyDescriptor(globalThis, key),
    );
  }
  if (descriptor) {
    Object.defineProperty(globalThis, key, descriptor);
  } else {
    Reflect.deleteProperty(globalThis, key);
  }
}

afterEach(() => {
  for (const [key, descriptor] of savedGlobalDescriptors.entries()) {
    if (descriptor) {
      Object.defineProperty(globalThis, key, descriptor);
    } else {
      Reflect.deleteProperty(globalThis, key);
    }
  }
  savedGlobalDescriptors.clear();
});

/** Creates an isolated fake `window` and `document` tracking scripts & cookies. */
function createFakeBrowserHost(
  options: CreateFakeBrowserHostOptions = {},
): FakeBrowserHost {
  const appendedScripts: FakeScriptNode[] = [];
  const cookieWrites: string[] = [];
  const cookies = new Map<string, string>(
    Object.entries(options.initialCookies ?? {}),
  );
  const container = {
    appendChild(node: GtagScriptElementLike) {
      appendedScripts.push(node as FakeScriptNode);
      return node;
    },
  };
  const windowTarget: GtagWindowTarget = {
    location: options.location ?? DEFAULT_HTTPS_LOCATION,
  };
  if (options.initialDataLayer !== undefined) {
    windowTarget.dataLayer = options.initialDataLayer;
  }

  const documentTarget: GtagDocumentTarget = {
    get cookie(): string {
      return Array.from(cookies.entries())
        .map(([name, value]) => `${name}=${value}`)
        .join('; ');
    },
    set cookie(directive: string) {
      cookieWrites.push(directive);
      const firstSegment = directive.split(';')[0] ?? '';
      const eqIdx = firstSegment.indexOf('=');
      const name =
        eqIdx === -1
          ? firstSegment.trim()
          : firstSegment.slice(0, eqIdx).trim();
      if (directive.includes('Max-Age=0')) {
        cookies.delete(name);
      } else if (eqIdx !== -1) {
        cookies.set(name, firstSegment.slice(eqIdx + 1).trim());
      }
    },
    head: options.useDocumentElementFallback ? null : container,
    documentElement: options.useDocumentElementFallback ? container : null,
    createElement(): GtagScriptElementLike {
      return {
        async: false,
        src: '',
        onload: null,
        onerror: null,
      };
    },
  };

  return {
    windowTarget,
    documentTarget,
    appendedScripts,
    cookieWrites,
    cookies,
  };
}

/** Converts a `dataLayer` entry (`IArguments`) into a plain array for assertions. */
function toArgArray(entry: unknown): unknown[] {
  return Array.from(entry as ArrayLike<unknown>);
}

/** Reads `windowTarget.dataLayer` as a readonly array of raw entries. */
function readDataLayer(windowTarget: GtagWindowTarget): readonly unknown[] {
  return Array.isArray(windowTarget.dataLayer) ? windowTarget.dataLayer : [];
}

describe('createBrowserGtagTracker', () => {
  it('rejects invalid Measurement IDs with RangeError at construction', () => {
    expect(() =>
      createBrowserGtagTracker({ measurementId: 'UA-12345-1' }),
    ).toThrow(RangeError);
    expect(() =>
      createBrowserGtagTracker({ measurementId: ' g-test1234 ' }),
    ).toThrow(RangeError);
  });

  it('performs zero DOM, cookie, or window writes during construction or before consent', () => {
    const host = createFakeBrowserHost({
      initialCookies: { walls_and_tails_ga: 'GA1.1.stale' },
    });
    const tracker = createBrowserGtagTracker({
      measurementId: TEST_MEASUREMENT_ID,
      windowTarget: host.windowTarget,
      documentTarget: host.documentTarget,
    });

    expect(host.windowTarget.dataLayer).toBeUndefined();
    expect(host.windowTarget[TEST_DISABLE_KEY]).toBeUndefined();
    expect(host.appendedScripts).toHaveLength(0);
    expect(host.cookieWrites).toHaveLength(0);

    // Events tracked before opt-in are dropped immediately (never buffered).
    tracker.track({ name: AnalyticsEventName.LEADERBOARD_OPEN });
    expect(host.windowTarget.dataLayer).toBeUndefined();
    expect(host.appendedScripts).toHaveLength(0);
  });

  it('runs boot-time cookie cleanup on setConsent(false) without creating dataLayer or injecting gtag.js', () => {
    const host = createFakeBrowserHost({
      initialCookies: {
        walls_and_tails_ga: 'GA1.1.123',
        walls_and_tails_ga_TEST123456: 'GS1.1.456',
        unrelated_cookie: 'keep',
      },
    });
    const tracker = createBrowserGtagTracker({
      measurementId: TEST_MEASUREMENT_ID,
      windowTarget: host.windowTarget,
      documentTarget: host.documentTarget,
    });

    tracker.setConsent(/* granted= */ false);

    expect(host.windowTarget[TEST_DISABLE_KEY]).toBe(true);
    expect(host.windowTarget.dataLayer).toBeUndefined();
    expect(host.appendedScripts).toHaveLength(0);
    expect(host.cookies.has('walls_and_tails_ga')).toBe(false);
    expect(host.cookies.has('walls_and_tails_ga_TEST123456')).toBe(false);
    expect(host.cookies.get('unrelated_cookie')).toBe('keep');

    // Repeated setConsent(false) is an idempotent no-op.
    const writeCountAfterFirst = host.cookieWrites.length;
    tracker.setConsent(/* granted= */ false);
    expect(host.cookieWrites).toHaveLength(writeCountAfterFirst);
  });

  it('initializes Basic Consent Mode v2 with IArguments entries, scoped config, utm_*-only page_location, and single script load', () => {
    const host = createFakeBrowserHost({
      initialDataLayer: 'corrupt-non-array',
      useDocumentElementFallback: true,
    });
    const tracker = createBrowserGtagTracker({
      measurementId: TEST_MEASUREMENT_ID,
      windowTarget: host.windowTarget,
      documentTarget: host.documentTarget,
    });

    tracker.setConsent(/* granted= */ true);
    // Repeated setConsent(true) is a no-op (no duplicate page_view or script).
    tracker.setConsent(/* granted= */ true);

    expect(host.windowTarget[TEST_DISABLE_KEY]).toBe(false);
    expect(host.appendedScripts).toHaveLength(1);
    const script = host.appendedScripts[0]!;
    expect(script.async).toBe(true);
    expect(script.src).toBe(
      `${GTAG_SCRIPT_BASE_URL}?id=${TEST_MEASUREMENT_ID}`,
    );

    const layer = readDataLayer(host.windowTarget);
    expect(layer).toHaveLength(4);
    for (const entry of layer) {
      expect(Object.prototype.toString.call(entry)).toBe('[object Arguments]');
    }

    expect(toArgArray(layer[0])).toEqual([
      'consent',
      'default',
      {
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied',
        analytics_storage: 'denied',
      },
    ]);
    expect(toArgArray(layer[1])).toEqual([
      'consent',
      'update',
      {
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied',
        analytics_storage: 'granted',
      },
    ]);
    const jsArgs = toArgArray(layer[2]);
    expect(jsArgs[0]).toBe('js');
    expect(jsArgs[1]).toBeInstanceOf(Date);
    expect(toArgArray(layer[3])).toEqual([
      'config',
      TEST_MEASUREMENT_ID,
      {
        send_page_view: true,
        allow_google_signals: false,
        allow_ad_personalization_signals: false,
        cookie_domain: 'none',
        cookie_prefix: 'walls_and_tails',
        cookie_flags: 'SameSite=Lax;Secure',
        page_location:
          'https://walls-and-tails.j-zhivitsa.workers.dev/?utm_source=github',
      },
    ]);
  });

  it('uses SameSite=Lax without Secure on HTTP origins', () => {
    const host = createFakeBrowserHost({
      location: {
        href: 'http://127.0.0.1:4173/',
        protocol: 'http:',
        pathname: '/',
      },
    });
    const tracker = createBrowserGtagTracker({
      measurementId: TEST_MEASUREMENT_ID,
      windowTarget: host.windowTarget,
      documentTarget: host.documentTarget,
    });

    tracker.setConsent(/* granted= */ true);
    const configArgs = toArgArray(readDataLayer(host.windowTarget)[3]);
    expect((configArgs[2] as Record<string, unknown>).cookie_flags).toBe(
      'SameSite=Lax',
    );
  });

  it('buffers up to MAX_QUEUED_EVENTS (drop-oldest) while loading and flushes FIFO on onload', () => {
    const host = createFakeBrowserHost();
    const tracker = createBrowserGtagTracker({
      measurementId: TEST_MEASUREMENT_ID,
      windowTarget: host.windowTarget,
      documentTarget: host.documentTarget,
    });

    tracker.setConsent(/* granted= */ true);
    const totalTracked = MAX_QUEUED_EVENTS + 5;
    for (let i = 1; i <= totalTracked; i += 1) {
      tracker.track({
        name: AnalyticsEventName.TUTORIAL_SKIP,
        origin: AnalyticsTutorialOrigin.MENU_REPLAY,
        boardNumber: i,
      });
    }

    // Nothing beyond the 4 init commands is pushed into dataLayer before onload.
    expect(readDataLayer(host.windowTarget)).toHaveLength(4);

    // Simulate gtag.js rebinding dataLayer.push before onload fires.
    const livePushes: unknown[][] = [];
    const layer = host.windowTarget.dataLayer as unknown[];
    layer.push = (...items: unknown[]) => {
      for (const item of items) {
        livePushes.push(toArgArray(item));
      }
      return Array.prototype.push.apply(layer, items);
    };

    host.appendedScripts[0]!.onload?.();

    expect(livePushes).toHaveLength(MAX_QUEUED_EVENTS);
    expect(livePushes[0]).toEqual([
      'event',
      AnalyticsEventName.TUTORIAL_SKIP,
      { origin: AnalyticsTutorialOrigin.MENU_REPLAY, board_number: 6 },
    ]);
    expect(livePushes[MAX_QUEUED_EVENTS - 1]).toEqual([
      'event',
      AnalyticsEventName.TUTORIAL_SKIP,
      {
        origin: AnalyticsTutorialOrigin.MENU_REPLAY,
        board_number: totalTracked,
      },
    ]);

    // Post-load events emit immediately (omitting undefined params).
    tracker.track({ name: AnalyticsEventName.GAME_CONTINUE });
    tracker.track({
      name: AnalyticsEventName.GAME_START,
      source: GameStartSource.HUD_RELOAD,
    });
    expect(livePushes.at(-2)).toEqual([
      'event',
      AnalyticsEventName.GAME_CONTINUE,
    ]);
    expect(livePushes.at(-1)).toEqual([
      'event',
      AnalyticsEventName.GAME_START,
      { source: GameStartSource.HUD_RELOAD },
    ]);
  });

  it('sets ga-disable BEFORE consent update denied on revoke, clears queue & app cookies, and re-grants cleanly without duplicate init', () => {
    const host = createFakeBrowserHost({
      initialCookies: {
        walls_and_tails_ga: 'GA1.1.111',
        walls_and_tails_ga_TEST123456: 'GS1.1.222',
        _ga: 'sibling-app',
      },
    });
    const tracker = createBrowserGtagTracker({
      measurementId: TEST_MEASUREMENT_ID,
      windowTarget: host.windowTarget,
      documentTarget: host.documentTarget,
    });

    tracker.setConsent(/* granted= */ true);
    host.appendedScripts[0]!.onload?.();

    // Observe the value of `ga-disable` at the exact instant `consent update denied` pushes.
    let gaDisableDuringRevokePush: unknown = undefined;
    const layer = host.windowTarget.dataLayer as unknown[];
    const originalPush = layer.push.bind(layer);
    layer.push = (...items: unknown[]) => {
      gaDisableDuringRevokePush = host.windowTarget[TEST_DISABLE_KEY];
      return originalPush(...items);
    };

    tracker.setConsent(/* granted= */ false);

    expect(gaDisableDuringRevokePush).toBe(true);
    expect(host.windowTarget[TEST_DISABLE_KEY]).toBe(true);
    expect(toArgArray(layer[4])).toEqual([
      'consent',
      'update',
      {
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied',
        analytics_storage: 'denied',
      },
    ]);
    expect(host.cookies.has('walls_and_tails_ga')).toBe(false);
    expect(host.cookies.has('walls_and_tails_ga_TEST123456')).toBe(false);
    expect(host.cookies.get('_ga')).toBe('sibling-app');

    // Events tracked while revoked are dropped.
    tracker.track({ name: AnalyticsEventName.BOARD_GUIDE_OPEN });
    expect(layer).toHaveLength(5);

    // Same-session re-grant clears ga-disable first, pushes ONLY consent update
    // granted (no duplicate default/js/config/page_view/script), and resumes events.
    let gaDisableDuringRegrantPush: unknown = undefined;
    layer.push = (...items: unknown[]) => {
      gaDisableDuringRegrantPush = host.windowTarget[TEST_DISABLE_KEY];
      return originalPush(...items);
    };

    tracker.setConsent(/* granted= */ true);

    expect(gaDisableDuringRegrantPush).toBe(false);
    expect(host.windowTarget[TEST_DISABLE_KEY]).toBe(false);
    expect(host.appendedScripts).toHaveLength(1);
    expect(toArgArray(layer[5])).toEqual([
      'consent',
      'update',
      {
        ad_storage: 'denied',
        ad_user_data: 'denied',
        ad_personalization: 'denied',
        analytics_storage: 'granted',
      },
    ]);

    tracker.track({ name: AnalyticsEventName.LEADERBOARD_OPEN });
    expect(toArgArray(layer[6])).toEqual([
      'event',
      AnalyticsEventName.LEADERBOARD_OPEN,
    ]);
  });

  it('keeps in-flight script attached on mid-load revoke, drops queued events, and re-cleans cookies on late onload', () => {
    const host = createFakeBrowserHost();
    const tracker = createBrowserGtagTracker({
      measurementId: TEST_MEASUREMENT_ID,
      windowTarget: host.windowTarget,
      documentTarget: host.documentTarget,
    });

    tracker.setConsent(/* granted= */ true);
    tracker.track({ name: AnalyticsEventName.LEADERBOARD_OPEN });
    const inFlightScript = host.appendedScripts[0]!;

    // Revoke before gtag.js finishes downloading.
    tracker.setConsent(/* granted= */ false);
    expect(inFlightScript.onload).not.toBeNull();

    // Simulate late script evaluation writing cookies right before onload fires.
    host.cookies.set('walls_and_tails_ga', 'GA1.1.late');
    host.cookies.set('unrelated', 'keep');
    inFlightScript.onload?.();

    // Queued event must NOT flush, and late cookies must be expired.
    const layer = readDataLayer(host.windowTarget);
    const eventEntries = layer.filter(
      (entry) => toArgArray(entry)[0] === 'event',
    );
    expect(eventEntries).toHaveLength(0);
    expect(host.cookies.has('walls_and_tails_ga')).toBe(false);
    expect(host.cookies.get('unrelated')).toBe('keep');

    // Re-granting after late load does NOT inject a second <script>.
    tracker.setConsent(/* granted= */ true);
    expect(host.appendedScripts).toHaveLength(1);
  });

  it('drops events after script load failure and retries script injection once on explicit re-grant', () => {
    const host = createFakeBrowserHost();
    const tracker = createBrowserGtagTracker({
      measurementId: TEST_MEASUREMENT_ID,
      windowTarget: host.windowTarget,
      documentTarget: host.documentTarget,
    });

    tracker.setConsent(/* granted= */ true);
    tracker.track({ name: AnalyticsEventName.GAME_CONTINUE });
    const firstScript = host.appendedScripts[0]!;
    firstScript.onerror?.();

    // Events tracked while scriptFailed are dropped silently.
    tracker.track({ name: AnalyticsEventName.BOARD_GUIDE_OPEN });
    expect(readDataLayer(host.windowTarget)).toHaveLength(4);

    // Explicit revoke -> re-grant injects a fresh script once and flushes new events on load.
    tracker.setConsent(/* granted= */ false);
    tracker.setConsent(/* granted= */ true);
    expect(host.appendedScripts).toHaveLength(2);

    tracker.track({ name: AnalyticsEventName.LEADERBOARD_OPEN });
    host.appendedScripts[1]!.onload?.();

    const layer = readDataLayer(host.windowTarget);
    const eventEntries = layer
      .map(toArgArray)
      .filter((args) => args[0] === 'event');
    expect(eventEntries).toEqual([
      ['event', AnalyticsEventName.LEADERBOARD_OPEN],
    ]);
  });

  it('tears down idempotently in destroy() without deleting cookies and ignores subsequent calls', () => {
    const host = createFakeBrowserHost({
      initialCookies: { walls_and_tails_ga: 'GA1.1.keep' },
    });
    const tracker = createBrowserGtagTracker({
      measurementId: TEST_MEASUREMENT_ID,
      windowTarget: host.windowTarget,
      documentTarget: host.documentTarget,
    });

    tracker.setConsent(/* granted= */ true);
    tracker.track({ name: AnalyticsEventName.GAME_CONTINUE });
    const script = host.appendedScripts[0]!;

    tracker.destroy();
    tracker.destroy();

    expect(host.windowTarget[TEST_DISABLE_KEY]).toBe(true);
    expect(script.onload).toBeNull();
    expect(script.onerror).toBeNull();
    expect(host.cookies.get('walls_and_tails_ga')).toBe('GA1.1.keep');
    expect(host.cookieWrites).toHaveLength(0);

    // Further consent changes and events are ignored.
    const layerLenBefore = readDataLayer(host.windowTarget).length;
    tracker.setConsent(/* granted= */ false);
    tracker.setConsent(/* granted= */ true);
    tracker.track({ name: AnalyticsEventName.LEADERBOARD_OPEN });
    expect(readDataLayer(host.windowTarget)).toHaveLength(layerLenBefore);
    expect(host.cookies.get('walls_and_tails_ga')).toBe('GA1.1.keep');
  });

  it('tolerates null, missing, and throwing DOM/window globals safely', () => {
    const throwingWindow = {} as GtagWindowTarget;
    Object.defineProperty(throwingWindow, 'location', {
      get() {
        throw new Error('location blocked');
      },
    });
    Object.defineProperty(throwingWindow, 'dataLayer', {
      get() {
        throw new Error('dataLayer blocked');
      },
      set() {
        throw new Error('dataLayer readonly');
      },
    });
    const throwingDoc = {
      head: {
        appendChild() {
          throw new Error('appendChild blocked');
        },
      },
      createElement() {
        throw new Error('createElement blocked');
      },
    } as unknown as GtagDocumentTarget;
    Object.defineProperty(throwingDoc, 'cookie', {
      get() {
        throw new Error('cookie blocked');
      },
      set() {
        throw new Error('cookie readonly');
      },
    });

    const tracker = createBrowserGtagTracker({
      measurementId: TEST_MEASUREMENT_ID,
      windowTarget: throwingWindow,
      documentTarget: throwingDoc,
    });
    expect(() => tracker.setConsent(/* granted= */ true)).not.toThrow();
    expect(() =>
      tracker.track({ name: AnalyticsEventName.GAME_CONTINUE }),
    ).not.toThrow();
    expect(() => tracker.setConsent(/* granted= */ false)).not.toThrow();
    expect(() => tracker.destroy()).not.toThrow();

    const nullTargetTracker = createBrowserGtagTracker({
      measurementId: TEST_MEASUREMENT_ID,
      windowTarget: null,
      documentTarget: null,
    });
    expect(() =>
      nullTargetTracker.setConsent(/* granted= */ true),
    ).not.toThrow();
    expect(() =>
      nullTargetTracker.setConsent(/* granted= */ false),
    ).not.toThrow();
    expect(() => nullTargetTracker.destroy()).not.toThrow();

    setGlobalProperty('window', {
      get: () => {
        throw new Error('window blocked');
      },
      configurable: true,
    });
    setGlobalProperty('document', {
      get: () => {
        throw new Error('document blocked');
      },
      configurable: true,
    });
    const globalTracker = createBrowserGtagTracker({
      measurementId: TEST_MEASUREMENT_ID,
    });
    expect(() => globalTracker.setConsent(/* granted= */ true)).not.toThrow();
    expect(() => globalTracker.setConsent(/* granted= */ false)).not.toThrow();
    expect(() => globalTracker.destroy()).not.toThrow();
  });

  it('works against default Happy DOM globals when targets are omitted', () => {
    const tracker = createBrowserGtagTracker({
      measurementId: TEST_MEASUREMENT_ID,
    });
    expect(() => tracker.setConsent(/* granted= */ false)).not.toThrow();
    expect(() => tracker.destroy()).not.toThrow();
  });
});
