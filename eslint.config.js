import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import eslintConfigPrettier from 'eslint-config-prettier/flat';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig([
  globalIgnores(['dist', 'coverage', 'playwright-report', 'test-results']),
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{js,mjs,ts}'],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.browser,
    },
    rules: {
      'max-params': ['error', 3],
      'max-lines-per-function': [
        'error',
        { max: 40, skipBlankLines: true, skipComments: true },
      ],
      complexity: ['error', 10],
      'max-depth': ['error', 3],
    },
  },
  {
    files: ['src/game/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '../renderer',
                '../renderer/*',
                '../../renderer',
                '../../renderer/*',
                '../dev/*',
                '../input/*',
                '../storage/*',
                '../ui/*',
                '../app/*',
                '../main',
                '../domIds',
              ],
              message:
                'src/game must stay pure with zero renderer or DOM imports.',
            },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        'window',
        'document',
        'localStorage',
        'sessionStorage',
        'navigator',
      ],
    },
  },
  {
    files: ['src/renderer/**/*.ts'],
    ignores: ['src/renderer/sketch/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['../game/*', '../../game/*'],
              message:
                'Import from the src/game barrel instead of deep internals.',
            },
            {
              group: ['../dev/*', '../../dev/*', '../main', '../domIds'],
              message: 'src/renderer cannot depend on app bootstrap or dev.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/renderer/sketch/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['../game', '../game/*', '../../game', '../../game/*'],
              message:
                'src/renderer/sketch must stay generic with zero game imports.',
            },
            {
              group: [
                '../entities/*',
                '../boardRenderer',
                '../viewport',
                '../theme',
              ],
              message:
                'src/renderer/sketch cannot import board or entity modules.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['src/**/*.ts'],
    ignores: ['src/game/**/*.ts', 'src/renderer/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['./game/*', '../game/*', '../../game/*'],
              message:
                'Import from the src/game barrel instead of deep internals.',
            },
            {
              group: ['./renderer/*', '../renderer/*', '../../renderer/*'],
              message:
                'Import from src/renderer barrel instead of deep internals.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['e2e/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['../src/game/*', '../../src/game/*'],
              message:
                'Import from the src/game barrel instead of deep internals.',
            },
            {
              group: [
                '../src/renderer/entities/*',
                '../src/renderer/sketch/*',
                '../src/renderer/boardRenderer',
                '../src/renderer/viewport',
                '../src/renderer/theme',
                '../../src/renderer/*',
              ],
              message:
                'Import from src/renderer barrel instead of deep internals.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['**/*.{test,spec}.ts'],
    rules: {
      'max-lines-per-function': 'off',
    },
  },
  {
    files: ['playwright.config.ts'],
    languageOptions: {
      globals: globals.node,
    },
  },
  eslintConfigPrettier,
]);
