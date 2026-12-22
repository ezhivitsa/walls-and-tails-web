import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import eslintConfigPrettier from 'eslint-config-prettier/flat';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const GAME_DEEP_PATTERN = {
  regex: '^\\.{1,2}(?:/\\.\\.)*/game/',
  message: 'Import from the src/game barrel instead of deep internals.',
};

const RENDERER_DEEP_PATTERN = {
  regex: '^\\.{1,2}(?:/\\.\\.)*/renderer/',
  message: 'Import from src/renderer barrel instead of deep internals.',
};

const ENTITY_DEEP_PATTERN = {
  regex: '^\\.{1,2}(?:/\\.\\.)*/entities/[^/]+/',
  message: 'Import entity renderers through their entities/<name> barrel.',
};

const SKETCH_DEEP_PATTERN = {
  regex: '^\\.{1,2}(?:/\\.\\.)*/sketch/[^/]+/',
  message: 'Import sketch modules through their sketch/<name> barrel.',
};

const INPUT_DEEP_PATTERN = {
  regex: '^\\.{1,2}(?:/\\.\\.)*/input/',
  message: 'Import from the src/input barrel instead of deep internals.',
};

const INPUT_SELF_PATTERN = {
  regex: '^\\.{1,2}(?:/\\.\\.)*/input(?:/|$)',
  message: 'Use direct relative imports inside src/input instead of /input.',
};

const INPUT_SUBMODULE_DEEP_PATTERN = {
  regex: '^\\.{1,2}(?:/\\.\\.)*/(?:swipe|keyboard)/',
  message: 'Import input submodules through their swipe/keyboard barrel.',
};

const INPUT_FORBIDDEN_SLICES_PATTERN = {
  regex:
    '^\\.{1,2}(?:/\\.\\.)*/' +
    '(?:renderer|dev|main|domIds|storage|ui|app|styles)' +
    '(?:\\.[cm]?[jt]s)?(?:/|$)',
  message: 'src/input may only import src/game and its own internals.',
};

const DEV_PATTERN = {
  regex: '^\\.{1,2}(?:/\\.\\.)*/dev(?:/|$)',
  message: 'Only src/main.ts and E2E helpers may import src/dev.',
};

const UPPER_LAYERS_PATTERN = {
  regex: '^\\.{1,2}(?:/\\.\\.)*/(?:main|domIds|input|storage|ui|app)(?:/|$)',
  message: 'Lower layers cannot import bootstrap, DOM IDs, or upper slices.',
};

const TESTING_PATTERN = {
  regex: '^\\.{1,2}(?:/\\.\\.)*/testing(?:/|$)',
  message: 'Production modules cannot import testing helpers or fixtures.',
};

const EXTERNAL_TESTING_PATTERN = {
  regex: '^\\.\\.(?:/\\.\\.)*/testing(?:/|$)',
  message: 'Tests cannot import external testing folders.',
};

const GAME_PROD_PATTERN = {
  regex:
    '^\\.{1,2}(?:/\\.\\.)*/' +
    '(?:renderer|dev|main|domIds|input|storage|ui|app|styles|testing)(?:/|$)',
  message: 'src/game must stay pure with zero renderer, DOM, or test imports.',
};

const GAME_TEST_PATTERN = {
  regex:
    '^\\.{1,2}(?:/\\.\\.)*/' +
    '(?:renderer|dev|main|domIds|input|storage|ui|app|styles)(?:/|$)',
  message: 'src/game tests must stay pure with zero renderer or DOM imports.',
};

const RENDERER_PROD_PATTERNS = [
  GAME_DEEP_PATTERN,
  ENTITY_DEEP_PATTERN,
  SKETCH_DEEP_PATTERN,
  DEV_PATTERN,
  UPPER_LAYERS_PATTERN,
  TESTING_PATTERN,
];

const INPUT_PROD_PATTERNS = [
  GAME_DEEP_PATTERN,
  INPUT_SELF_PATTERN,
  INPUT_SUBMODULE_DEEP_PATTERN,
  INPUT_FORBIDDEN_SLICES_PATTERN,
  TESTING_PATTERN,
];

const INPUT_TEST_PATTERNS = [
  GAME_DEEP_PATTERN,
  INPUT_SELF_PATTERN,
  INPUT_SUBMODULE_DEEP_PATTERN,
  INPUT_FORBIDDEN_SLICES_PATTERN,
];

const DOM_RESTRICTED_GLOBALS = ['error', 'window', 'document'];

