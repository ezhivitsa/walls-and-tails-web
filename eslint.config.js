import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import eslintConfigPrettier from 'eslint-config-prettier/flat';
import reactHooks from 'eslint-plugin-react-hooks';
import simpleImportSort from 'eslint-plugin-simple-import-sort';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const DEEP_RELATIVE_PATTERN = {
  regex: '^(?:\\.{1,2}|src)/(?:[^/]+/)*\\.{1,2}(?:/|$)',
  message:
    'Avoid ../../ or non-canonical ./.. path segments; use src/... or ' +
    'normalized ./ or ../ imports instead.',
};

const GAME_DEEP_PATTERN = {
  regex: '^(?:\\.{1,2}/|src/)game/',
  message: 'Import from the src/game barrel instead of deep internals.',
};

const GAME_SELF_PATTERN = {
  regex: '^(?:\\.{1,2}/|src/)game(?:/|$)',
  message: 'Use direct relative imports inside src/game instead of /game.',
};

const GAME_SUBMODULE_DEEP_PATTERN = {
  regex: '^(?:\\.{1,2}/|src/game/)(?:grid|walls|targets|engine)/',
  message:
    'Import game submodules through their grid/walls/targets/engine barrel.',
};

const GAME_PARENT_BARREL_PATTERN = {
  regex: '^(?:\\./)*\\.\\.(?:/index(?:\\.[cm]?[jt]s)?)?/?$',
  message: 'Game submodules cannot import the parent src/game barrel.',
};

const RENDERER_DEEP_PATTERN = {
  regex: '^(?:\\.{1,2}/|src/)renderer/',
  message: 'Import from src/renderer barrel instead of deep internals.',
};

const ENTITY_DEEP_PATTERN = {
  regex: '^(?:\\.{1,2}/|src/renderer/)entities/[^/]+/',
  message: 'Import entity renderers through their entities/<name> barrel.',
};

const SKETCH_DEEP_PATTERN = {
  regex: '^(?:\\.{1,2}/|src/renderer/)sketch/[^/]+/',
  message: 'Import sketch modules through their sketch/<name> barrel.',
};

const INPUT_DEEP_PATTERN = {
  regex: '^(?:\\.{1,2}/|src/)input/',
  message: 'Import from the src/input barrel instead of deep internals.',
};

const INPUT_SELF_PATTERN = {
  regex: '^(?:\\.{1,2}/|src/)input(?:/|$)',
  message: 'Use direct relative imports inside src/input instead of /input.',
};

const INPUT_SUBMODULE_DEEP_PATTERN = {
  regex: '^(?:\\.{1,2}/|src/input/)(?:swipe|keyboard)/',
  message: 'Import input submodules through their swipe/keyboard barrel.',
};

const INPUT_FORBIDDEN_SLICES_PATTERN = {
  regex:
    '^(?:\\.{1,2}/|src/)' +
    '(?:renderer|dev|main|domIds|storage|ui|app|styles)' +
    '(?:\\.[cm]?[jt]s)?(?:/|$)',
  message: 'src/input may only import src/game and its own internals.',
};

const STORAGE_DEEP_PATTERN = {
  regex: '^(?:\\.{1,2}/|src/)storage/',
  message: 'Import from the src/storage barrel instead of deep internals.',
};

const STORAGE_SELF_PATTERN = {
  regex: '^(?:\\.{1,2}/|src/)storage(?:/|$)',
  message:
    'Use direct relative imports inside src/storage instead of /storage.',
};

const STORAGE_SELF_TEST_PATTERN = {
  regex:
    '^(?:\\.{1,2}/|src/)storage' +
    '(?:/(?!(?:db|gameState|leaderboard|types|' +
    'testing/(?:testData|testUtils))$)|$)',
  message: 'Use relative imports in src/storage or allowed root barrels.',
};

const COMMAND_HANDLERS_STORAGE_PATTERN = {
  regex:
    '^(?:\\.{1,2}/|src/)storage' +
    '(?:/(?!(?:db|gameState|leaderboard|guards)$)|$)',
  message:
    'Command handlers may only import db, repository, or guards barrels.',
};

const QUERY_HANDLERS_STORAGE_PATTERN = {
  regex:
    '^(?:\\.{1,2}/|src/)storage(?:/(?!(?:gameState|leaderboard|types)$)|$)',
  message:
    'Query handlers are read-only and may only import repositories or types.',
};

const STORAGE_SUBMODULE_DEEP_PATTERN = {
  regex:
    '^(?:\\.{1,2}/|src/storage/)' +
    '(?:db|gameState|leaderboard|commands|queries)/',
  message: 'Import storage submodules through their folder barrel.',
};

const DB_ENGINE_DEEP_PATTERN = {
  regex: '^(?:\\.{1,2}/)(?:indexedDb|localStorage|memory)/',
  message: 'Import DB engines via their indexedDb/localStorage/memory barrel.',
};

const HANDLERS_DEEP_PATTERN = {
  regex: '^(?:\\.{1,2}/)handlers/',
  message: 'Import CQRS handlers through their handlers barrel.',
};

