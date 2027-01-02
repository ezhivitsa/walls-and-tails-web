/**
 * Pure unit tests for Measurement ID validation, `utm_*`-only `page_location`
 * sanitization, GA4 event serialization, and app-prefixed cookie cleanup
 * builders (`src/analytics/config.ts`).
 */
import { describe, expect, it } from 'bun:test';

import {
  ANALYTICS_COOKIE_PREFIX,
  buildAnalyticsCookieExpirationDirectives,
  parseMeasurementId,
  sanitizePageLocation,
  serializeAnalyticsEvent,
} from './config';
import {
  type AnalyticsEvent,
  AnalyticsEventName,
  AnalyticsTutorialOrigin,
  GameStartSource,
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
  it('strips hash fragments and non-utm query parameters while preserving utm_* params', () => {
    expect(
      sanitizePageLocation({
        href: 'https://walls-and-tails.j-zhivitsa.workers.dev/?foo=bar&utm_source=github&token=secret&utm_medium=readme&UTM_CAMPAIGN=launch#section',
        protocol: 'https:',
        pathname: '/',
      }),
    ).toBe(
      'https://walls-and-tails.j-zhivitsa.workers.dev/?utm_source=github&utm_medium=readme&UTM_CAMPAIGN=launch',
    );
  });

  it('drops query string cleanly when no utm_* parameters are present', () => {
    expect(
      sanitizePageLocation({
        href: 'https://walls-and-tails.j-zhivitsa.workers.dev/play/?debug=1&email=a@b.com#top',
        protocol: 'https:',
        pathname: '/play/',
      }),
    ).toBe('https://walls-and-tails.j-zhivitsa.workers.dev/play/');
  });

  it('returns undefined on missing, malformed, or non-http(s) URLs', () => {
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
      params: { source: GameStartSource.MENU_NEW_GAME },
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

  it('throws RangeError on unexpected event names', () => {
    expect(() =>
      serializeAnalyticsEvent({
        name: 'unknown_event',
      } as unknown as AnalyticsEvent),
    ).toThrow(RangeError);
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
      buildAnalyticsCookieExpirationDirectives(
        cookieHeader,
        '/',
        /* isHttps= */ true,
      ),
    ).toEqual([
      'walls_and_tails_ga=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/; SameSite=Lax; Secure',
      'walls_and_tails_ga_TEST1234=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/; SameSite=Lax; Secure',
    ]);
  });

  it('omits Secure on HTTP and includes subpath directory variants when nested', () => {
    expect(
      buildAnalyticsCookieExpirationDirectives(
        'walls_and_tails_ga=GA1.1.1',
        '/play/index.html',
        /* isHttps= */ false,
      ),
    ).toEqual([
      'walls_and_tails_ga=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/; SameSite=Lax',
      'walls_and_tails_ga=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/play; SameSite=Lax',
      'walls_and_tails_ga=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/play/; SameSite=Lax',
    ]);
  });

  it('returns zero directives when no matching analytics cookies exist', () => {
    expect(
      buildAnalyticsCookieExpirationDirectives('', '/', /* isHttps= */ true),
    ).toEqual([]);
    expect(
      buildAnalyticsCookieExpirationDirectives(
        '_ga=1; session=abc; walls_and_tails_theme=dark',
        '/',
        /* isHttps= */ true,
      ),
    ).toEqual([]);
  });
});
