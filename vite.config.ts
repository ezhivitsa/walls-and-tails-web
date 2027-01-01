import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { patchCssModules } from 'vite-css-modules';

import { inlineCssPlugin } from './scripts/inlineCssPlugin';
import { pwaPrecachePlugin } from './scripts/pwaPrecachePlugin';

export default defineConfig({
  base: './',
  plugins: [
    react(),
    patchCssModules({
      generateSourceTypes: true,
      exportMode: 'default',
      declarationMap: true,
    }),
    // Keep inlineCssPlugin() immediately ahead of pwaPrecachePlugin() so sw.js
    // hashes the inlined index.html and precaches zero deleted .css assets.
    inlineCssPlugin(),
    pwaPrecachePlugin(),
  ],
  resolve: {
    alias: {
      src: fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
});