const FAKE_IDB_PATTERN = {
  regex: '^fake-indexeddb(?:/|$)',
  message: 'fake-indexeddb is test-only and cannot be imported in prod code.',
};

const REACT_FORBIDDEN_PATTERN = {
  regex: '^(?:react(?:-dom|-redux)?|@reduxjs/toolkit)(?:/|$)',
  message: 'Only src/ui may import React or Redux packages.',
};

const REDUX_REACT_FORBIDDEN_PATTERN = {
  regex: '^react(?:-dom|-redux)?(?:/|$)',
  message: 'src/ui/state must stay pure Redux without React bindings.',
};

const REDUX_FORBIDDEN_PATTERN = {
  regex: '^(?:react-redux|@reduxjs/toolkit)(?:/|$)',
  message: 'Leaf UI components must stay pure presentational without Redux.',
};

const STORAGE_FORBIDDEN_SLICES_PATTERN = {
  regex:
    '^(?:\\.{1,2}/|src/)' +
    '(?:renderer|input|dev|main|domIds|ui|app|styles)' +
    '(?:\\.[cm]?[jt]s)?(?:/|$)',
  message: 'src/storage may only import src/game and its own internals.',
};

const UI_DEEP_PATTERN = {
  regex: '^(?:\\.{1,2}/|src/)ui/',
  message: 'Import from the src/ui barrel instead of deep internals.',
};

const UI_SELF_PATTERN = {
  regex: '^(?:\\.{1,2}/|src/)ui(?:/|$)',
  message: 'Use direct relative imports inside src/ui instead of /ui.',
};

const UI_SELF_SCREEN_PATTERN = {
  regex: '^(?:\\.{1,2}/|src/)ui(?:/(?!(?:state|utils|types)$)|$)',
  message: 'UI screens may only import src/ui/state, utils, or types.',
};

const UI_SELF_TEST_PATTERN = {
  regex:
    '^(?:\\.{1,2}/|src/)ui' +
    '(?:/(?!(?:state|utils|types|testing/(?:testData|testUtils))$)|$)',
  message: 'Use relative imports inside src/ui or allowed internal barrels.',
};

const UI_SUBMODULE_DEEP_PATTERN = {
  regex:
    '^(?:\\.{1,2}/|src/ui/)(?:utils|state)/|' +
    '^(?:\\.{1,2}/(?:components/)?|src/ui/components/)' +
    '(?:backArrowIcon|button|gameOver|hud|leaderboard|' +
    'menu|menuEmblem|menuIcon|reloadIcon|shell)/',
  message: 'Import UI submodules through their folder barrel.',
};

const UI_FORBIDDEN_SLICES_PATTERN = {
  regex:
    '^(?:\\.{1,2}/|src/)' +
    '(?:renderer|input|dev|main|app|styles)(?:\\.[cm]?[jt]s)?(?:/|$)',
  message: 'src/ui cannot import renderer, input, app, dev, or main.',
};

const APP_DEEP_PATTERN = {
  regex: '^(?:\\.{1,2}/|src/)app/',
  message: 'Import from the src/app barrel instead of deep internals.',
};

const APP_SELF_PATTERN = {
  regex: '^(?:\\.{1,2}/|src/)app(?:/|$)',
  message: 'Use direct relative imports inside src/app instead of /app.',
};

const APP_FORBIDDEN_SLICES_PATTERN = {
  regex:
    '^(?:\\.{1,2}/|src/)' +
    '(?:dev|main|domIds|styles)(?:\\.[cm]?[jt]s)?(?:/|$)',
  message: 'src/app cannot import src/dev, src/main, src/domIds, or styles.',
};

const DEV_DEEP_PATTERN = {
  regex: '^(?:\\.{1,2}/|(?:\\.\\./)?src/)dev/',
  message: 'Import from the src/dev barrel instead of deep internals.',
};

const DEV_SELF_PATTERN = {
  regex: '^(?:\\.{1,2}/|(?:\\.\\./)?src/)dev(?:/|$)',
  message: 'Use direct relative imports inside src/dev instead of /dev.',
};

const DEV_PATTERN = {
  regex: '^(?:\\.{1,2}/|(?:\\.\\./)?src/)dev(?:/|$)',
  message: 'Only src/main.ts and E2E tests may import src/dev.',
};

const UPPER_LAYERS_PATTERN = {
  regex:
    '^(?:\\.{1,2}/|src/)' +
    '(?:main|domIds|input|storage|ui|app)(?:\\.[cm]?[jt]s)?(?:/|$)',
  message: 'Lower layers cannot import bootstrap, DOM IDs, or upper slices.',
};

const TESTING_PATTERN = {
  regex: '^(?:\\.{1,2}/|src/(?:[^/]+/)*)testing(?:/|$)',
  message: 'Production modules cannot import testing helpers or fixtures.',
};

const EXTERNAL_TESTING_PATTERN = {
  regex: '^(?:\\.\\./|src/(?:[^/]+/)*)testing(?:/|$)',
  message: 'Tests cannot import external testing folders.',
};

