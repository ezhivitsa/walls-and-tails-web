/**
 * Local Wrangler bundling and HTTP routing verification script
 * (`scripts/verifyWranglerRouting.mjs`).
 *
 * Verifies offline `wrangler deploy --dry-run` Worker bundling and boots local
 * `wrangler dev` against `wrangler.jsonc` and `packages/frontend/dist/` so CI
 * exercises real Worker-first `/api/*` endpoints, asset-first static routes,
 * `_headers`, and security headers end-to-end without Cloudflare credentials.
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  API_HEALTH_PATH,
  API_PREFIX,
  API_SERVICE_NAME,
  ApiErrorCode,
  HealthStatus,
} from '@walls-and-tails/shared/api';
import {
  CLOUDFLARE_IMMUTABLE_ASSETS_CACHE_CONTROL,
  CLOUDFLARE_MANIFEST_CACHE_CONTROL,
  CLOUDFLARE_SECURITY_HEADERS,
  CLOUDFLARE_SW_CACHE_CONTROL,
} from '@walls-and-tails/shared/hosting';

const WRANGLER_HOST = '127.0.0.1';
const WRANGLER_PORT = 8788;
const BASE_URL = `http://${WRANGLER_HOST}:${WRANGLER_PORT}`;
const READY_TIMEOUT_MS = 20_000;
const SHUTDOWN_TIMEOUT_MS = 3_000;
const POLL_INTERVAL_MS = 250;
const FRONTEND_DIST_DIR = join('packages', 'frontend', 'dist');
const JSON_CONTENT_TYPE = 'application/json; charset=utf-8';
const NO_STORE_CACHE_CONTROL = 'no-store';

/** Throws a verification error with context. */
function fail(message) {
  throw new Error(message);
}

/** Verifies offline Worker bundling via `wrangler deploy --dry-run`. */
function verifyWranglerDryRun() {
  const outDir = mkdtempSync(join(tmpdir(), 'wrangler-dry-run-'));
  try {
    const result = spawnSync(
      'bunx',
      ['wrangler', 'deploy', '--dry-run', '--outdir', outDir],
      {
        env: { ...process.env, CI: 'true' },
        encoding: 'utf8',
      },
    );
    if (result.error) {
      fail(
        `wrangler deploy --dry-run failed to spawn: ${result.error.message}`,
      );
    }
    if (result.status !== 0) {
      fail(
        `wrangler deploy --dry-run exited ${String(result.status)}:\n` +
          `${result.stdout ?? ''}\n${result.stderr ?? ''}`,
      );
    }
    const emitted = readdirSync(outDir).filter((name) => name.endsWith('.js'));
    if (emitted.length === 0) {
      fail('wrangler deploy --dry-run did not emit a Worker JS bundle');
    }
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
}

/** Asserts all four shared Cloudflare security headers appear on `response`. */
function assertSecurityHeaders(label, response) {
  for (const [name, expected] of CLOUDFLARE_SECURITY_HEADERS) {
    const actual = response.headers.get(name);
    if (actual !== expected) {
      fail(
        `${label} expected header "${name}: ${expected}", ` +
          `got "${actual ?? 'missing'}"`,
      );
    }
  }
}

/** Waits until `wrangler dev` accepts HTTP connections on `BASE_URL`. */
async function waitForServer(child, stderrChunks) {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      fail(
        `wrangler dev exited early (${child.exitCode}): ` +
          stderrChunks.join(''),
      );
    }
    try {
      await fetch(`${BASE_URL}${API_HEALTH_PATH}`, { redirect: 'manual' });
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    }
  }
  fail(
    `wrangler dev did not become ready within ${READY_TIMEOUT_MS}ms: ` +
      stderrChunks.join(''),
  );
}

