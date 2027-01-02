/**
 * Build-only Vite SEO plugin (`scripts/seoPlugin.ts`).
 *
 * Driven by `VITE_SITE_URL` (defaulting to `DEFAULT_SITE_URL`), this plugin:
 * - Validates `VITE_SITE_URL` eagerly during `configResolved` so malformed
 *   deployment URLs fail the build immediately.
 * - Rewrites the exact 6 canonical URL occurrences in `index.html` during
 *   `transformIndexHtml` without regex `$` replacement hazards.
 * - Emits deterministic `dist/sitemap.xml` on every build and origin-root-only
 *   `dist/robots.txt` when `isRootSiteUrl(siteUrl)` is true (omitting
 *   `robots.txt` on subpath deployments such as `/walls-and-tails-web/` per
 *   RFC 9309).
 *
 * Registered ahead of `inlineCssPlugin()` and `pwaPrecachePlugin()` in
 * `vite.config.ts` so `dist/sw.js` hashes the rewritten, CSS-inlined
 * `dist/index.html` while excluding `sitemap.xml` and `robots.txt` from
 * precaching.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin, ResolvedConfig } from 'vite';

import {
  buildRobotsTxt,
  buildSitemapXml,
  DEFAULT_SITE_URL,
  EXPECTED_SEO_URL_OCCURRENCES,
  isRootSiteUrl,
  normalizeSiteUrl,
  ROBOTS_FILE,
  SITEMAP_FILE,
} from './seoConfig';

/** Optional configuration overrides for `seoPlugin`. */
export interface SeoPluginOptions {
  /** Explicit deployment URL override (defaults to `process.env.VITE_SITE_URL`). */
  readonly siteUrl?: string;
}

/**
 * Rewrites the exact 6 canonical `DEFAULT_SITE_URL` occurrences in `index.html`
 * to `siteUrl` without regex `$` replacement hazards.
 */
export function rewriteIndexHtmlSiteUrl(html: string, siteUrl: string): string {
  const normalized = normalizeSiteUrl(siteUrl);
  const parts = html.split(DEFAULT_SITE_URL);
  const count = parts.length - 1;
  if (count !== EXPECTED_SEO_URL_OCCURRENCES) {
    throw new Error(
      `seoPlugin expected exactly ${EXPECTED_SEO_URL_OCCURRENCES} ` +
        `occurrences of "${DEFAULT_SITE_URL}" in index.html, found ${count}`,
    );
  }
  return parts.join(normalized);
}

/** Rejects static `sitemap.xml` or `robots.txt` files inside `publicDir`. */
function assertNoStaticSeoFilesInPublicDir(publicDir: string): void {
  if (publicDir.length === 0) {
    return;
  }
  for (const fileName of [SITEMAP_FILE, ROBOTS_FILE]) {
    const staticPath = join(publicDir, fileName);
    if (existsSync(staticPath)) {
      throw new Error(
        `Static "${fileName}" found in publicDir ("${staticPath}"); ` +
          'seoPlugin generates this file at build time',
      );
    }
  }
}

/** Rejects pre-existing `sitemap.xml` or `robots.txt` entries in `bundle`. */
function assertNoExistingBundleSeoAssets(
  bundle: Record<string, unknown>,
): void {
  for (const fileName of Object.keys(bundle)) {
    const lower = fileName.replaceAll('\\', '/').toLowerCase();
    if (lower === SITEMAP_FILE || lower === ROBOTS_FILE) {
      throw new Error(
        `seoPlugin cannot emit "${fileName}": asset already exists in bundle`,
      );
    }
  }
}

/**
 * Returns a build-only Vite plugin that rewrites `index.html` canonical URLs
 * and emits `sitemap.xml` plus origin-root-only `robots.txt`.
 */
export function seoPlugin(options?: SeoPluginOptions): Plugin {
  let resolvedSiteUrl: string | null = null;
  let publicDir = '';

  const resolveSiteUrl = (): string => {
    if (resolvedSiteUrl === null) {
      const rawSiteUrl =
        options?.siteUrl !== undefined
          ? options.siteUrl
          : process.env.VITE_SITE_URL;
      resolvedSiteUrl = normalizeSiteUrl(rawSiteUrl);
    }
    return resolvedSiteUrl;
  };

  return {
    name: 'seo',
    apply: 'build',
    configResolved(resolvedConfig: ResolvedConfig) {
      resolveSiteUrl();
      publicDir = resolvedConfig.build.copyPublicDir
        ? resolvedConfig.publicDir
        : '';
      assertNoStaticSeoFilesInPublicDir(publicDir);
    },
    transformIndexHtml: {
      order: 'post',
      handler(html: string) {
        return rewriteIndexHtmlSiteUrl(html, resolveSiteUrl());
      },
    },
    generateBundle(_options, bundle) {
      const siteUrl = resolveSiteUrl();
      assertNoStaticSeoFilesInPublicDir(publicDir);
      assertNoExistingBundleSeoAssets(bundle);
      this.emitFile({
        type: 'asset',
        fileName: SITEMAP_FILE,
        source: buildSitemapXml(siteUrl),
      });
      if (isRootSiteUrl(siteUrl)) {
        this.emitFile({
          type: 'asset',
          fileName: ROBOTS_FILE,
          source: buildRobotsTxt(siteUrl),
        });
      }
    },
  };
}