const GAME_PROD_PATTERN = {
  regex:
    '^(?:\\.{1,2}/|src/)' +
    '(?:renderer|dev|main|domIds|input|storage|ui|app|styles|testing)' +
    '(?:\\.[cm]?[jt]s)?(?:/|$)',
  message: 'src/game must stay pure with zero renderer, DOM, or test imports.',
};

const GAME_TEST_PATTERN = {
  regex:
    '^(?:\\.{1,2}/|src/)' +
    '(?:renderer|dev|main|domIds|input|storage|ui|app|styles)' +
    '(?:\\.[cm]?[jt]s)?(?:/|$)',
  message: 'src/game tests must stay pure with zero renderer or DOM imports.',
};

const GAME_PROD_PATTERNS = [
  DEEP_RELATIVE_PATTERN,
  REACT_FORBIDDEN_PATTERN,
  GAME_SELF_PATTERN,
  GAME_SUBMODULE_DEEP_PATTERN,
  GAME_PROD_PATTERN,
  TESTING_PATTERN,
];

const GAME_TEST_PATTERNS = [
  DEEP_RELATIVE_PATTERN,
  REACT_FORBIDDEN_PATTERN,
  GAME_SELF_PATTERN,
  GAME_SUBMODULE_DEEP_PATTERN,
  GAME_TEST_PATTERN,
  {
    regex: '^src/(?!game/)(?:[^/]+/)*testing(?:/|$)',
    message: 'Tests cannot import external testing folders.',
  },
];

const RENDERER_PROD_PATTERNS = [
  DEEP_RELATIVE_PATTERN,
  REACT_FORBIDDEN_PATTERN,
  GAME_DEEP_PATTERN,
  ENTITY_DEEP_PATTERN,
  SKETCH_DEEP_PATTERN,
  DEV_PATTERN,
  UPPER_LAYERS_PATTERN,
  TESTING_PATTERN,
];

const INPUT_PROD_PATTERNS = [
  DEEP_RELATIVE_PATTERN,
  REACT_FORBIDDEN_PATTERN,
  GAME_DEEP_PATTERN,
  INPUT_SELF_PATTERN,
  INPUT_SUBMODULE_DEEP_PATTERN,
  INPUT_FORBIDDEN_SLICES_PATTERN,
  TESTING_PATTERN,
];

const INPUT_TEST_PATTERNS = [
  DEEP_RELATIVE_PATTERN,
  REACT_FORBIDDEN_PATTERN,
  GAME_DEEP_PATTERN,
  INPUT_SELF_PATTERN,
  INPUT_SUBMODULE_DEEP_PATTERN,
  INPUT_FORBIDDEN_SLICES_PATTERN,
];

const STORAGE_PROD_PATTERNS = [
  DEEP_RELATIVE_PATTERN,
  REACT_FORBIDDEN_PATTERN,
  GAME_DEEP_PATTERN,
  STORAGE_SELF_PATTERN,
  STORAGE_SUBMODULE_DEEP_PATTERN,
  DB_ENGINE_DEEP_PATTERN,
  HANDLERS_DEEP_PATTERN,
  STORAGE_FORBIDDEN_SLICES_PATTERN,
  FAKE_IDB_PATTERN,
  TESTING_PATTERN,
];

const STORAGE_HANDLER_BASE_PATTERNS = [
  DEEP_RELATIVE_PATTERN,
  REACT_FORBIDDEN_PATTERN,
  GAME_DEEP_PATTERN,
  STORAGE_SUBMODULE_DEEP_PATTERN,
  DB_ENGINE_DEEP_PATTERN,
  HANDLERS_DEEP_PATTERN,
  STORAGE_FORBIDDEN_SLICES_PATTERN,
  FAKE_IDB_PATTERN,
  TESTING_PATTERN,
];

const STORAGE_TEST_PATTERNS = [
  DEEP_RELATIVE_PATTERN,
  REACT_FORBIDDEN_PATTERN,
  GAME_DEEP_PATTERN,
  STORAGE_SELF_TEST_PATTERN,
  STORAGE_SUBMODULE_DEEP_PATTERN,
  DB_ENGINE_DEEP_PATTERN,
  HANDLERS_DEEP_PATTERN,
  STORAGE_FORBIDDEN_SLICES_PATTERN,
];

const UI_COMPONENT_BASE_PATTERNS = [
  DEEP_RELATIVE_PATTERN,
  GAME_DEEP_PATTERN,
  STORAGE_DEEP_PATTERN,
  UI_SUBMODULE_DEEP_PATTERN,
  UI_FORBIDDEN_SLICES_PATTERN,
  TESTING_PATTERN,
];

const UI_PROD_PATTERNS = [...UI_COMPONENT_BASE_PATTERNS, UI_SELF_PATTERN];

const UI_TEST_PATTERNS = [
  DEEP_RELATIVE_PATTERN,
  GAME_DEEP_PATTERN,
  STORAGE_DEEP_PATTERN,
  UI_SELF_TEST_PATTERN,
  UI_SUBMODULE_DEEP_PATTERN,
  UI_FORBIDDEN_SLICES_PATTERN,
];

