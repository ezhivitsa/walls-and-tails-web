import { createHash, type Hash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin, type ResolvedConfig } from 'vite';
import { patchCssModules } from 'vite-css-modules';

import { buildServiceWorkerSource, CACHE_NAME_PREFIX } from './src/pwa';

const SERVICE_WORKER_FILE = 'sw.js';
const INDEX_HTML_FILE = 'index.html';
const CACHE_HASH_LENGTH = 16;
const SW_TEMPLATE_HASH_KEY = '__sw_template__';

interface EmittedChunkLike {
  readonly type: 'chunk';
  readonly code: string;
  readonly isDynamicEntry: boolean;
}

interface EmittedAssetLike {
  readonly type: 'asset';
  readonly source: string | Uint8Array;
}

type EmittedBundleItemLike = EmittedChunkLike | EmittedAssetLike;

/** Normalizes a relative asset path to POSIX `/` separators without `./`. */
function normalizePosixPath(filePath: string): string {
  return filePath.split('\\').join('/').replace(/^(?:\.\/)+/, '');
}

/** Returns true for dotfiles and OS thumbnail metadata segments. */
function isExcludedSegment(segment: string): boolean {
  return segment.startsWith('.') || segment.toLowerCase() === 'thumbs.db';
}

/** Excludes `sw.js`, sourcemaps, dotfiles, and `Thumbs.db` from precaching. */
function shouldExcludePrecachePath(posixPath: string): boolean {
  const lowerPath = posixPath.toLowerCase();
  if (posixPath === SERVICE_WORKER_FILE || lowerPath.endsWith('.map')) {
    return true;
  }
  return posixPath.split('/').some(isExcludedSegment);
}

/** Recursively collects static public files into `entries`. */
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
  bundle: Readonly<Record<string, EmittedBundleItemLike>>,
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
function buildSwAssetSource(
  publicDir: string,
  bundle: Readonly<Record<string, EmittedBundleItemLike>>,
): string {
  const entries = new Map<string, Uint8Array>();
  collectPublicDirFiles(publicDir, entries);
  collectBundleFiles(bundle, entries);
  const precachePaths = Array.from(entries.keys()).sort();
  const swTemplate = buildServiceWorkerSource({
    cacheName: `${CACHE_NAME_PREFIX}template`,
    precachePaths,
  });
  const versionHash = computePrecacheHash(precachePaths, entries, swTemplate);
  return buildServiceWorkerSource({
    cacheName: `${CACHE_NAME_PREFIX}${versionHash}`,
    precachePaths,
  });
}

/** Emits versioned `dist/sw.js` after HTML generation during Vite builds. */
function pwaPrecachePlugin(): Plugin {
  let publicDir = '';
  return {
    name: 'pwa-precache',
    apply: 'build',
    enforce: 'post',
    configResolved(resolvedConfig: ResolvedConfig) {
      publicDir = resolvedConfig.publicDir;
    },
    generateBundle: {
      order: 'post',
      handler(options, bundle) {
        void options;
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

export default defineConfig({
  base: './',
  plugins: [
    react(),
    patchCssModules({
      generateSourceTypes: true,
      exportMode: 'default',
      declarationMap: true,
    }),
    pwaPrecachePlugin(),
  ],
  resolve: {
    alias: {
      src: fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
});
