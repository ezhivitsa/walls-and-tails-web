import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { patchCssModules } from 'vite-css-modules';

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
    pwaPrecachePlugin(),
  ],
  resolve: {
    alias: {
      src: fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
});
