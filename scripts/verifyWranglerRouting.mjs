/**
 * Local Wrangler routing smoke check (`scripts/verifyWranglerRouting.mjs`).
 *
 * Boots `wrangler dev` against the built `dist/` bundle and `wrangler.jsonc`
 * so CI exercises real Worker-first vs. asset-first routing, `dist/_headers`,
 * and `worker/index.ts` security headers end-to-end.
 */
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

import {
  CLOUDFLARE_IMMUTABLE_ASSETS_CACHE_CONTROL,
  CLOUDFLARE_MANIFEST_CACHE_CONTROL,
  CLOUDFLARE_SECURITY_HEADERS,
  CLOUDFLARE_SW_CACHE_CONTROL,
} from './hostingConfig';

const WRANGLER_HOST = '127.0.0.1';
const WRANGLER_PORT = 8788;
const BASE_URL = `http://${WRANGLER_HOST}:${WRANGLER_PORT}`;
const READY_TIMEOUT_MS = 20_000;
const SHUTDOWN_TIMEOUT_MS = 3_000;
const POLL_INTERVAL_MS = 250;

/** Throws a routing verification error. */
function fail(message) {
  throw new Error(message);
}

/** Asserts all four shared Cloudflare security headers appear on `response`. */
function assertSecurityHeaders(path, response) {
  for (const [name, expected] of CLOUDFLARE_SECURITY_HEADERS) {
    const actual = response.headers.get(name);
    if (actual !== expected) {
      fail(
        `${path} expected header "${name}: ${expected}", ` +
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
      await fetch(`${BASE_URL}/`, { redirect: 'manual' });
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

/** Finds one emitted JS bundle filename under `dist/assets/`. */
function findBuiltAssetPath() {
  const assetName = readdirSync(join('dist', 'assets')).find((name) =>
    name.endsWith('.js'),
  );
  if (!assetName) {
    fail('no emitted JS bundle found under dist/assets/');
  }
  return `/assets/${assetName}`;
}

/** Verifies one HTTP probe's status, security headers, and Cache-Control. */
async function checkRoute(spec) {
  const response = await fetch(`${BASE_URL}${spec.path}`, {
    redirect: 'manual',
  });
  if (response.status !== spec.status) {
    fail(`${spec.path} expected HTTP ${spec.status}, got ${response.status}`);
  }
  assertSecurityHeaders(spec.path, response);
  const cacheControl = response.headers.get('cache-control');
  if (spec.cacheControl !== undefined && cacheControl !== spec.cacheControl) {
    fail(
      `${spec.path} expected cache-control "${spec.cacheControl}", ` +
        `got "${cacheControl ?? 'missing'}"`,
    );
  }
  if (spec.forbidImmutable && (cacheControl ?? '').includes('immutable')) {
    fail(`${spec.path} must not return immutable caching on ${spec.status}`);
  }
}

/** Runs all Worker-first and asset-first probes against local `wrangler dev`. */
async function verifyWranglerRouting() {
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
    const probes = [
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
      { path: '/favicon.ico', status: 200 },
      { path: '/favicon.svg', status: 200 },
      {
        path: assetPath,
        status: 200,
        cacheControl: CLOUDFLARE_IMMUTABLE_ASSETS_CACHE_CONTROL,
      },
      // Negative `run_worker_first` (`!/assets/*`) routes misses directly to
      // Cloudflare Static Assets (`_headers`), never invoking the Worker.
      { path: '/assets/missing.js', status: 404 },
      { path: '/missing', status: 404, forbidImmutable: true },
    ];
    for (const spec of probes) {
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