const APP_PROD_PATTERNS = [
  DEEP_RELATIVE_PATTERN,
  REACT_FORBIDDEN_PATTERN,
  GAME_DEEP_PATTERN,
  RENDERER_DEEP_PATTERN,
  INPUT_DEEP_PATTERN,
  STORAGE_DEEP_PATTERN,
  UI_DEEP_PATTERN,
  APP_SELF_PATTERN,
  APP_FORBIDDEN_SLICES_PATTERN,
  TESTING_PATTERN,
];

const APP_TEST_PATTERNS = [
  DEEP_RELATIVE_PATTERN,
  REACT_FORBIDDEN_PATTERN,
  GAME_DEEP_PATTERN,
  RENDERER_DEEP_PATTERN,
  INPUT_DEEP_PATTERN,
  STORAGE_DEEP_PATTERN,
  UI_DEEP_PATTERN,
  APP_SELF_PATTERN,
  APP_FORBIDDEN_SLICES_PATTERN,
];

const DOM_RESTRICTED_GLOBALS = [
  'error',
  'window',
  'document',
  'localStorage',
  'sessionStorage',
  'indexedDB',
];

const STORAGE_PURE_RESTRICTED_GLOBALS = [
  'error',
  'window',
  'document',
  'localStorage',
  'sessionStorage',
  'indexedDB',
  'navigator',
];

const STORAGE_COORDINATOR_RESTRICTED_GLOBALS = [
  'error',
  'window',
  'document',
  'sessionStorage',
];

const GAME_RESTRICTED_GLOBALS = [
  'error',
  'window',
  'document',
  'localStorage',
  'sessionStorage',
  'indexedDB',
  'navigator',
];

const IMPORT_SORT_GROUPS = [
  // Side-effect imports (e.g. './styles/main.css').
  ['^\\u0000'],
  // Node/Bun built-ins and third-party packages.
  ['^node:', '^bun:', '^@(?!/)\\w', '^(?!src/)\\w'],
  // Root-based internal imports ('src/...').
  ['^src/'],
  // Single-level parent ('../') and same-directory ('./') relative imports.
  ['^\\.\\.', '^\\.'],
];