const GAME_RESTRICTED_GLOBALS = [
  'error',
  'window',
  'document',
  'localStorage',
  'sessionStorage',
  'navigator',
];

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
    ignores: ['**/*.test.ts', 'src/game/testing/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [GAME_PROD_PATTERN] }],
      'no-restricted-globals': GAME_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/game/**/*.test.ts', 'src/game/testing/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [GAME_TEST_PATTERN, EXTERNAL_TESTING_PATTERN] },
      ],
      'no-restricted-globals': GAME_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/renderer/sketch/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex:
                '^(?!\\.\\./(?:noise|line|circle|pen)$)(?:\\./)*\\.\\.(?:/|$)',
              message:
                'src/renderer/sketch must stay generic and self-contained.',
            },
            {
              regex: '^\\./(?:noise|line|circle|pen)/',
              message:
                'Import sketch modules through their sketch/<name> barrel.',
            },
          ],
        },
      ],
      'no-restricted-globals': DOM_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/renderer/sketch/**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex:
                '^(?!\\.\\./(?:noise|line|circle|pen)$|' +
                '\\.\\./\\.\\./testing/testUtils$)(?:\\./)*\\.\\.(?:/|$)',
              message:
                'Sketch tests may only import sketch or testing/testUtils.',
            },
          ],
        },
      ],
      'no-restricted-globals': DOM_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/renderer/entities/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            ...RENDERER_PROD_PATTERNS,
            RENDERER_DEEP_PATTERN,
            {
              regex: '^(?:\\./)*\\.\\.(?:/(?!\\.\\.(?:/|$))|$)',
              message: 'Entity renderers cannot import sibling entity folders.',
            },
            {
              regex: '^(?:\\./)*\\.\\./\\.\\.(?:/(?:index|boardRenderer)?)?$',
              message: 'Entity renderers cannot import boardRenderer or index.',
            },
          ],
        },
      ],
      'no-restricted-globals': DOM_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/renderer/**/*.ts'],
    ignores: [
      '**/*.test.ts',
      'src/renderer/viewport.ts',
      'src/renderer/sketch/**/*.ts',
      'src/renderer/entities/**/*.ts',
      'src/renderer/testing/**/*.ts',
    ],
    rules: {
      'no-restricted-imports': ['error', { patterns: RENDERER_PROD_PATTERNS }],
      'no-restricted-globals': DOM_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/renderer/viewport.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: RENDERER_PROD_PATTERNS }],
    },
  },
  {
    files: ['src/renderer/**/*.test.ts', 'src/renderer/testing/**/*.ts'],
    ignores: ['src/renderer/sketch/**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            GAME_DEEP_PATTERN,
            SKETCH_DEEP_PATTERN,
            DEV_PATTERN,
            UPPER_LAYERS_PATTERN,
          ],
        },
      ],
    },
  },
  {
    files: ['src/input/swipe/**/*.ts', 'src/input/keyboard/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            ...INPUT_PROD_PATTERNS,
            {
              regex:
                '^(?:\\./)*\\.\\.(?:/\\.\\.)*/' +
                '(?:swipe|keyboard|inputController|index)' +
                '(?:\\.[cm]?[jt]s)?(?:/|$)',
              message:
                'Input submodules cannot import siblings or inputController.',
            },
            {
              regex: '^(?:\\./)*\\.\\.(?:/\\.\\.)*/?$',
              message: 'Input submodules cannot import parent barrels.',
            },
          ],
        },
      ],
      'no-restricted-globals': DOM_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/input/**/*.ts'],
    ignores: [
      '**/*.test.ts',
      'src/input/inputController.ts',
      'src/input/swipe/**/*.ts',
      'src/input/keyboard/**/*.ts',
      'src/input/testing/**/*.ts',
    ],
    rules: {
      'no-restricted-imports': ['error', { patterns: INPUT_PROD_PATTERNS }],
      'no-restricted-globals': DOM_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/input/inputController.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: INPUT_PROD_PATTERNS }],
      'no-restricted-globals': ['error', 'document'],
    },
  },
  {
    files: ['src/input/swipe/**/*.test.ts', 'src/input/keyboard/**/*.test.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: INPUT_TEST_PATTERNS }],
      'no-restricted-globals': DOM_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/input/**/*.test.ts', 'src/input/testing/**/*.ts'],
    ignores: [
      'src/input/swipe/**/*.test.ts',
      'src/input/keyboard/**/*.test.ts',
    ],
    rules: {
      'no-restricted-imports': ['error', { patterns: INPUT_TEST_PATTERNS }],
    },
  },
  {
    files: ['src/main.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            GAME_DEEP_PATTERN,
            RENDERER_DEEP_PATTERN,
            INPUT_DEEP_PATTERN,
            TESTING_PATTERN,
          ],
        },
      ],
    },
  },
  {
    files: ['src/**/*.ts'],
    ignores: [
      'src/game/**/*.ts',
      'src/renderer/**/*.ts',
      'src/input/**/*.ts',
      'src/main.ts',
      '**/*.test.ts',
      'src/**/testing/**/*.ts',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            GAME_DEEP_PATTERN,
            RENDERER_DEEP_PATTERN,
            INPUT_DEEP_PATTERN,
            DEV_PATTERN,
            TESTING_PATTERN,
          ],
        },
      ],
    },
  },
  {
    files: ['src/**/*.test.ts', 'src/**/testing/**/*.ts'],
    ignores: ['src/game/**/*.ts', 'src/renderer/**/*.ts', 'src/input/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            GAME_DEEP_PATTERN,
            RENDERER_DEEP_PATTERN,
            INPUT_DEEP_PATTERN,
            DEV_PATTERN,
            EXTERNAL_TESTING_PATTERN,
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
              regex: '^(?:\\.\\./)+src/game/',
              message:
                'Import from the src/game barrel instead of deep internals.',
            },
            {
              regex: '^(?:\\.\\./)+src/renderer/(?!testing/testData$)',
              message:
                'Import from src/renderer barrel or renderer/testing/testData.',
            },
            {
              regex: '^(?:\\.\\./)+src/input/',
              message:
                'Import from the src/input barrel instead of deep internals.',
            },
            {
              regex: '^(?:\\.\\./)+src/main$',
              message: 'E2E tests cannot import browser bootstrap src/main.',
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
    files: ['playwright.config.ts', 'scripts/**/*.mjs'],
    languageOptions: {
      globals: globals.node,
    },
  },
  eslintConfigPrettier,
]);
