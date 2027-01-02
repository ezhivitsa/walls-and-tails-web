/**
 * Pure unit tests for Measurement ID validation, canonical UTM `page_location`
 * and origin-only `page_referrer` sanitization, GA4 event serialization, and
 * app-prefixed cookie cleanup builders (`src/analytics/config.ts`).
 */
import { describe, expect, it } from 'bun:test';

import {
  ANALYTICS_COOKIE_PREFIX,
  buildAnalyticsCookieExpirationDirectives,
  parseMeasurementId,
  sanitizePageLocation,
  sanitizePageReferrer,
  serializeAnalyticsEvent,
} from './config';
import {
  type AnalyticsEvent,
  AnalyticsEventName,
  AnalyticsTutorialOrigin,
  GameStartSource,
  type GtagLocationLike,
} from './types';

const VALID_IDS: readonly string[] = [
  'G-ABCD',
  'G-1234567890',
  'G-A1B2C3D4E5',
  'G-ABCDEFGHIJ0123456789',
];

const INVALID_IDS: readonly (string | undefined)[] = [
  undefined,
  '',
  '   ',
  ' G-ABCD1234',
  'G-ABCD1234 ',
  'g-abcd1234',
  'G-abcd1234',
  'G-ABC',
  'G-ABCDEFGHIJ01234567890',
  'UA-123456-1',
  'GT-ABCD1234',
  'G-ABCD_1234',
  'G-ABCD-1234',
  '"G-ABCD1234"',
  'G-ABCD1234?foo=1',
  'G-ABCD1234#hash',
  'G-ABCD1234&x=1',
  'G-ABCD1234"><script>',
];

describe('parseMeasurementId', () => {
  for (const id of VALID_IDS) {
    it(`accepts valid GA4 Measurement ID ${id}`, () => {
      expect(parseMeasurementId(id)).toBe(id);
    });
  }

  for (const raw of INVALID_IDS) {
    it(`rejects invalid Measurement ID ${JSON.stringify(raw)}`, () => {
      expect(parseMeasurementId(raw)).toBeNull();
    });
  }
});

describe('sanitizePageLocation', () => {
  it('keeps only canonical lowercase GA4 utm params, deduplicates, and strips PII/non-utm/hash', () => {
    const overlong = 'a'.repeat(201);
    expect(
      sanitizePageLocation({
        href: `https://walls-and-tails.j-zhivitsa.workers.dev/?foo=bar&utm_source=github&utm_source=dup&token=secret&utm_email=player%40example.com&utm_=empty&utm_medium=readme&UTM_CAMPAIGN=launch&utm_term=&utm_content=${overlong}#section`,
        protocol: 'https:',
        pathname: '/',
      }),
    ).toBe(
      'https://walls-and-tails.j-zhivitsa.workers.dev/?utm_source=github&utm_medium=readme&utm_campaign=launch',
    );
  });

  it('drops query string cleanly when no canonical utm parameters are present', () => {
    expect(
      sanitizePageLocation({
        href: 'https://walls-and-tails.j-zhivitsa.workers.dev/play/?debug=1&email=a@b.com&utm_custom=foo#top',
        protocol: 'https:',
        pathname: '/play/',
      }),
    ).toBe('https://walls-and-tails.j-zhivitsa.workers.dev/play/');
  });

  it('returns undefined on missing, malformed, non-http(s), or throwing location.href getters', () => {
    expect(sanitizePageLocation(null)).toBeUndefined();
    expect(sanitizePageLocation(undefined)).toBeUndefined();
    expect(
      sanitizePageLocation({
        href: 'not a valid url',
        protocol: 'https:',
        pathname: '/',
      }),
    ).toBeUndefined();
    expect(
      sanitizePageLocation({
        href: 'about:blank',
        protocol: 'about:',
        pathname: 'blank',
      }),
    ).toBeUndefined();

    const throwingLocation: GtagLocationLike = {
      get href(): string {
        throw new Error('location.href blocked');
      },
      protocol: 'https:',
      pathname: '/',
    };
    expect(sanitizePageLocation(throwingLocation)).toBeUndefined();
  });
});

describe('sanitizePageReferrer', () => {
  it('returns undefined when referrer is absent or empty', () => {
    expect(sanitizePageReferrer(undefined)).toBeUndefined();
    expect(sanitizePageReferrer(null)).toBeUndefined();
    expect(sanitizePageReferrer('')).toBeUndefined();
  });

  it('reduces http(s) referrers to origin with trailing slash, stripping path, query, hash, and userinfo', () => {
    expect(
      sanitizePageReferrer(
        'https://user:pass@walls-and-tails.j-zhivitsa.workers.dev/play?token=secret#hash',
      ),
    ).toBe('https://walls-and-tails.j-zhivitsa.workers.dev/');
    expect(
      sanitizePageReferrer('http://localhost:4173/sub/page?email=a@b.com'),
    ).toBe('http://localhost:4173/');
  });

  it('returns empty string override for non-empty malformed or non-http(s) referrers', () => {
    expect(sanitizePageReferrer('not-a-url')).toBe('');
    expect(sanitizePageReferrer('javascript:alert(1)')).toBe('');
  });
});

