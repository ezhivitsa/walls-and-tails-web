/**
 * Pure Measurement ID validation, `utm_*`-only `page_location` sanitization,
 * GA4 `snake_case` event serialization, and app-prefixed cookie cleanup
 * builders (`src/analytics/config.ts`).
 */
import {
  type AnalyticsEvent,
  AnalyticsEventName,
  type GtagLocationLike,
  type SerializedAnalyticsEvent,
} from './types';

/** Strict GA4 Measurement ID syntax (`G-` followed by 4–20 uppercase alnum). */
const MEASUREMENT_ID_RE = /^G-[A-Z0-9]{4,20}$/;

/** Case-insensitive prefix allowlisting standard UTM attribution parameters. */
const UTM_PARAM_PREFIX = 'utm_';

/** App-scoped GA4 cookie prefix matching storage and cache naming. */
export const ANALYTICS_COOKIE_PREFIX = 'walls_and_tails';

/** Primary GA4 client-ID cookie name emitted with `ANALYTICS_COOKIE_PREFIX`. */
const PRIMARY_GA_COOKIE_NAME = `${ANALYTICS_COOKIE_PREFIX}_ga`;

/** Prefix for GA4 stream-specific session cookies (`walls_and_tails_ga_*`). */
const STREAM_GA_COOKIE_PREFIX = `${PRIMARY_GA_COOKIE_NAME}_`;

/** Epoch expiration string used to delete host-only analytics cookies. */
const COOKIE_EPOCH_EXPIRY = 'Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT';

/**
 * Validates a raw GA4 Measurement ID strictly against `/^G-[A-Z0-9]{4,20}$/`
 * with zero trimming or case-folding.
 *
 * Returns `null` when `raw` is unset, empty, contains whitespace or lowercase
 * characters, or fails the strict GA4 format, ensuring Vite's literal env
 * string matches bundle verification byte-for-byte.
 */
export function parseMeasurementId(raw: string | undefined): string | null {
  if (typeof raw !== 'string' || !MEASUREMENT_ID_RE.test(raw)) {
    return null;
  }
  return raw;
}

/**
 * Sanitizes a browser URL for GA4 `page_location` by stripping hash fragments
 * and keeping strictly `utm_*` query parameters (dropping all other query
 * parameters, including test parameters and accidental PII).
 */
export function sanitizePageLocation(
  location: GtagLocationLike | null | undefined,
): string | undefined {
  if (!location || typeof location.href !== 'string') {
    return undefined;
  }
  try {
    const parsed = new URL(location.href);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return undefined;
    }
    const filteredParams = new URLSearchParams();
    for (const [key, value] of parsed.searchParams.entries()) {
      if (key.toLowerCase().startsWith(UTM_PARAM_PREFIX)) {
        filteredParams.append(key, value);
      }
    }
    const query = filteredParams.toString();
    const base = `${parsed.origin}${parsed.pathname}`;
    return query.length > 0 ? `${base}?${query}` : base;
  } catch {
    return undefined;
  }
}

/** Serializes a typed domain `AnalyticsEvent` into a GA4 `snake_case` payload. */
export function serializeAnalyticsEvent(
  event: AnalyticsEvent,
): SerializedAnalyticsEvent {
  switch (event.name) {
    case AnalyticsEventName.GAME_START:
      return {
        name: event.name,
        params: { source: event.source },
      };
    case AnalyticsEventName.GAME_CONTINUE:
    case AnalyticsEventName.BOARD_GUIDE_OPEN:
    case AnalyticsEventName.LEADERBOARD_OPEN:
      return { name: event.name };
    case AnalyticsEventName.GAME_OVER:
      return {
        name: event.name,
        params: {
          score: event.score,
          captures: event.captures,
          best_streak: event.bestStreak,
          round: event.round,
          walls_count: event.wallsCount,
          start_steps: event.startSteps,
        },
      };
    case AnalyticsEventName.TUTORIAL_BEGIN:
    case AnalyticsEventName.TUTORIAL_COMPLETE:
      return {
        name: event.name,
        params: { origin: event.origin },
      };
    case AnalyticsEventName.TUTORIAL_SKIP:
      return {
        name: event.name,
        params: {
          origin: event.origin,
          board_number: event.boardNumber,
        },
      };
    default: {
      const unexpected: never = event;
      throw new RangeError(`Unexpected analytics event: ${String(unexpected)}`);
    }
  }
}

/** Reports whether a cookie name belongs strictly to this app's GA4 prefix. */
function isAppAnalyticsCookieName(name: string): boolean {
  return (
    name === PRIMARY_GA_COOKIE_NAME || name.startsWith(STREAM_GA_COOKIE_PREFIX)
  );
}

/** Extracts unique app-prefixed GA4 cookie names from a `document.cookie` header. */
function parseAppAnalyticsCookieNames(cookieHeader: string): readonly string[] {
  if (cookieHeader.length === 0) {
    return [];
  }
  const matched = new Set<string>();
  for (const segment of cookieHeader.split(';')) {
    const equalsIndex = segment.indexOf('=');
    const rawName =
      equalsIndex === -1
        ? segment.trim()
        : segment.slice(0, equalsIndex).trim();
    if (isAppAnalyticsCookieName(rawName)) {
      matched.add(rawName);
    }
  }
  return Array.from(matched);
}

/** Computes deduplicated cookie paths (`/` plus current directory if nested). */
function resolveCookieCleanupPaths(pathname: string): readonly string[] {
  const paths = new Set<string>(['/']);
  if (!pathname.startsWith('/') || pathname === '/') {
    return Array.from(paths);
  }
  const lastSlash = pathname.lastIndexOf('/');
  const dirWithSlash = pathname.slice(0, lastSlash + 1);
  if (dirWithSlash.length > 1) {
    paths.add(dirWithSlash.slice(0, -1));
    paths.add(dirWithSlash);
  }
  return Array.from(paths);
}

/**
 * Builds targeted host-only `document.cookie` expiration directives for any
 * present `walls_and_tails_ga` / `walls_and_tails_ga_*` cookies, leaving all
 * unrelated cookies untouched and emitting zero directives when none exist.
 */
export function buildAnalyticsCookieExpirationDirectives(
  cookieHeader: string,
  pathname: string,
  isHttps: boolean,
): readonly string[] {
  const cookieNames = parseAppAnalyticsCookieNames(cookieHeader);
  if (cookieNames.length === 0) {
    return [];
  }
  const paths = resolveCookieCleanupPaths(pathname);
  const securityFlags = isHttps ? 'SameSite=Lax; Secure' : 'SameSite=Lax';
  const directives: string[] = [];
  for (const name of cookieNames) {
    for (const path of paths) {
      directives.push(
        `${name}=; ${COOKIE_EPOCH_EXPIRY}; Path=${path}; ${securityFlags}`,
      );
    }
  }
  return directives;
}