/** Terminates the child `wrangler dev` process without hanging on exit. */
async function stopServer(child) {
  if (child.exitCode !== null) {
    return;
  }
  child.kill('SIGTERM');
  await new Promise((resolve) => {
    const timer = setTimeout(resolve, SHUTDOWN_TIMEOUT_MS);
    child.once('close', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

/** Finds one emitted JS bundle filename under `packages/frontend/dist/assets/`. */
function findBuiltAssetPath() {
  const assetName = readdirSync(join(FRONTEND_DIST_DIR, 'assets')).find(
    (name) => name.endsWith('.js'),
  );
  if (!assetName) {
    fail(`no emitted JS bundle found under ${FRONTEND_DIST_DIR}/assets/`);
  }
  return `/assets/${assetName}`;
}

/** Asserts that `response` declares exact header `name: expected` when given. */
function assertExactHeader(label, response, name, expected) {
  if (expected === undefined) {
    return;
  }
  const actual = response.headers.get(name);
  if (actual !== expected) {
    fail(
      `${label} expected ${name} "${expected}", got "${actual ?? 'missing'}"`,
    );
  }
}

/** Asserts `Cache-Control` exact-match and no-immutable invariants. */
function assertCacheControl(label, response, spec) {
  assertExactHeader(label, response, 'cache-control', spec.cacheControl);
  const cacheControl = response.headers.get('cache-control') ?? '';
  if (spec.forbidImmutable && cacheControl.includes('immutable')) {
    fail(`${label} must not return immutable caching on ${spec.status}`);
  }
}

/** Asserts security, caching, content-type, and Allow headers for one probe. */
function assertRouteHeaders(label, response, spec) {
  assertSecurityHeaders(label, response);
  assertCacheControl(label, response, spec);
  assertExactHeader(label, response, 'content-type', spec.contentType);
  assertExactHeader(label, response, 'allow', spec.allow);
}

/** Verifies one HTTP probe's status, headers, and optional JSON/empty body. */
async function checkRoute(spec) {
  const method = spec.method ?? 'GET';
  const label = `${method} ${spec.path}`;
  const response = await fetch(`${BASE_URL}${spec.path}`, {
    method,
    redirect: 'manual',
  });
  if (response.status !== spec.status) {
    fail(`${label} expected HTTP ${spec.status}, got ${response.status}`);
  }
  assertRouteHeaders(label, response, spec);
  if (spec.expectEmptyBody) {
    const text = await response.text();
    if (text.length !== 0) {
      fail(`${label} expected empty body, got ${text.length} chars`);
    }
  }
  if (spec.expectedJson !== undefined) {
    const actualJson = await response.json();
    const expected = JSON.stringify(spec.expectedJson);
    const actual = JSON.stringify(actualJson);
    if (actual !== expected) {
      fail(`${label} expected JSON ${expected}, got ${actual}`);
    }
  }
}

/** Builds the complete list of Worker-first API and Static Assets probes. */
function buildRouteProbes(assetPath) {
  return [
    {
      method: 'GET',
      path: API_HEALTH_PATH,
      status: 200,
      contentType: JSON_CONTENT_TYPE,
      cacheControl: NO_STORE_CACHE_CONTROL,
      expectedJson: { status: HealthStatus.OK, service: API_SERVICE_NAME },
    },
    {
      method: 'HEAD',
      path: API_HEALTH_PATH,
      status: 200,
      contentType: JSON_CONTENT_TYPE,
      cacheControl: NO_STORE_CACHE_CONTROL,
      expectEmptyBody: true,
    },
    {
      method: 'POST',
      path: API_HEALTH_PATH,
      status: 405,
      contentType: JSON_CONTENT_TYPE,
      cacheControl: NO_STORE_CACHE_CONTROL,
      allow: 'GET, HEAD',
      expectedJson: {
        error: {
          code: ApiErrorCode.METHOD_NOT_ALLOWED,
          message: 'HTTP method not allowed for this endpoint.',
        },
      },
    },
    {
      method: 'GET',
      path: API_PREFIX,
      status: 404,
      contentType: JSON_CONTENT_TYPE,
      cacheControl: NO_STORE_CACHE_CONTROL,
      expectedJson: {
        error: {
          code: ApiErrorCode.NOT_FOUND,
          message: 'API endpoint not found.',
        },
      },
    },
    {
      method: 'GET',
      path: `${API_PREFIX}/unknown`,
      status: 404,
      contentType: JSON_CONTENT_TYPE,
      cacheControl: NO_STORE_CACHE_CONTROL,
      expectedJson: {
        error: {
          code: ApiErrorCode.NOT_FOUND,
          message: 'API endpoint not found.',
        },
      },
    },
    { path: '/', status: 200 },
    {
      path: '/sw.js',
      status: 200,
      cacheControl: CLOUDFLARE_SW_CACHE_CONTROL,
    },
    {
      path: '/manifest.webmanifest',
      status: 200,
      cacheControl: CLOUDFLARE_MANIFEST_CACHE_CONTROL,
    },
    { path: '/favicon.svg', status: 200 },
    {
      path: assetPath,
      status: 200,
      cacheControl: CLOUDFLARE_IMMUTABLE_ASSETS_CACHE_CONTROL,
    },
    { path: '/missing', status: 404, forbidImmutable: true },
  ];
}

/** Runs dry-run bundling plus Worker-first and asset-first probes via `wrangler dev`. */
async function verifyWranglerRouting() {
  verifyWranglerDryRun();
  const assetPath = findBuiltAssetPath();
  const stderrChunks = [];
  const child = spawn(
    'bunx',
    [
      'wrangler',
      'dev',
      '--ip',
      WRANGLER_HOST,
      '--port',
      String(WRANGLER_PORT),
      '--inspector-port',
      '0',
    ],
    {
      env: { ...process.env, CI: 'true' },
      stdio: ['ignore', 'ignore', 'pipe'],
    },
  );
  child.stderr.on('data', (chunk) => stderrChunks.push(String(chunk)));

  try {
    await waitForServer(child, stderrChunks);
    for (const spec of buildRouteProbes(assetPath)) {
      await checkRoute(spec);
    }
  } finally {
    await stopServer(child);
  }
}

try {
  await verifyWranglerRouting();
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`ERROR: ${message}`);
  process.exit(1);
}