export default defineConfig([
  globalIgnores([
    'dist',
    'coverage',
    'playwright-report',
    'test-results',
    '**/*.module.css.d.ts',
    '**/*.module.d.css.ts',
  ]),
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{js,mjs,ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.browser,
    },
    plugins: {
      'simple-import-sort': simpleImportSort,
    },
    rules: {
      'max-params': ['error', 3],
      'max-lines-per-function': [
        'error',
        { max: 40, skipBlankLines: true, skipComments: true },
      ],
      complexity: ['error', 10],
      'max-depth': ['error', 3],
      'no-restricted-imports': ['error', { patterns: [DEEP_RELATIVE_PATTERN] }],
      'simple-import-sort/imports': ['error', { groups: IMPORT_SORT_GROUPS }],
      'simple-import-sort/exports': 'error',
    },
  },
  {
    files: ['src/ui/**/*.{ts,tsx}'],
    plugins: {
      'react-hooks': reactHooks,
    },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
    },
  },
  {
    files: ['src/game/grid/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            ...GAME_PROD_PATTERNS,
            GAME_PARENT_BARREL_PATTERN,
            {
              regex:
                '^(?:\\./)*\\.\\./(?:walls|targets|engine)' +
                '(?:\\.[cm]?[jt]s)?(?:/|$)',
              message: 'src/game/grid cannot import walls, targets, or engine.',
            },
          ],
        },
      ],
      'no-restricted-globals': GAME_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/game/walls/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            ...GAME_PROD_PATTERNS,
            GAME_PARENT_BARREL_PATTERN,
            {
              regex:
                '^(?:\\./)*\\.\\./(?:targets|engine)(?:\\.[cm]?[jt]s)?(?:/|$)',
              message: 'src/game/walls cannot import targets or engine.',
            },
          ],
        },
      ],
      'no-restricted-globals': GAME_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/game/targets/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            ...GAME_PROD_PATTERNS,
            GAME_PARENT_BARREL_PATTERN,
            {
              regex: '^(?:\\./)*\\.\\./engine(?:\\.[cm]?[jt]s)?(?:/|$)',
              message: 'src/game/targets cannot import engine.',
            },
          ],
        },
      ],
      'no-restricted-globals': GAME_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/game/engine/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [...GAME_PROD_PATTERNS, GAME_PARENT_BARREL_PATTERN],
        },
      ],
      'no-restricted-globals': GAME_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/game/**/*.ts'],
    ignores: [
      '**/*.test.ts',
      'src/game/grid/**/*.ts',
      'src/game/walls/**/*.ts',
      'src/game/targets/**/*.ts',
      'src/game/engine/**/*.ts',
      'src/game/testing/**/*.ts',
    ],
    rules: {
      'no-restricted-imports': ['error', { patterns: GAME_PROD_PATTERNS }],
      'no-restricted-globals': GAME_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/game/**/*.test.ts', 'src/game/testing/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: GAME_TEST_PATTERNS }],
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
            DEEP_RELATIVE_PATTERN,
            REACT_FORBIDDEN_PATTERN,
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
            {
              regex: '^src/',
              message:
                'src/renderer/sketch must stay generic and self-contained.',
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
            DEEP_RELATIVE_PATTERN,
            REACT_FORBIDDEN_PATTERN,
            {
              regex:
                '^(?!\\.\\./(?:noise|line|circle|pen)$)(?:\\./)*\\.\\.(?:/|$)',
              message:
                'Sketch tests may only import sketch or testing/testUtils.',
            },
            {
              regex: '^src/(?!renderer/testing/testUtils$)',
              message:
                'Sketch tests may only import sketch or ' +
                'src/renderer/testing/testUtils.',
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
            {
              regex: '^(?:\\./)*\\.\\.(?:/|$)',
              message: 'Entity renderers cannot import sibling entity folders.',
            },
            {
              regex: '^src/renderer/entities(?:/|$)',
              message: 'Entity renderers cannot import sibling entity folders.',
            },
            {
              regex:
                '^src/renderer(?:/(?:index|boardRenderer)(?:\\.[cm]?[jt]s)?)?$',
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
            DEEP_RELATIVE_PATTERN,
            REACT_FORBIDDEN_PATTERN,
            GAME_DEEP_PATTERN,
            ENTITY_DEEP_PATTERN,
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
                '^(?:\\./)*\\.\\./' +
                '(?:swipe|keyboard|inputController|index)' +
                '(?:\\.[cm]?[jt]s)?(?:/|$)',
              message:
                'Input submodules cannot import siblings or inputController.',
            },
            {
              regex: '^(?:\\./)*\\.\\./?$',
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
    files: [
      'src/storage/db/indexedDb/**/*.ts',
      'src/storage/db/localStorage/**/*.ts',
      'src/storage/db/memory/**/*.ts',
    ],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            ...STORAGE_PROD_PATTERNS,
            {
              regex:
                '^(?:\\./)*\\.\\./' +
                '(?:indexedDb|localStorage|memory|fallbackDatabase|index)' +
                '(?:\\.[cm]?[jt]s)?(?:/|$)',
              message:
                'Database engines cannot import sibling engines or fallback.',
            },
            {
              regex: '^(?:\\./)*\\.\\./?$',
              message: 'Database engines cannot import parent barrels.',
            },
          ],
        },
      ],
      'no-restricted-globals': STORAGE_PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/storage/db/**/*.ts'],
    ignores: [
      '**/*.test.ts',
      'src/storage/db/fallbackDatabase.ts',
      'src/storage/db/indexedDb/**/*.ts',
      'src/storage/db/localStorage/**/*.ts',
      'src/storage/db/memory/**/*.ts',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            ...STORAGE_PROD_PATTERNS,
            {
              regex:
                '^(?:\\./)*\\.\\./' +
                '(?:gameState|leaderboard|commands|queries|gameStorage|index)' +
                '(?:\\.[cm]?[jt]s)?(?:/|$)',
              message: 'src/storage/db cannot import upper storage layers.',
            },
            {
              regex: '^(?:\\./)*\\.\\./?$',
              message: 'Storage submodules cannot import parent barrels.',
            },
          ],
        },
      ],
      'no-restricted-globals': STORAGE_PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/storage/db/fallbackDatabase.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            ...STORAGE_PROD_PATTERNS,
            {
              regex:
                '^(?:\\./)*\\.\\./' +
                '(?:gameState|leaderboard|commands|queries|gameStorage|index)' +
                '(?:\\.[cm]?[jt]s)?(?:/|$)',
              message: 'src/storage/db cannot import upper storage layers.',
            },
            {
              regex: '^(?:\\./)*\\.\\./?$',
              message: 'Storage submodules cannot import parent barrels.',
            },
          ],
        },
      ],
      'no-restricted-globals': STORAGE_COORDINATOR_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/storage/gameState/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            ...STORAGE_PROD_PATTERNS,
            {
              regex:
                '^(?:\\./)*\\.\\./' +
                '(?:leaderboard|commands|queries|gameStorage|index)' +
                '(?:\\.[cm]?[jt]s)?(?:/|$)',
              message: 'src/storage/gameState cannot import upper layers.',
            },
            {
              regex: '^(?:\\./)*\\.\\./?$',
              message: 'Storage submodules cannot import parent barrels.',
            },
          ],
        },
      ],
      'no-restricted-globals': STORAGE_PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/storage/leaderboard/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            ...STORAGE_PROD_PATTERNS,
            {
              regex:
                '^(?:\\./)*\\.\\./' +
                '(?:gameState|commands|queries|gameStorage|index)' +
                '(?:\\.[cm]?[jt]s)?(?:/|$)',
              message: 'src/storage/leaderboard cannot import upper layers.',
            },
            {
              regex: '^(?:\\./)*\\.\\./?$',
              message: 'Storage submodules cannot import parent barrels.',
            },
          ],
        },
      ],
      'no-restricted-globals': STORAGE_PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/storage/commands/handlers/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            ...STORAGE_HANDLER_BASE_PATTERNS,
            COMMAND_HANDLERS_STORAGE_PATTERN,
            {
              regex:
                '^(?:\\./)*\\.\\./' +
                '(?:commandBus|createStorageCommandBus|index)' +
                '(?:\\.[cm]?[jt]s)?(?:/|$)',
              message: 'Command handlers cannot import the command bus.',
            },
            {
              regex: '^(?:\\./)*\\.\\./?$',
              message: 'Command handlers cannot import parent barrels.',
            },
          ],
        },
      ],
      'no-restricted-globals': STORAGE_PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/storage/commands/**/*.ts'],
    ignores: ['**/*.test.ts', 'src/storage/commands/handlers/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            ...STORAGE_PROD_PATTERNS,
            {
              regex:
                '^(?:\\./)*\\.\\./' +
                '(?:queries|gameStorage|index)(?:\\.[cm]?[jt]s)?(?:/|$)',
              message: 'CQRS commands cannot import queries or gameStorage.',
            },
            {
              regex: '^(?:\\./)*\\.\\./?$',
              message: 'Storage submodules cannot import parent barrels.',
            },
          ],
        },
      ],
      'no-restricted-globals': STORAGE_PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/storage/queries/handlers/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            ...STORAGE_HANDLER_BASE_PATTERNS,
            QUERY_HANDLERS_STORAGE_PATTERN,
            {
              regex:
                '^(?:\\./)*\\.\\./' +
                '(?:queryBus|createStorageQueryBus|index)' +
                '(?:\\.[cm]?[jt]s)?(?:/|$)',
              message: 'Query handlers cannot import the query bus.',
            },
            {
              regex: '^(?:\\./)*\\.\\./?$',
              message: 'Query handlers cannot import parent barrels.',
            },
          ],
        },
      ],
      'no-restricted-globals': STORAGE_PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/storage/queries/**/*.ts'],
    ignores: ['**/*.test.ts', 'src/storage/queries/handlers/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            ...STORAGE_PROD_PATTERNS,
            {
              regex:
                '^(?:\\./)*\\.\\./' +
                '(?:commands|db|gameStorage|index)(?:\\.[cm]?[jt]s)?(?:/|$)',
              message:
                'CQRS queries are read-only and cannot import commands or db.',
            },
            {
              regex: '^(?:\\./)*\\.\\./?$',
              message: 'Storage submodules cannot import parent barrels.',
            },
          ],
        },
      ],
      'no-restricted-globals': STORAGE_PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/storage/**/*.ts'],
    ignores: [
      '**/*.test.ts',
      'src/storage/db/**/*.ts',
      'src/storage/gameState/**/*.ts',
      'src/storage/leaderboard/**/*.ts',
      'src/storage/commands/**/*.ts',
      'src/storage/queries/**/*.ts',
      'src/storage/testing/**/*.ts',
    ],
    rules: {
      'no-restricted-imports': ['error', { patterns: STORAGE_PROD_PATTERNS }],
      'no-restricted-globals': STORAGE_PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: [
      'src/storage/db/**/*.test.ts',
      'src/storage/gameState/**/*.test.ts',
      'src/storage/leaderboard/**/*.test.ts',
      'src/storage/commands/**/*.test.ts',
      'src/storage/queries/**/*.test.ts',
    ],
    rules: {
      'no-restricted-imports': ['error', { patterns: STORAGE_TEST_PATTERNS }],
      'no-restricted-globals': STORAGE_PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/storage/**/*.test.ts', 'src/storage/testing/**/*.ts'],
    ignores: [
      'src/storage/db/**/*.test.ts',
      'src/storage/gameState/**/*.test.ts',
      'src/storage/leaderboard/**/*.test.ts',
      'src/storage/commands/**/*.test.ts',
      'src/storage/queries/**/*.test.ts',
    ],
    rules: {
      'no-restricted-imports': ['error', { patterns: STORAGE_TEST_PATTERNS }],
    },
  },
  {
    files: ['src/ui/utils/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            ...UI_PROD_PATTERNS,
            REACT_FORBIDDEN_PATTERN,
            {
              regex: '^(?:\\.{1,2}/|src/)domIds(?:\\.[cm]?[jt]sx?)?(?:/|$)',
              message: 'src/ui/utils must stay pure without DOM IDs.',
            },
            {
              regex:
                '^(?:\\./)*\\.\\./' +
                '(?:components|state|gameUi|index)(?:\\.[cm]?[jt]sx?)?(?:/|$)',
              message: 'src/ui/utils cannot import UI components or state.',
            },
            {
              regex: '^(?:\\./)*\\.\\./?$',
              message: 'UI submodules cannot import the parent src/ui barrel.',
            },
          ],
        },
      ],
      'no-restricted-globals': DOM_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/ui/state/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            ...UI_PROD_PATTERNS,
            REDUX_REACT_FORBIDDEN_PATTERN,
            {
              regex: '^(?:\\.{1,2}/|src/)domIds(?:\\.[cm]?[jt]sx?)?(?:/|$)',
              message: 'src/ui/state must stay pure without DOM IDs.',
            },
            {
              regex:
                '^(?:\\./)*\\.\\./' +
                '(?:components|utils|gameUi|index)(?:\\.[cm]?[jt]sx?)?(?:/|$)',
              message: 'src/ui/state cannot import UI components or utils.',
            },
            {
              regex: '^(?:\\./)*\\.\\./?$',
              message: 'UI submodules cannot import the parent src/ui barrel.',
            },
          ],
        },
      ],
      'no-restricted-globals': DOM_RESTRICTED_GLOBALS,
    },
  },
  {
    files: [
      'src/ui/components/backArrowIcon/**/*.{ts,tsx}',
      'src/ui/components/button/**/*.{ts,tsx}',
      'src/ui/components/menuEmblem/**/*.{ts,tsx}',
      'src/ui/components/menuIcon/**/*.{ts,tsx}',
      'src/ui/components/reloadIcon/**/*.{ts,tsx}',
    ],
    ignores: ['**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            ...UI_PROD_PATTERNS,
            REDUX_FORBIDDEN_PATTERN,
            {
              regex: '^(?:\\.{1,2}/|src/)domIds(?:\\.[cm]?[jt]sx?)?(?:/|$)',
              message: 'Leaf UI components receive ids via props, not domIds.',
            },
            {
              regex: '^(?:\\./)*\\.\\.(?:/|$)',
              message: 'Leaf UI components cannot import sibling components.',
            },
          ],
        },
      ],
      'no-restricted-globals': DOM_RESTRICTED_GLOBALS,
    },
  },
  {
    files: [
      'src/ui/components/hud/**/*.{ts,tsx}',
      'src/ui/components/menu/**/*.{ts,tsx}',
      'src/ui/components/gameOver/**/*.{ts,tsx}',
      'src/ui/components/leaderboard/**/*.{ts,tsx}',
    ],
    ignores: ['**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            ...UI_COMPONENT_BASE_PATTERNS,
            UI_SELF_SCREEN_PATTERN,
            {
              regex:
                '^(?:\\./)*\\.\\./' +
                '(?:hud|menu|gameOver|leaderboard|shell|index)' +
                '(?:\\.[cm]?[jt]sx?)?(?:/|$)',
              message: 'UI screens cannot import sibling screens or shell.',
            },
            {
              regex: '^(?:\\./)*\\.\\./?$',
              message:
                'UI components cannot import the parent components barrel.',
            },
          ],
        },
      ],
      'no-restricted-globals': DOM_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/ui/components/shell/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            ...UI_COMPONENT_BASE_PATTERNS,
            UI_SELF_SCREEN_PATTERN,
            {
              regex:
                '^(?:\\./)*\\.\\./' +
                '(?:backArrowIcon|button|menuEmblem|menuIcon|reloadIcon|' +
                'index)(?:\\.[cm]?[jt]sx?)?(?:/|$)',
              message: 'GameUiShell composes screen barrels, not leaf parts.',
            },
            {
              regex: '^(?:\\./)*\\.\\./?$',
              message:
                'GameUiShell cannot import the parent components barrel.',
            },
          ],
        },
      ],
      'no-restricted-globals': DOM_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/ui/**/*.{ts,tsx}'],
    ignores: [
      '**/*.test.{ts,tsx}',
      'src/ui/utils/**/*.{ts,tsx}',
      'src/ui/state/**/*.{ts,tsx}',
      'src/ui/components/backArrowIcon/**/*.{ts,tsx}',
      'src/ui/components/button/**/*.{ts,tsx}',
      'src/ui/components/hud/**/*.{ts,tsx}',
      'src/ui/components/menu/**/*.{ts,tsx}',
      'src/ui/components/menuEmblem/**/*.{ts,tsx}',
      'src/ui/components/menuIcon/**/*.{ts,tsx}',
      'src/ui/components/reloadIcon/**/*.{ts,tsx}',
      'src/ui/components/gameOver/**/*.{ts,tsx}',
      'src/ui/components/leaderboard/**/*.{ts,tsx}',
      'src/ui/components/shell/**/*.{ts,tsx}',
      'src/ui/testing/**/*.{ts,tsx}',
    ],
    rules: {
      'no-restricted-imports': ['error', { patterns: UI_PROD_PATTERNS }],
      'no-restricted-globals': DOM_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/ui/**/*.test.{ts,tsx}', 'src/ui/testing/**/*.{ts,tsx}'],
    ignores: ['src/ui/utils/**/*.test.ts', 'src/ui/state/**/*.test.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: UI_TEST_PATTERNS }],
    },
  },
  {
    files: ['src/ui/utils/**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [...UI_TEST_PATTERNS, REACT_FORBIDDEN_PATTERN] },
      ],
      'no-restricted-globals': DOM_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/ui/state/**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [...UI_TEST_PATTERNS, REDUX_REACT_FORBIDDEN_PATTERN] },
      ],
      'no-restricted-globals': DOM_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/app/**/*.ts'],
    ignores: ['**/*.test.ts', 'src/app/testing/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: APP_PROD_PATTERNS }],
      'no-restricted-globals': DOM_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/app/**/*.test.ts', 'src/app/testing/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: APP_TEST_PATTERNS }],
      'no-restricted-globals': DOM_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/main.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            DEEP_RELATIVE_PATTERN,
            REACT_FORBIDDEN_PATTERN,
            GAME_DEEP_PATTERN,
            RENDERER_DEEP_PATTERN,
            INPUT_DEEP_PATTERN,
            STORAGE_DEEP_PATTERN,
            UI_DEEP_PATTERN,
            APP_DEEP_PATTERN,
            DEV_DEEP_PATTERN,
            TESTING_PATTERN,
          ],
        },
      ],
    },
  },
  {
    files: ['src/dev/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            DEEP_RELATIVE_PATTERN,
            REACT_FORBIDDEN_PATTERN,
            GAME_DEEP_PATTERN,
            RENDERER_DEEP_PATTERN,
            INPUT_DEEP_PATTERN,
            STORAGE_DEEP_PATTERN,
            UI_DEEP_PATTERN,
            APP_DEEP_PATTERN,
            DEV_SELF_PATTERN,
            TESTING_PATTERN,
          ],
        },
      ],
    },
  },
  {
    files: ['src/dev/**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            DEEP_RELATIVE_PATTERN,
            REACT_FORBIDDEN_PATTERN,
            GAME_DEEP_PATTERN,
            RENDERER_DEEP_PATTERN,
            INPUT_DEEP_PATTERN,
            STORAGE_DEEP_PATTERN,
            UI_DEEP_PATTERN,
            APP_DEEP_PATTERN,
            DEV_SELF_PATTERN,
            EXTERNAL_TESTING_PATTERN,
          ],
        },
      ],
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: [
      'src/game/**/*.{ts,tsx}',
      'src/renderer/**/*.{ts,tsx}',
      'src/input/**/*.{ts,tsx}',
      'src/storage/**/*.{ts,tsx}',
      'src/ui/**/*.{ts,tsx}',
      'src/app/**/*.{ts,tsx}',
      'src/dev/**/*.{ts,tsx}',
      'src/main.ts',
      '**/*.test.{ts,tsx}',
      'src/**/testing/**/*.{ts,tsx}',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            DEEP_RELATIVE_PATTERN,
            REACT_FORBIDDEN_PATTERN,
            GAME_DEEP_PATTERN,
            RENDERER_DEEP_PATTERN,
            INPUT_DEEP_PATTERN,
            STORAGE_DEEP_PATTERN,
            UI_DEEP_PATTERN,
            APP_DEEP_PATTERN,
            DEV_PATTERN,
            TESTING_PATTERN,
          ],
        },
      ],
    },
  },
  {
    files: ['src/**/*.test.{ts,tsx}', 'src/**/testing/**/*.{ts,tsx}'],
    ignores: [
      'src/game/**/*.{ts,tsx}',
      'src/renderer/**/*.{ts,tsx}',
      'src/input/**/*.{ts,tsx}',
      'src/storage/**/*.{ts,tsx}',
      'src/ui/**/*.{ts,tsx}',
      'src/app/**/*.{ts,tsx}',
      'src/dev/**/*.{ts,tsx}',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            DEEP_RELATIVE_PATTERN,
            REACT_FORBIDDEN_PATTERN,
            GAME_DEEP_PATTERN,
            RENDERER_DEEP_PATTERN,
            INPUT_DEEP_PATTERN,
            STORAGE_DEEP_PATTERN,
            UI_DEEP_PATTERN,
            APP_DEEP_PATTERN,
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
            DEEP_RELATIVE_PATTERN,
            REACT_FORBIDDEN_PATTERN,
            {
              regex: '^(?:\\.\\./src/|src/)game/',
              message:
                'Import from the src/game barrel instead of deep internals.',
            },
            {
              regex: '^(?:\\.\\./src/|src/)renderer/(?!testing/testData$)',
              message:
                'Import from src/renderer barrel or renderer/testing/testData.',
            },
            {
              regex: '^(?:\\.\\./src/|src/)input/',
              message:
                'Import from the src/input barrel instead of deep internals.',
            },
            {
              regex: '^(?:\\.\\./src/|src/)storage/',
              message:
                'Import from the src/storage barrel instead of deep internals.',
            },
            {
              regex: '^(?:\\.\\./src/|src/)ui/',
              message:
                'Import from the src/ui barrel instead of deep internals.',
            },
            {
              regex: '^(?:\\.\\./src/|src/)app/',
              message:
                'Import from the src/app barrel instead of deep internals.',
            },
            {
              regex: '^(?:\\.\\./src/|src/)dev/',
              message:
                'Import from the src/dev barrel instead of deep internals.',
            },
            {
              regex: '^(?:\\.\\./src/|src/)main(?:\\.[cm]?[jt]s)?$',
              message: 'E2E tests cannot import browser bootstrap src/main.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['**/*.{test,spec}.{ts,tsx}'],
    rules: {
      'max-lines-per-function': 'off',
    },
  },
  {
    files: [
      'eslint.config.js',
      'vite.config.ts',
      'playwright.config.ts',
      'scripts/**/*.mjs',
      'tests/**/*.ts',
    ],
    languageOptions: {
      globals: globals.node,
    },
  },
  eslintConfigPrettier,
]);
