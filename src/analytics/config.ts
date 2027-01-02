/**
 * Pure Measurement ID validation, canonical UTM `page_location` and
 * origin-only `page_referrer` sanitization, GA4 `snake_case` event
 * serialization, and app-prefixed cookie cleanup builders
 * (`src/analytics/config.ts`).
 */
import {
  type AnalyticsEvent,
  AnalyticsEventName,
  type GtagLocationLike,
  type SerializedAnalyticsEvent,
} from './types';

/** Strict GA4 Measurement ID syntax (`G-` followed by 4–20 uppercase alnum). */
const MEASUREMENT_ID_RE = /^G-[A-Z0-9]{4,20}$/;

/** Maximum retained UTF-16 length for any allowlisted UTM parameter value. */
const MAX_UTM_VALUE_LENGTH = 200;

/** Canonical lowercase GA4 attribution query parameters allowlisted in URLs. */
const CANONICAL_UTM_PARAMS: ReadonlySet<string> = new Set([
  'utm_id',
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_source_platform',
  'utm_term',
  'utm_content',
  'utm_creative_format',
  'utm_marketing_tactic',
]);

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

/** Reports whether `text` contains ASCII control characters (`0x00–0x1f`, `0x7f`). */
function hasAsciiControlChar(text: string): boolean {
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

/** Copies at most one sanitized value per canonical lowercase GA4 UTM key. */
function filterCanonicalUtmParams(source: URLSearchParams): URLSearchParams {
  const filtered = new URLSearchParams();
  const seen = new Set<string>();
  for (const [key, value] of source.entries()) {
    const normalizedKey = key.toLowerCase();
    if (!CANONICAL_UTM_PARAMS.has(normalizedKey) || seen.has(normalizedKey)) {
      continue;
    }
    if (
      value.length === 0 ||
      value.length > MAX_UTM_VALUE_LENGTH ||
      hasAsciiControlChar(value)
    ) {
      continue;
    }
    seen.add(normalizedKey);
    filtered.append(normalizedKey, value);
  }
  return filtered;
}

/**
 * Sanitizes a browser URL for GA4 `page_location` by stripping hash fragments
 * and keeping strictly the 9 canonical lowercase GA4 `utm_*` attribution
 * parameters (dropping arbitrary query parameters, test parameters, non-GA4
 * `utm_*` keys, duplicates, and accidental PII).
 */
export function sanitizePageLocation(
  location: GtagLocationLike | null | undefined,
): string | undefined {
  if (!location) {
    return undefined;
  }
  try {
    const { href } = location;
    if (typeof href !== 'string') {
      return undefined;
    }
    const parsed = new URL(href);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return undefined;
    }
    const query = filterCanonicalUtmParams(parsed.searchParams).toString();
    const base = `${parsed.origin}${parsed.pathname}`;
    return query.length > 0 ? `${base}?${query}` : base;
  } catch {
    return undefined;
  }
}

/**
 * Sanitizes `document.referrer` for GA4 `page_referrer` to its origin alone
 * (`${origin}/`), stripping paths, query strings, hashes, and credentials.
 *
 * Returns `undefined` when no referrer is present; returns `''` for non-empty
 * non-http(s) or malformed referrers so GA4 never falls back to raw
 * `document.referrer`.
 */
export function sanitizePageReferrer(
  referrer: string | null | undefined,
): string | undefined {
  if (typeof referrer !== 'string' || referrer.length === 0) {
    return undefined;
  }
  try {
    const parsed = new URL(referrer);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    return `${parsed.origin}/`;
  } catch {
    return '';
  }
}

/** Formats an unexpected runtime event value safely for error diagnostics. */
function formatUnexpectedEvent(value: unknown): string {
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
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
        params: { start_source: event.source },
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
      throw new RangeError(
        `Unexpected analytics event: ${formatUnexpectedEvent(unexpected)}`,
      );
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

/** Reports whether a cookie path contains `;` delimiters or ASCII control chars. */
function hasUnsafeCookiePathChar(pathname: string): boolean {
  return pathname.includes(';') || hasAsciiControlChar(pathname);
}

/**
 * Computes deduplicated safe cookie paths (`/` plus every ancestor directory up
 * to the current directory if nested), falling back to `['/']` when `pathname`
 * contains cookie attribute delimiters (`;`) or control characters.
 */
function resolveCookieCleanupPaths(pathname: string): readonly string[] {
  const paths = new Set<string>(['/']);
  if (
    !pathname.startsWith('/') ||
    pathname === '/' ||
    hasUnsafeCookiePathChar(pathname)
  ) {
    return Array.from(paths);
  }
  let slashIndex = pathname.indexOf('/', 1);
  while (slashIndex !== -1) {
    const dirWithoutSlash = pathname.slice(0, slashIndex);
    if (dirWithoutSlash.length > 0) {
      paths.add(dirWithoutSlash);
      paths.add(`${dirWithoutSlash}/`);
    }
    slashIndex = pathname.indexOf('/', slashIndex + 1);
  }
  return Array.from(paths);
}

/** Inputs for building targeted GA4 cookie expiration directives. */
export interface BuildCookieExpirationDirectivesOptions {
  readonly cookieHeader: string;
  readonly pathname: string;
  readonly isHttps: boolean;
}

/**
 * Builds targeted host-only `document.cookie` expiration directives for any
 * present `walls_and_tails_ga` / `walls_and_tails_ga_*` cookies, leaving all
 * unrelated cookies untouched and emitting zero directives when none exist.
 */
export function buildAnalyticsCookieExpirationDirectives({
  cookieHeader,
  pathname,
  isHttps,
}: BuildCookieExpirationDirectivesOptions): readonly string[] {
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
