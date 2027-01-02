/**
 * Local Wrangler routing smoke check (`scripts/verifyWranglerRouting.mjs`).
 *
 * Boots `wrangler dev` on an ephemeral loopback port against the built `dist/`
 * bundle and `wrangler.jsonc` so CI exercises real Worker-first redirects,
 * asset-first `dist/_headers` caching, and miss-fallback 404 handling.
 */
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { createServer } from 'node:net';
import { join } from 'node:path';

import {
  CLOUDFLARE_IMMUTABLE_ASSETS_CACHE_CONTROL,
  CLOUDFLARE_MANIFEST_CACHE_CONTROL,
  CLOUDFLARE_SECURITY_HEADERS,
  CLOUDFLARE_SW_CACHE_CONTROL,
} from './hostingConfig';

const WRANGLER_HOST = '127.0.0.1';
const PROD_HOSTNAME = 'walls-and-tails.j-zhivitsa.workers.dev';
const REDIRECT_CACHE_CONTROL = 'public, max-age=3600';
const READY_TIMEOUT_MS = 20_000;
const PROBE_TIMEOUT_MS = 5_000;
const SHUTDOWN_TIMEOUT_MS = 3_000;
const POLL_INTERVAL_MS = 250;

/** Throws a routing verification error. */
function fail(message) {
  throw new Error(message);
}

/** Reports whether the child process has exited or been terminated by signal. */
function isChildStopped(child) {
  return child.exitCode !== null || child.signalCode !== null;
}

/** Sends `signal` to the detached POSIX process group (or child on Windows). */
function signalProcessTree(child, signal) {
  if (child.pid === undefined) {
    return;
  }
  try {
    if (process.platform !== 'win32') {
      process.kill(-child.pid, signal);
    } else {
      child.kill(signal);
    }
  } catch (error) {
    const isExited =
      error instanceof Error && 'code' in error && error.code === 'ESRCH';
    if (!isExited) {
      throw error;
    }
  }
}

/** Reserves a free ephemeral loopback port so local runs never collide. */
function allocateLoopbackPort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, WRANGLER_HOST, () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        server.close(() => {
          reject(new Error('Failed to allocate loopback port'));
        });
        return;
      }
      const { port } = address;
      server.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

/** Asserts all four shared Cloudflare security headers appear on `headers`. */
function assertSecurityHeaders(label, getHeader) {
  for (const [name, expected] of CLOUDFLARE_SECURITY_HEADERS) {
    const actual = getHeader(name);
    if (actual !== expected) {
      fail(
        `${label} expected header "${name}: ${expected}", ` +
          `got "${actual ?? 'missing'}"`,
      );
    }
  }
}

/** Fails immediately if the child failed to spawn or exited prematurely. */
function assertChildAlive(child, state) {
  if (state.spawnError !== null) {
    fail(`wrangler dev failed to spawn: ${state.spawnError.message}`);
  }
  if (isChildStopped(child)) {
    fail(
      `wrangler dev exited early (code=${child.exitCode}, ` +
        `signal=${child.signalCode}): ${state.output.join('')}`,
    );
  }
}

/** Waits until the spawned `wrangler dev` accepts HTTP requests on `baseUrl`. */
async function waitForServer(baseUrl, child, state) {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    assertChildAlive(child, state);
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      break;
    }
    try {
      await fetch(`${baseUrl}/`, {
        redirect: 'manual',
        signal: AbortSignal.timeout(Math.min(remaining, PROBE_TIMEOUT_MS)),
      });
      assertChildAlive(child, state);
      return;
    } catch {
      assertChildAlive(child, state);
      await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    }
  }
  fail(
    `wrangler dev did not become ready within ${READY_TIMEOUT_MS}ms: ` +
      state.output.join(''),
  );
}

/** Stops `wrangler dev`, escalating to `SIGKILL` and closing pipes on timeout. */
async function stopServer(child) {
  if (isChildStopped(child)) {
    return;
  }
  signalProcessTree(child, 'SIGTERM');
  await new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      child.off('close', finish);
      resolve();
    };
    const timer = setTimeout(() => {
      signalProcessTree(child, 'SIGKILL');
      child.stdout?.destroy();
      child.stderr?.destroy();
      child.unref();
      finish();
    }, SHUTDOWN_TIMEOUT_MS);
    child.once('close', finish);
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

/** Sends a bounded HTTP/1.1 request with an explicit `Host` header. */
function requestWithHost(port, path, hostHeader) {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        hostname: WRANGLER_HOST,
        port,
        path,
        method: 'GET',
        headers: { host: hostHeader },
        timeout: PROBE_TIMEOUT_MS,
      },
      (res) => {
        res.resume();
        res.once('end', () =>
          resolve({ status: res.statusCode ?? 0, headers: res.headers }),
        );
      },
    );
    req.once('timeout', () => {
      req.destroy(new Error(`Timed out requesting ${path} (${hostHeader})`));
    });
    req.once('error', reject);
    req.end();
  });
}