describe('serializeAnalyticsEvent', () => {
  it('serializes all 8 coarse gameplay events to GA4 snake_case payloads', () => {
    expect(
      serializeAnalyticsEvent({
        name: AnalyticsEventName.GAME_START,
        source: GameStartSource.MENU_NEW_GAME,
      }),
    ).toEqual({
      name: AnalyticsEventName.GAME_START,
      params: { start_source: GameStartSource.MENU_NEW_GAME },
    });

    expect(
      serializeAnalyticsEvent({ name: AnalyticsEventName.GAME_CONTINUE }),
    ).toEqual({ name: AnalyticsEventName.GAME_CONTINUE });

    expect(
      serializeAnalyticsEvent({
        name: AnalyticsEventName.GAME_OVER,
        score: 145,
        captures: 9,
        bestStreak: 4,
        round: 12,
        wallsCount: 15,
        startSteps: 4,
      }),
    ).toEqual({
      name: AnalyticsEventName.GAME_OVER,
      params: {
        score: 145,
        captures: 9,
        best_streak: 4,
        round: 12,
        walls_count: 15,
        start_steps: 4,
      },
    });

    expect(
      serializeAnalyticsEvent({
        name: AnalyticsEventName.TUTORIAL_BEGIN,
        origin: AnalyticsTutorialOrigin.FIRST_RUN_NEW_GAME,
      }),
    ).toEqual({
      name: AnalyticsEventName.TUTORIAL_BEGIN,
      params: { origin: AnalyticsTutorialOrigin.FIRST_RUN_NEW_GAME },
    });

    expect(
      serializeAnalyticsEvent({
        name: AnalyticsEventName.TUTORIAL_COMPLETE,
        origin: AnalyticsTutorialOrigin.MENU_REPLAY,
      }),
    ).toEqual({
      name: AnalyticsEventName.TUTORIAL_COMPLETE,
      params: { origin: AnalyticsTutorialOrigin.MENU_REPLAY },
    });

    expect(
      serializeAnalyticsEvent({
        name: AnalyticsEventName.TUTORIAL_SKIP,
        origin: AnalyticsTutorialOrigin.FIRST_RUN_NEW_GAME,
        boardNumber: 2,
      }),
    ).toEqual({
      name: AnalyticsEventName.TUTORIAL_SKIP,
      params: {
        origin: AnalyticsTutorialOrigin.FIRST_RUN_NEW_GAME,
        board_number: 2,
      },
    });

    expect(
      serializeAnalyticsEvent({ name: AnalyticsEventName.BOARD_GUIDE_OPEN }),
    ).toEqual({ name: AnalyticsEventName.BOARD_GUIDE_OPEN });

    expect(
      serializeAnalyticsEvent({ name: AnalyticsEventName.LEADERBOARD_OPEN }),
    ).toEqual({ name: AnalyticsEventName.LEADERBOARD_OPEN });
  });

  it('throws RangeError containing serialized details on unexpected event names', () => {
    expect(() =>
      serializeAnalyticsEvent({
        name: 'unknown_event',
      } as unknown as AnalyticsEvent),
    ).toThrow(RangeError);
    expect(() =>
      serializeAnalyticsEvent({
        name: 'unknown_event',
      } as unknown as AnalyticsEvent),
    ).toThrow(/unknown_event/);
  });
});

describe('buildAnalyticsCookieExpirationDirectives', () => {
  it('targets only walls_and_tails_ga and walls_and_tails_ga_* cookies and preserves unrelated cookies', () => {
    expect(ANALYTICS_COOKIE_PREFIX).toBe('walls_and_tails');
    const cookieHeader = [
      '_ga=GA1.1.other',
      'walls_and_tails_ga=GA1.1.123',
      'walls_and_tails_ga_TEST1234=GS1.1.456',
      'walls_and_tails_gafoo=unrelated',
      'walls_and_tails_other=1',
      'g_state=auth',
      'walls_and_tails_ga=duplicate',
    ].join('; ');

    expect(
      buildAnalyticsCookieExpirationDirectives({
        cookieHeader,
        pathname: '/',
        isHttps: true,
      }),
    ).toEqual([
      'walls_and_tails_ga=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/; SameSite=Lax; Secure',
      'walls_and_tails_ga_TEST1234=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/; SameSite=Lax; Secure',
    ]);
  });

  it('omits Secure on HTTP and walks ancestor directory variants when nested', () => {
    expect(
      buildAnalyticsCookieExpirationDirectives({
        cookieHeader: 'walls_and_tails_ga=GA1.1.1',
        pathname: '/a/b/index.html',
        isHttps: false,
      }),
    ).toEqual([
      'walls_and_tails_ga=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/; SameSite=Lax',
      'walls_and_tails_ga=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/a; SameSite=Lax',
      'walls_and_tails_ga=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/a/; SameSite=Lax',
      'walls_and_tails_ga=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/a/b; SameSite=Lax',
      'walls_and_tails_ga=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/a/b/; SameSite=Lax',
    ]);
  });

  it('falls back strictly to Path=/ when pathname contains semicolons or control chars', () => {
    expect(
      buildAnalyticsCookieExpirationDirectives({
        cookieHeader: 'walls_and_tails_ga=GA1.1.1',
        pathname: '/play;Max-Age=999999/index.html',
        isHttps: true,
      }),
    ).toEqual([
      'walls_and_tails_ga=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/; SameSite=Lax; Secure',
    ]);
    expect(
      buildAnalyticsCookieExpirationDirectives({
        cookieHeader: 'walls_and_tails_ga=GA1.1.1',
        pathname: '/play\r\n/index.html',
        isHttps: true,
      }),
    ).toEqual([
      'walls_and_tails_ga=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/; SameSite=Lax; Secure',
    ]);
  });

  it('returns zero directives when no matching analytics cookies exist', () => {
    expect(
      buildAnalyticsCookieExpirationDirectives({
        cookieHeader: '',
        pathname: '/',
        isHttps: true,
      }),
    ).toEqual([]);
    expect(
      buildAnalyticsCookieExpirationDirectives({
        cookieHeader: '_ga=1; session=abc; walls_and_tails_theme=dark',
        pathname: '/',
        isHttps: true,
      }),
    ).toEqual([]);
  });
});
