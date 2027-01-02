/**
 * Vite build-time precaching Service Worker plugin (`scripts/pwaPrecachePlugin.ts`).
 *
 * Collects emitted bundle outputs and static `publicDir` assets, enforces the
 * single-bundle (`!isDynamicEntry`) and `index.html` invariants, hashes both
 * asset bytes and the rendered SW template into a repo-scoped cache name, and
 * emits versioned `dist/sw.js`.
 */
import { createHash, type Hash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { Plugin, ResolvedConfig } from 'vite';

import {
  CLOUDFLARE_PRECACHE_EXCLUDED_PATHS,
  CLOUDFLARE_WORKER_FILE,
} from '@walls-and-tails/shared/hosting';

import {
  buildServiceWorkerSource,
  CACHE_NAME_PREFIX,
  type ServiceWorkerSourceOptions,
} from '../src/pwa';
import { SEO_PRECACHE_EXCLUDED_PATHS } from './seoConfig';

/** Emitted Service Worker filename at the build output root. */
export const SERVICE_WORKER_FILE = 'sw.js';

const INDEX_HTML_FILE = 'index.html';
const CACHE_HASH_LENGTH = 16;
const SW_TEMPLATE_HASH_KEY = '__sw_template__';

/** Structural projection of a Rollup/Rolldown JS chunk in `generateBundle`. */
export interface EmittedChunkLike {
  readonly type: 'chunk';
  readonly code: string;
  readonly isDynamicEntry: boolean;
}

/** Structural projection of a Rollup/Rolldown static asset in `generateBundle`. */
export interface EmittedAssetLike {
  readonly type: 'asset';
  readonly source: string | Uint8Array;
}

/** Union of Rollup/Rolldown bundle entries inspected for precaching. */
export type EmittedBundleItemLike = EmittedChunkLike | EmittedAssetLike;

/** Output bundle map keyed by Vite-emitted relative output filename. */
export interface EmittedBundleLike {
  readonly [fileName: string]: EmittedBundleItemLike;
}

/** Function signature for building the Service Worker script source. */
export type BuildSwSourceFn = (options: ServiceWorkerSourceOptions) => string;

/** Normalizes a relative asset path to POSIX `/` separators without `./`. */
export function normalizePosixPath(filePath: string): string {
  return filePath.replaceAll('\\', '/').replace(/^(?:\.\/)+/, '');
}

/** Reports whether `value` is a JSON array containing only strings. */
function isStringArray(value: unknown): value is readonly string[] {
  return (
    Array.isArray(value) && value.every((entry) => typeof entry === 'string')
  );
}

/** Extracts `CACHE_NAME` and `PRECACHE_PATHS` from generated `sw.js` source. */
export function parseGeneratedSw(source: string): {
  readonly cacheName: string;
  readonly precachePaths: readonly string[];
} {
  const cacheMatch = /^const CACHE_NAME = ("[^"]+");$/m.exec(source);
  const pathsMatch = /^const PRECACHE_PATHS = (\[[\s\S]*?\]);$/m.exec(source);
  const rawCache = cacheMatch?.[1];
  const rawPaths = pathsMatch?.[1];
  if (!rawCache || !rawPaths) {
    throw new Error('Generated sw.js is missing CACHE_NAME or PRECACHE_PATHS.');
  }
  const cacheName: unknown = JSON.parse(rawCache);
  const precachePaths: unknown = JSON.parse(rawPaths);
  if (typeof cacheName !== 'string' || !isStringArray(precachePaths)) {
    throw new Error('Unexpected CACHE_NAME or PRECACHE_PATHS JSON types.');
  }
  return { cacheName, precachePaths };
}

/** Returns true for dotfiles and OS thumbnail metadata segments. */
function isExcludedSegment(segment: string): boolean {
  return segment.startsWith('.') || segment.toLowerCase() === 'thumbs.db';
}

/** Excludes `sw.js`, SEO assets, Cloudflare control files, sourcemaps, dotfiles, and `Thumbs.db`. */
function shouldExcludePrecachePath(posixPath: string): boolean {
  const lowerPath = posixPath.toLowerCase();
  if (
    lowerPath === SERVICE_WORKER_FILE ||
    SEO_PRECACHE_EXCLUDED_PATHS.has(lowerPath) ||
    CLOUDFLARE_PRECACHE_EXCLUDED_PATHS.has(lowerPath) ||
    lowerPath.startsWith(`${CLOUDFLARE_WORKER_FILE}/`) ||
    lowerPath.endsWith('.map')
  ) {
    return true;
  }
  return posixPath.split('/').some(isExcludedSegment);
}

/** Recursively collects static public files into `entries`, rejecting symlinks. */
function walkPublicDir(
  rootDir: string,
  currentDir: string,
  entries: Map<string, Uint8Array>,
): void {
  for (const dirent of readdirSync(currentDir, { withFileTypes: true })) {
    if (isExcludedSegment(dirent.name)) {
      continue;
    }
    const fullPath = join(currentDir, dirent.name);
    if (dirent.isSymbolicLink()) {
      throw new Error(`Symlink "${fullPath}" is not supported in publicDir`);
    }
    if (dirent.isDirectory()) {
      walkPublicDir(rootDir, fullPath, entries);
    } else if (dirent.isFile()) {
      const relPosix = normalizePosixPath(relative(rootDir, fullPath));
      if (!shouldExcludePrecachePath(relPosix)) {
        entries.set(relPosix, readFileSync(fullPath));
      }
    }
  }
}

/** Collects static files under Vite's resolved `publicDir` when present. */
function collectPublicDirFiles(
  publicDir: string,
  entries: Map<string, Uint8Array>,
): void {
  if (publicDir.length === 0 || !existsSync(publicDir)) {
    return;
  }
  walkPublicDir(publicDir, publicDir, entries);
}

/** Converts an emitted Rollup chunk or asset payload into raw bytes. */
function readBundleItemBytes(item: EmittedBundleItemLike): Uint8Array {
  if (item.type === 'chunk') {
    return Buffer.from(item.code, 'utf8');
  }
  if (typeof item.source === 'string') {
    return Buffer.from(item.source, 'utf8');
  }
  return item.source;
}

/** Validates single-bundle invariants and collects emitted bundle entries. */
function collectBundleFiles(
  bundle: EmittedBundleLike,
  entries: Map<string, Uint8Array>,
): void {
  let hasIndexHtml = false;
  for (const [fileName, item] of Object.entries(bundle)) {
    const posixPath = normalizePosixPath(fileName);
    if (posixPath === INDEX_HTML_FILE) {
      hasIndexHtml = true;
    }
    if (item.type === 'chunk' && item.isDynamicEntry) {
      throw new Error(
        `Dynamic chunk "${fileName}" violates the single-bundle PWA contract`,
      );
    }
    if (!shouldExcludePrecachePath(posixPath)) {
      entries.set(posixPath, readBundleItemBytes(item));
    }
  }
  if (!hasIndexHtml) {
    throw new Error('PWA precache plugin requires index.html in build bundle');
  }
}

/** Feeds a path- and length-framed entry into the SHA-256 digest. */
function updateHashFrame(hash: Hash, key: string, bytes: Uint8Array): void {
  hash.update(`${key}\0${bytes.byteLength}\0`, 'utf8');
  hash.update(bytes);
}

/** Computes a path-framed SHA-256 hash over precached assets and SW body. */
function computePrecacheHash(
  sortedPaths: readonly string[],
  entries: ReadonlyMap<string, Uint8Array>,
  swTemplate: string,
): string {
  const hash = createHash('sha256');
  for (const posixPath of sortedPaths) {
    const bytes = entries.get(posixPath);
    if (!bytes) {
      throw new Error(`Missing precache bytes for "${posixPath}"`);
    }
    updateHashFrame(hash, posixPath, bytes);
  }
  updateHashFrame(hash, SW_TEMPLATE_HASH_KEY, Buffer.from(swTemplate, 'utf8'));
  return hash.digest('hex').slice(0, CACHE_HASH_LENGTH);
}

/** Builds the deterministic `sw.js` source from `publicDir` and `bundle`. */
export function buildSwAssetSource(
  publicDir: string,
  bundle: EmittedBundleLike,
  buildSource: BuildSwSourceFn = buildServiceWorkerSource,
): string {
  const entries = new Map<string, Uint8Array>();
  collectPublicDirFiles(publicDir, entries);
  collectBundleFiles(bundle, entries);
  const precachePaths = Array.from(entries.keys()).sort();
  const swTemplate = buildSource({
    cacheName: `${CACHE_NAME_PREFIX}template`,
    precachePaths,
  });
  const versionHash = computePrecacheHash(precachePaths, entries, swTemplate);
  return buildSource({
    cacheName: `${CACHE_NAME_PREFIX}${versionHash}`,
    precachePaths,
  });
}

/** Emits versioned `dist/sw.js` after HTML generation during Vite builds. */
export function pwaPrecachePlugin(): Plugin {
  let publicDir = '';
  return {
    name: 'pwa-precache',
    apply: 'build',
    enforce: 'post',
    configResolved(resolvedConfig: ResolvedConfig) {
      publicDir = resolvedConfig.build.copyPublicDir
        ? resolvedConfig.publicDir
        : '';
    },
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const source = buildSwAssetSource(publicDir, bundle);
        this.emitFile({
          type: 'asset',
          fileName: SERVICE_WORKER_FILE,
          source,
        });
      },
    },
  };
}