/** Verifies Worker-first HTTP->HTTPS redirect on `/` for the production host. */
async function checkProdHostRedirect(port) {
  const rootRes = await requestWithHost(port, '/?source=pwa', PROD_HOSTNAME);
  if (rootRes.status !== 301) {
    fail(`Host ${PROD_HOSTNAME} / expected HTTP 301, got ${rootRes.status}`);
  }
  // `wrangler dev`'s local HTTP proxy rewrites same-host `https://` Location
  // headers back to `http://` when running over local HTTP; `worker/index.test.ts`
  // asserts the exact `https://` scheme while this probe proves Worker-first
  // routing (`301` + `REDIRECT_CACHE_CONTROL` + host/query preservation).
  const location = rootRes.headers.location ?? '';
  const validLocations = [
    `https://${PROD_HOSTNAME}/?source=pwa`,
    `http://${PROD_HOSTNAME}/?source=pwa`,
  ];
  if (!validLocations.includes(location)) {
    fail(
      `Host ${PROD_HOSTNAME} / expected location for ` +
        `"${PROD_HOSTNAME}/?source=pwa", got "${location || 'missing'}"`,
    );
  }
  if (rootRes.headers['cache-control'] !== REDIRECT_CACHE_CONTROL) {
    fail(
      `Host ${PROD_HOSTNAME} / expected cache-control ` +
        `"${REDIRECT_CACHE_CONTROL}", got ` +
        `"${rootRes.headers['cache-control'] ?? 'missing'}"`,
    );
  }
  assertSecurityHeaders(`Host ${PROD_HOSTNAME} /`, (name) =>
    String(rootRes.headers[name] ?? ''),
  );
}

/** Verifies asset-first `/sw.js` bypasses the Worker redirect for prod host. */
async function checkProdHostAssetBypass(port) {
  const swRes = await requestWithHost(port, '/sw.js', PROD_HOSTNAME);
  if (swRes.status !== 200) {
    fail(`Host ${PROD_HOSTNAME} /sw.js expected HTTP 200, got ${swRes.status}`);
  }
  if (swRes.headers['cache-control'] !== CLOUDFLARE_SW_CACHE_CONTROL) {
    fail(
      `Host ${PROD_HOSTNAME} /sw.js expected cache-control ` +
        `"${CLOUDFLARE_SW_CACHE_CONTROL}", got ` +
        `"${swRes.headers['cache-control'] ?? 'missing'}"`,
    );
  }
  assertSecurityHeaders(`Host ${PROD_HOSTNAME} /sw.js`, (name) =>
    String(swRes.headers[name] ?? ''),
  );
}

/** Verifies one loopback probe's status, security headers, and Cache-Control. */
async function checkRoute(baseUrl, spec) {
  const response = await fetch(`${baseUrl}${spec.path}`, {
    redirect: 'manual',
    signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
  });
  if (response.status !== spec.status) {
    fail(`${spec.path} expected HTTP ${spec.status}, got ${response.status}`);
  }
  assertSecurityHeaders(spec.path, (name) => response.headers.get(name));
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

/** Runs all Worker-first, asset-first, and 404 probes against `wrangler dev`. */
async function verifyWranglerRouting() {
  const assetPath = findBuiltAssetPath();
  const port = await allocateLoopbackPort();
  const baseUrl = `http://${WRANGLER_HOST}:${port}`;
  const state = { output: [], spawnError: null };
  const child = spawn(
    'bunx',
    [
      'wrangler',
      'dev',
      '--ip',
      WRANGLER_HOST,
      '--port',
      String(port),
      '--inspector-port',
      '0',
    ],
    {
      detached: process.platform !== 'win32',
      env: { ...process.env, CI: 'true' },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  child.once('error', (error) => {
    state.spawnError = error;
  });
  child.stdout?.on('data', (chunk) => state.output.push(String(chunk)));
  child.stderr?.on('data', (chunk) => state.output.push(String(chunk)));

  const onSignal = () => {
    signalProcessTree(child, 'SIGTERM');
    process.exit(130);
  };
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);

  try {
    await waitForServer(baseUrl, child, state);
    await checkProdHostRedirect(port);
    await checkProdHostAssetBypass(port);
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
      { path: '/assets/missing.js', status: 404, forbidImmutable: true },
      { path: '/missing', status: 404, forbidImmutable: true },
    ];
    for (const spec of probes) {
      await checkRoute(baseUrl, spec);
    }
  } finally {
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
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
