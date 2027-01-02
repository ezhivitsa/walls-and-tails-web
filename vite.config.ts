import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { patchCssModules } from 'vite-css-modules';

import { inlineCssPlugin } from './scripts/inlineCssPlugin';
import { pwaPrecachePlugin } from './scripts/pwaPrecachePlugin';
import { seoPlugin } from './scripts/seoPlugin';

export default defineConfig({
  base: './',
  plugins: [
    react(),
    patchCssModules({
      generateSourceTypes: true,
      exportMode: 'default',
      declarationMap: true,
    }),
    // Keep seoPlugin() ahead of inlineCssPlugin() and pwaPrecachePlugin() so
    // dist/sw.js hashes the rewritten, CSS-inlined dist/index.html while
    // excluding sitemap.xml and robots.txt from precaching.
    seoPlugin(),
    inlineCssPlugin(),
    pwaPrecachePlugin(),
  ],
  resolve: {
    alias: {
      src: fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
});
