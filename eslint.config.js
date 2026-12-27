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
  message: 'Import game submodules through their folder barrel.',
};

const TUTORIAL_DEEP_PATTERN = {
  regex: '^(?:\\.{1,2}/|src/)tutorial/',
  message: 'Import from the src/tutorial barrel instead of deep internals.',
};

const TUTORIAL_SELF_PATTERN = {
  regex: '^(?:\\.{1,2}/|src/)tutorial(?:/|$)',
  message:
    'Use direct relative imports inside src/tutorial instead of /tutorial.',
};

const TUTORIAL_FORBIDDEN_SLICES_PATTERN = {
  regex:
    '^(?:\\.{1,2}/|src/)' +
    '(?:renderer|input|storage|audio|ui|app|dev|pwa|main|domIds|styles)' +
    '(?:\\.[cm]?[jt]sx?)?(?:/|$)',
  message: 'src/tutorial may only import src/game and its own internals.',
};

const GAME_PARENT_BARREL_PATTERN = {
  regex: '^(?:\\./)*\\.\\.(?:/index(?:\\.[cm]?[jt]sx?)?)?/?$',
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
    '(?:renderer|tutorial|audio|dev|pwa|main|domIds|storage|ui|app|styles)' +
    '(?:\\.[cm]?[jt]sx?)?(?:/|$)',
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
  regex:
    '^(?:react(?:-dom|-redux)?|@reduxjs/toolkit|@testing-library/react)(?:/|$)',
  message: 'Only src/ui may import React or Redux packages.',
};

const REDUX_REACT_FORBIDDEN_PATTERN = {
  regex: '^(?:react(?:-dom|-redux)?|@testing-library/react)(?:/|$)',
  message: 'src/ui/state must stay pure Redux without React bindings.',
};

const REDUX_FORBIDDEN_PATTERN = {
  regex: '^(?:react-redux|@reduxjs/toolkit)(?:/|$)',
  message: 'Leaf UI components must stay pure presentational without Redux.',
};

const STORAGE_FORBIDDEN_SLICES_PATTERN = {
  regex:
    '^(?:\\.{1,2}/|src/)' +
    '(?:renderer|input|tutorial|audio|dev|pwa|main|domIds|ui|app|styles)' +
    '(?:\\.[cm]?[jt]sx?)?(?:/|$)',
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
    '(?:/(?!(?:state|utils|types|' +
    'testing/(?:recordingCallbacks|testData|testUtils))$)|$)',
  message: 'Use relative imports inside src/ui or allowed internal barrels.',
};

const UI_SUBMODULE_DEEP_PATTERN = {
  regex:
    '^(?:\\.{1,2}/|src/ui/)' +
    '(?:components/[^/]+/|(?!(?:components|testing)/)[^/]+/)',
  message: 'Import UI submodules through their folder barrel.',
};

const UI_DOM_IDS_FORBIDDEN_PATTERN = {
  regex: '^(?:\\.{1,2}/|src/)domIds(?:\\.[cm]?[jt]sx?)?(?:/|$)',
  message: 'Pure UI modules and tests must stay pure without DOM IDs.',
};

const UI_PARENT_BARREL_PATTERN = {
  regex: '^(?:\\./)*\\.\\./?$',
  message: 'UI submodules cannot import the parent src/ui barrel.',
};

const UI_REACT_HARNESS_FORBIDDEN_PATTERN = {
  regex: '^(?:\\.{1,2}/|src/ui/)testing/testUtils(?:\\.[cm]?[jt]sx?)?(?:/|$)',
  message: 'Pure UI tests cannot import the React rendering harness.',
};

const UI_UTILS_CROSS_SUBMODULE_PATTERN = {
  regex:
    '^(?:(?:\\./)*\\.\\./|src/ui/)' +
    '(?:components|state|gameUi|index)(?:\\.[cm]?[jt]sx?)?(?:/|$)',
  message: 'src/ui/utils cannot import UI components or state.',
};

const UI_STATE_CROSS_SUBMODULE_PATTERN = {
  regex:
    '^(?:(?:\\./)*\\.\\./|src/ui/)' +
    '(?:components|utils|gameUi|index)(?:\\.[cm]?[jt]sx?)?(?:/|$)',
  message: 'src/ui/state cannot import UI components or utils.',
};

const UI_FORBIDDEN_SLICES_PATTERN = {
  regex:
    '^(?:\\.{1,2}/|src/)' +
    '(?:renderer|input|tutorial|audio|dev|pwa|main|app|styles)' +
    '(?:\\.[cm]?[jt]sx?)?(?:/|$)',
  message:
    'src/ui cannot import renderer, input, tutorial, audio, app, dev, pwa, ' +
    'or main.',
};

const UI_COMPONENT_FORBIDDEN_SLICES_PATTERN = {
  regex:
    '^(?:src/(?:renderer|input|tutorial|audio|dev|pwa|main|app|styles)|' +
    '\\.{1,2}/(?:renderer|input|audio|dev|pwa|main|app|styles))' +
    '(?:\\.[cm]?[jt]sx?)?(?:/|$)',
  message:
    'src/ui cannot import renderer, input, tutorial, audio, app, dev, pwa, ' +
    'or main.',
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
    '(?:dev|pwa|main|domIds|styles)(?:\\.[cm]?[jt]sx?)?(?:/|$)',
  message: 'src/app cannot import dev, pwa, main, domIds, or styles.',
};

const STORAGE_SLICE_PATTERN = {
  regex: '^(?:\\.{1,2}/|src/)storage(?:\\.[cm]?[jt]sx?)?(?:/|$)',
  message: 'tutorialController must stay storage-blind without src/storage.',
};

const STORAGE_BACKED_APP_PATTERN = {
  regex: '^\\.(?:/(?:(?:playSession|gameApp|index)(?:\\.[cm]?[jt]sx?)?)?)?$',
  message: 'tutorialController cannot import storage-backed app modules.',
};

const DEV_DEEP_PATTERN = {
  regex: '^(?:\\.{1,2}/|(?:\\.\\./)?src/)dev/',
  message: 'Import from the src/dev barrel instead of deep internals.',
};

const DEV_SELF_PATTERN = {
  regex: '^(?:\\.{1,2}/|(?:\\.\\./)?src/)dev(?:/|$)',
  message: 'Use direct relative imports inside src/dev instead of /dev.',
};

const DEV_FORBIDDEN_SLICES_PATTERN = {
  regex:
    '^(?:\\.{1,2}/|src/)' +
    '(?:input|tutorial|audio|ui|app|pwa|main|styles)' +
    '(?:\\.[cm]?[jt]sx?)?(?:/|$)',
  message:
    'src/dev may only import game, renderer, storage, domIds, and itself.',
};

const AUDIO_DEEP_PATTERN = {
  regex: '^(?:\\.{1,2}/|(?:\\.{1,2}/)?src/)audio/',
  message: 'Import from the src/audio barrel instead of deep internals.',
};

const AUDIO_ROOT_PARENT_PATTERN = {
  regex: '^\\.\\.(?:/|$)',
  message: 'Root files in src/audio cannot import parent directories.',
};

const AUDIO_SELF_PATTERN = {
  regex: '^(?:\\.{1,2}/|src/)audio(?:/|$)',
  message: 'Use direct relative imports inside src/audio instead of /audio.',
};

const AUDIO_PROD_FORBIDDEN_SLICES_PATTERN = {
  regex:
    '^(?:\\.{1,2}/|src/)' +
    '(?:game|renderer|input|storage|tutorial|ui|app|dev|pwa|main|domIds|' +
    'styles|testing)(?:\\.[cm]?[jt]sx?)?(?:/|$)',
  message: 'src/audio must stay pure with zero sibling slice imports.',
};

const AUDIO_TEST_FORBIDDEN_SLICES_PATTERN = {
  regex:
    '^(?:\\.{1,2}/|src/)' +
    '(?:game|renderer|input|storage|tutorial|ui|app|dev|pwa|main|domIds|' +
    'styles)(?:\\.[cm]?[jt]sx?)?(?:/|$)',
  message: 'src/audio tests must stay pure with zero sibling slice imports.',
};

const PWA_DEEP_PATTERN = {
  regex: '^(?:\\.{1,2}/|(?:\\.{1,2}/)?src/)pwa/',
  message: 'Import from the src/pwa barrel instead of deep internals.',
};

const PWA_ROOT_PARENT_PATTERN = {
  regex: '^\\.\\.(?:/|$)',
  message: 'Root files in src/pwa cannot import parent directories.',
};

const PWA_SELF_PATTERN = {
  regex: '^(?:\\.{1,2}/|src/)pwa(?:/|$)',
  message: 'Use direct relative imports inside src/pwa instead of /pwa.',
};

const PWA_PROD_FORBIDDEN_SLICES_PATTERN = {
  regex:
    '^(?:\\.{1,2}/|src/)' +
    '(?:game|renderer|input|storage|tutorial|audio|ui|app|dev|main|domIds|' +
    'styles|testing)(?:\\.[cm]?[jt]sx?)?(?:/|$)',
  message: 'src/pwa must stay pure with zero sibling slice or DOM imports.',
};

const PWA_TEST_FORBIDDEN_SLICES_PATTERN = {
  regex:
    '^(?:\\.{1,2}/|src/)' +
    '(?:game|renderer|input|storage|tutorial|audio|ui|app|dev|main|domIds|' +
    'styles)(?:\\.[cm]?[jt]sx?)?(?:/|$)',
  message: 'src/pwa tests must stay pure with zero sibling slice imports.',
};

const DEV_PATTERN = {
  regex: '^(?:\\.{1,2}/|(?:\\.\\./)?src/)dev(?:/|$)',
  message: 'Only src/main.ts and E2E tests may import src/dev.',
};

const UPPER_LAYERS_PATTERN = {
  regex:
    '^(?:\\.{1,2}/|src/)' +
    '(?:main|domIds|input|storage|tutorial|audio|ui|app|pwa)' +
    '(?:\\.[cm]?[jt]sx?)?(?:/|$)',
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
    '(?:renderer|dev|pwa|main|domIds|input|storage|tutorial|audio|ui|app|' +
    'styles|testing)(?:\\.[cm]?[jt]sx?)?(?:/|$)',
  message: 'src/game must stay pure with zero renderer, DOM, or test imports.',
};

const GAME_TEST_PATTERN = {
  regex:
    '^(?:\\.{1,2}/|src/)' +
    '(?:renderer|dev|pwa|main|domIds|input|storage|tutorial|audio|ui|app|' +
    'styles)(?:\\.[cm]?[jt]sx?)?(?:/|$)',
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
  UI_COMPONENT_FORBIDDEN_SLICES_PATTERN,
  TESTING_PATTERN,
];

const UI_PROD_PATTERNS = [
  DEEP_RELATIVE_PATTERN,
  GAME_DEEP_PATTERN,
  STORAGE_DEEP_PATTERN,
  UI_SUBMODULE_DEEP_PATTERN,
  UI_FORBIDDEN_SLICES_PATTERN,
  TESTING_PATTERN,
  UI_SELF_PATTERN,
];

const UI_TEST_PATTERNS = [
  DEEP_RELATIVE_PATTERN,
  GAME_DEEP_PATTERN,
  STORAGE_DEEP_PATTERN,
  UI_SELF_TEST_PATTERN,
  UI_SUBMODULE_DEEP_PATTERN,
  UI_FORBIDDEN_SLICES_PATTERN,
];

const TUTORIAL_PROD_PATTERNS = [
  DEEP_RELATIVE_PATTERN,
  {
    regex: '^(?!\\.{1,2}/|src/game$)',
    message: 'Tutorial production code may only use local modules and game.',
  },
  GAME_DEEP_PATTERN,
  TUTORIAL_SELF_PATTERN,
  TUTORIAL_FORBIDDEN_SLICES_PATTERN,
  TESTING_PATTERN,
];

const TUTORIAL_TEST_PATTERNS = [
  DEEP_RELATIVE_PATTERN,
  REACT_FORBIDDEN_PATTERN,
  GAME_DEEP_PATTERN,
  TUTORIAL_SELF_PATTERN,
  TUTORIAL_FORBIDDEN_SLICES_PATTERN,
  {
    regex: '^src/(?!tutorial/)(?:[^/]+/)*testing(?:/|$)',
    message: 'Tests cannot import external testing folders.',
  },
];

const APP_PROD_PATTERNS = [
  DEEP_RELATIVE_PATTERN,
  REACT_FORBIDDEN_PATTERN,
  GAME_DEEP_PATTERN,
  RENDERER_DEEP_PATTERN,
  INPUT_DEEP_PATTERN,
  STORAGE_DEEP_PATTERN,
  TUTORIAL_DEEP_PATTERN,
  AUDIO_DEEP_PATTERN,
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
  TUTORIAL_DEEP_PATTERN,
  AUDIO_DEEP_PATTERN,
  UI_DEEP_PATTERN,
  APP_SELF_PATTERN,
  APP_FORBIDDEN_SLICES_PATTERN,
];

const DEV_BASE_PATTERNS = [
  DEEP_RELATIVE_PATTERN,
  REACT_FORBIDDEN_PATTERN,
  GAME_DEEP_PATTERN,
  RENDERER_DEEP_PATTERN,
  INPUT_DEEP_PATTERN,
  STORAGE_DEEP_PATTERN,
  AUDIO_DEEP_PATTERN,
  UI_DEEP_PATTERN,
  APP_DEEP_PATTERN,
  DEV_SELF_PATTERN,
  DEV_FORBIDDEN_SLICES_PATTERN,
];

const DEV_PROD_PATTERNS = [...DEV_BASE_PATTERNS, TESTING_PATTERN];

const DEV_TEST_PATTERNS = [
  ...DEV_BASE_PATTERNS,
  {
    regex: '^src/(?!dev/)(?:[^/]+/)*testing(?:/|$)',
    message: 'Tests cannot import external testing folders.',
  },
];

const AUDIO_PROD_PATTERNS = [
  DEEP_RELATIVE_PATTERN,
  {
    regex: '^(?!\\.{1,2}/)',
    message:
      'src/audio production code may only import local relative modules.',
  },
  AUDIO_SELF_PATTERN,
  AUDIO_PROD_FORBIDDEN_SLICES_PATTERN,
  TESTING_PATTERN,
];

const AUDIO_TEST_PATTERNS = [
  DEEP_RELATIVE_PATTERN,
  {
    regex: '^(?!\\.{1,2}/|bun:test$)',
    message:
      'src/audio tests may only import bun:test and local relative modules.',
  },
  AUDIO_SELF_PATTERN,
  AUDIO_TEST_FORBIDDEN_SLICES_PATTERN,
  {
    regex: '^src/(?!audio/)(?:[^/]+/)*testing(?:/|$)',
    message: 'Tests cannot import external testing folders.',
  },
];

const PWA_PROD_PATTERNS = [
  DEEP_RELATIVE_PATTERN,
  {
    regex: '^(?!\\.{1,2}/)',
    message: 'src/pwa production code may only import local relative modules.',
  },
  PWA_SELF_PATTERN,
  PWA_PROD_FORBIDDEN_SLICES_PATTERN,
  TESTING_PATTERN,
];

const PWA_TEST_PATTERNS = [
  DEEP_RELATIVE_PATTERN,
  {
    regex: '^(?!\\.{1,2}/|bun:test$)',
    message:
      'src/pwa tests may only import bun:test and local relative modules.',
  },
  PWA_SELF_PATTERN,
  PWA_TEST_FORBIDDEN_SLICES_PATTERN,
  {
    regex: '^src/(?!pwa/)(?:[^/]+/)*testing(?:/|$)',
    message: 'Tests cannot import external testing folders.',
  },
];

const BASE_RESTRICTED_GLOBALS = [
  'window',
  'document',
  'navigator',
  'sessionStorage',
];

const STORAGE_COORDINATOR_RESTRICTED_GLOBALS = [
  'error',
  ...BASE_RESTRICTED_GLOBALS,
];

const PURE_RESTRICTED_GLOBALS = [
  'error',
  ...BASE_RESTRICTED_GLOBALS,
  'localStorage',
  'indexedDB',
];

const AUDIO_PURE_RESTRICTED_GLOBALS = [
  ...PURE_RESTRICTED_GLOBALS,
  'AudioContext',
  'webkitAudioContext',
];

const NODE_FILES = [
  'eslint.config.js',
  'vite.config.ts',
  'playwright.config.ts',
  'scripts/**/*.{mjs,ts}',
  'tests/**/*.ts',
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
    files: ['**/*.{js,mjs,ts,tsx}'],
    ignores: NODE_FILES,
    languageOptions: {
      globals: globals.browser,
    },
  },
  {
    files: NODE_FILES,
    languageOptions: {
      globals: globals.node,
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
    files: ['src/game/grid/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}'],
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
                '(?:\\.[cm]?[jt]sx?)?(?:/|$)',
              message: 'src/game/grid cannot import walls, targets, or engine.',
            },
          ],
        },
      ],
      'no-restricted-globals': PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/game/walls/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            ...GAME_PROD_PATTERNS,
            GAME_PARENT_BARREL_PATTERN,
            {
              regex:
                '^(?:\\./)*\\.\\./(?:targets|engine)' +
                '(?:\\.[cm]?[jt]sx?)?(?:/|$)',
              message: 'src/game/walls cannot import targets or engine.',
            },
          ],
        },
      ],
      'no-restricted-globals': PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/game/targets/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            ...GAME_PROD_PATTERNS,
            GAME_PARENT_BARREL_PATTERN,
            {
              regex: '^(?:\\./)*\\.\\./engine(?:\\.[cm]?[jt]sx?)?(?:/|$)',
              message: 'src/game/targets cannot import engine.',
            },
          ],
        },
      ],
      'no-restricted-globals': PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/game/engine/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [...GAME_PROD_PATTERNS, GAME_PARENT_BARREL_PATTERN],
        },
      ],
      'no-restricted-globals': PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/game/**/*.{ts,tsx}'],
    ignores: [
      '**/*.test.{ts,tsx}',
      'src/game/grid/**/*.{ts,tsx}',
      'src/game/walls/**/*.{ts,tsx}',
      'src/game/targets/**/*.{ts,tsx}',
      'src/game/engine/**/*.{ts,tsx}',
      'src/game/testing/**/*.{ts,tsx}',
    ],
    rules: {
      'no-restricted-imports': ['error', { patterns: GAME_PROD_PATTERNS }],
      'no-restricted-globals': PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/game/**/*.test.{ts,tsx}', 'src/game/testing/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', { patterns: GAME_TEST_PATTERNS }],
      'no-restricted-globals': PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/tutorial/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}', 'src/tutorial/testing/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', { patterns: TUTORIAL_PROD_PATTERNS }],
      'no-restricted-globals': PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: [
      'src/tutorial/**/*.test.{ts,tsx}',
      'src/tutorial/testing/**/*.{ts,tsx}',
    ],
    rules: {
      'no-restricted-imports': ['error', { patterns: TUTORIAL_TEST_PATTERNS }],
      'no-restricted-globals': PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/renderer/sketch/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}'],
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
      'no-restricted-globals': PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/renderer/sketch/**/*.test.{ts,tsx}'],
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
      'no-restricted-globals': PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/renderer/entities/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}'],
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
                '^src/renderer(?:/(?:index|boardRenderer)' +
                '(?:\\.[cm]?[jt]sx?)?)?$',
              message: 'Entity renderers cannot import boardRenderer or index.',
            },
          ],
        },
      ],
      'no-restricted-globals': PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/renderer/**/*.{ts,tsx}'],
    ignores: [
      '**/*.test.{ts,tsx}',
      'src/renderer/viewport.ts',
      'src/renderer/sketch/**/*.{ts,tsx}',
      'src/renderer/entities/**/*.{ts,tsx}',
      'src/renderer/testing/**/*.{ts,tsx}',
    ],
    rules: {
      'no-restricted-imports': ['error', { patterns: RENDERER_PROD_PATTERNS }],
      'no-restricted-globals': PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/renderer/viewport.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: RENDERER_PROD_PATTERNS }],
    },
  },
  {
    files: [
      'src/renderer/**/*.test.{ts,tsx}',
      'src/renderer/testing/**/*.{ts,tsx}',
    ],
    ignores: ['src/renderer/sketch/**/*.test.{ts,tsx}'],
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
    files: [
      'src/input/swipe/**/*.{ts,tsx}',
      'src/input/keyboard/**/*.{ts,tsx}',
    ],
    ignores: ['**/*.test.{ts,tsx}'],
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
                '(?:\\.[cm]?[jt]sx?)?(?:/|$)',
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
      'no-restricted-globals': PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/input/**/*.{ts,tsx}'],
    ignores: [
      '**/*.test.{ts,tsx}',
      'src/input/inputController.ts',
      'src/input/swipe/**/*.{ts,tsx}',
      'src/input/keyboard/**/*.{ts,tsx}',
      'src/input/testing/**/*.{ts,tsx}',
    ],
    rules: {
      'no-restricted-imports': ['error', { patterns: INPUT_PROD_PATTERNS }],
      'no-restricted-globals': PURE_RESTRICTED_GLOBALS,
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
    files: [
      'src/input/swipe/**/*.test.{ts,tsx}',
      'src/input/keyboard/**/*.test.{ts,tsx}',
    ],
    rules: {
      'no-restricted-imports': ['error', { patterns: INPUT_TEST_PATTERNS }],
      'no-restricted-globals': PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/input/**/*.test.{ts,tsx}', 'src/input/testing/**/*.{ts,tsx}'],
    ignores: [
      'src/input/swipe/**/*.test.{ts,tsx}',
      'src/input/keyboard/**/*.test.{ts,tsx}',
    ],
    rules: {
      'no-restricted-imports': ['error', { patterns: INPUT_TEST_PATTERNS }],
    },
  },
  {
    files: [
      'src/storage/db/indexedDb/**/*.{ts,tsx}',
      'src/storage/db/localStorage/**/*.{ts,tsx}',
      'src/storage/db/memory/**/*.{ts,tsx}',
    ],
    ignores: ['**/*.test.{ts,tsx}'],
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
                '(?:\\.[cm]?[jt]sx?)?(?:/|$)',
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
      'no-restricted-globals': PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/storage/db/**/*.{ts,tsx}'],
    ignores: [
      '**/*.test.{ts,tsx}',
      'src/storage/db/fallbackDatabase.ts',
      'src/storage/db/indexedDb/**/*.{ts,tsx}',
      'src/storage/db/localStorage/**/*.{ts,tsx}',
      'src/storage/db/memory/**/*.{ts,tsx}',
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
                '(?:\\.[cm]?[jt]sx?)?(?:/|$)',
              message: 'src/storage/db cannot import upper storage layers.',
            },
            {
              regex: '^(?:\\./)*\\.\\./?$',
              message: 'Storage submodules cannot import parent barrels.',
            },
          ],
        },
      ],
      'no-restricted-globals': PURE_RESTRICTED_GLOBALS,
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
                '(?:\\.[cm]?[jt]sx?)?(?:/|$)',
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
    files: ['src/storage/gameState/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}'],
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
                '(?:\\.[cm]?[jt]sx?)?(?:/|$)',
              message: 'src/storage/gameState cannot import upper layers.',
            },
            {
              regex: '^(?:\\./)*\\.\\./?$',
              message: 'Storage submodules cannot import parent barrels.',
            },
          ],
        },
      ],
      'no-restricted-globals': PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/storage/leaderboard/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}'],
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
                '(?:\\.[cm]?[jt]sx?)?(?:/|$)',
              message: 'src/storage/leaderboard cannot import upper layers.',
            },
            {
              regex: '^(?:\\./)*\\.\\./?$',
              message: 'Storage submodules cannot import parent barrels.',
            },
          ],
        },
      ],
      'no-restricted-globals': PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/storage/commands/handlers/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}'],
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
                '(?:\\.[cm]?[jt]sx?)?(?:/|$)',
              message: 'Command handlers cannot import the command bus.',
            },
            {
              regex: '^(?:\\./)*\\.\\./?$',
              message: 'Command handlers cannot import parent barrels.',
            },
          ],
        },
      ],
      'no-restricted-globals': PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/storage/commands/**/*.{ts,tsx}'],
    ignores: [
      '**/*.test.{ts,tsx}',
      'src/storage/commands/handlers/**/*.{ts,tsx}',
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
                '(?:queries|gameStorage|index)(?:\\.[cm]?[jt]sx?)?(?:/|$)',
              message: 'CQRS commands cannot import queries or gameStorage.',
            },
            {
              regex: '^(?:\\./)*\\.\\./?$',
              message: 'Storage submodules cannot import parent barrels.',
            },
          ],
        },
      ],
      'no-restricted-globals': PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/storage/queries/handlers/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}'],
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
                '(?:\\.[cm]?[jt]sx?)?(?:/|$)',
              message: 'Query handlers cannot import the query bus.',
            },
            {
              regex: '^(?:\\./)*\\.\\./?$',
              message: 'Query handlers cannot import parent barrels.',
            },
          ],
        },
      ],
      'no-restricted-globals': PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/storage/queries/**/*.{ts,tsx}'],
    ignores: [
      '**/*.test.{ts,tsx}',
      'src/storage/queries/handlers/**/*.{ts,tsx}',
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
                '(?:commands|db|gameStorage|index)(?:\\.[cm]?[jt]sx?)?(?:/|$)',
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
      'no-restricted-globals': PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/storage/**/*.{ts,tsx}'],
    ignores: [
      '**/*.test.{ts,tsx}',
      'src/storage/db/**/*.{ts,tsx}',
      'src/storage/gameState/**/*.{ts,tsx}',
      'src/storage/leaderboard/**/*.{ts,tsx}',
      'src/storage/commands/**/*.{ts,tsx}',
      'src/storage/queries/**/*.{ts,tsx}',
      'src/storage/testing/**/*.{ts,tsx}',
    ],
    rules: {
      'no-restricted-imports': ['error', { patterns: STORAGE_PROD_PATTERNS }],
      'no-restricted-globals': PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: [
      'src/storage/db/**/*.test.{ts,tsx}',
      'src/storage/gameState/**/*.test.{ts,tsx}',
      'src/storage/leaderboard/**/*.test.{ts,tsx}',
      'src/storage/commands/**/*.test.{ts,tsx}',
      'src/storage/queries/**/*.test.{ts,tsx}',
    ],
    rules: {
      'no-restricted-imports': ['error', { patterns: STORAGE_TEST_PATTERNS }],
      'no-restricted-globals': PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: [
      'src/storage/**/*.test.{ts,tsx}',
      'src/storage/testing/**/*.{ts,tsx}',
    ],
    ignores: [
      'src/storage/db/**/*.test.{ts,tsx}',
      'src/storage/gameState/**/*.test.{ts,tsx}',
      'src/storage/leaderboard/**/*.test.{ts,tsx}',
      'src/storage/commands/**/*.test.{ts,tsx}',
      'src/storage/queries/**/*.test.{ts,tsx}',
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
            UI_DOM_IDS_FORBIDDEN_PATTERN,
            UI_UTILS_CROSS_SUBMODULE_PATTERN,
            UI_PARENT_BARREL_PATTERN,
          ],
        },
      ],
      'no-restricted-globals': PURE_RESTRICTED_GLOBALS,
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
            UI_DOM_IDS_FORBIDDEN_PATTERN,
            UI_STATE_CROSS_SUBMODULE_PATTERN,
            UI_PARENT_BARREL_PATTERN,
          ],
        },
      ],
      'no-restricted-globals': PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: [
      'src/ui/components/backArrowIcon/**/*.{ts,tsx}',
      'src/ui/components/button/**/*.{ts,tsx}',
      'src/ui/components/dialog/**/*.{ts,tsx}',
      'src/ui/components/hintIcon/**/*.{ts,tsx}',
      'src/ui/components/menuEmblem/**/*.{ts,tsx}',
      'src/ui/components/menuIcon/**/*.{ts,tsx}',
      'src/ui/components/reloadIcon/**/*.{ts,tsx}',
      'src/ui/components/targetGlyphIcon/**/*.{ts,tsx}',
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
      'no-restricted-globals': PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: [
      'src/ui/components/boardGuide/**/*.{ts,tsx}',
      'src/ui/components/hud/**/*.{ts,tsx}',
      'src/ui/components/menu/**/*.{ts,tsx}',
      'src/ui/components/gameOver/**/*.{ts,tsx}',
      'src/ui/components/leaderboard/**/*.{ts,tsx}',
      'src/ui/components/tutorial/**/*.{ts,tsx}',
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
                '(?:boardGuide|hud|menu|gameOver|leaderboard|tutorial|' +
                'shell|index)(?:\\.[cm]?[jt]sx?)?(?:/|$)',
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
      'no-restricted-globals': PURE_RESTRICTED_GLOBALS,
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
                '(?:backArrowIcon|button|dialog|hintIcon|menuEmblem|menuIcon|' +
                'reloadIcon|targetGlyphIcon|index)(?:\\.[cm]?[jt]sx?)?(?:/|$)',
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
      'no-restricted-globals': PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/ui/components/index.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            ...UI_COMPONENT_BASE_PATTERNS,
            UI_SELF_PATTERN,
            UI_PARENT_BARREL_PATTERN,
          ],
        },
      ],
      'no-restricted-globals': PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/ui/**/*.{ts,tsx}'],
    ignores: [
      '**/*.test.{ts,tsx}',
      'src/ui/utils/**/*.{ts,tsx}',
      'src/ui/state/**/*.{ts,tsx}',
      'src/ui/components/index.ts',
      'src/ui/components/backArrowIcon/**/*.{ts,tsx}',
      'src/ui/components/boardGuide/**/*.{ts,tsx}',
      'src/ui/components/button/**/*.{ts,tsx}',
      'src/ui/components/dialog/**/*.{ts,tsx}',
      'src/ui/components/hintIcon/**/*.{ts,tsx}',
      'src/ui/components/hud/**/*.{ts,tsx}',
      'src/ui/components/menu/**/*.{ts,tsx}',
      'src/ui/components/menuEmblem/**/*.{ts,tsx}',
      'src/ui/components/menuIcon/**/*.{ts,tsx}',
      'src/ui/components/reloadIcon/**/*.{ts,tsx}',
      'src/ui/components/targetGlyphIcon/**/*.{ts,tsx}',
      'src/ui/components/gameOver/**/*.{ts,tsx}',
      'src/ui/components/leaderboard/**/*.{ts,tsx}',
      'src/ui/components/tutorial/**/*.{ts,tsx}',
      'src/ui/components/shell/**/*.{ts,tsx}',
      'src/ui/testing/**/*.{ts,tsx}',
    ],
    rules: {
      'no-restricted-imports': ['error', { patterns: UI_PROD_PATTERNS }],
      'no-restricted-globals': PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/ui/**/*.test.{ts,tsx}', 'src/ui/testing/**/*.{ts,tsx}'],
    ignores: [
      'src/ui/utils/**/*.test.{ts,tsx}',
      'src/ui/state/**/*.test.{ts,tsx}',
      'src/ui/testing/recordingCallbacks.{ts,tsx}',
      'src/ui/testing/testData.{ts,tsx}',
    ],
    rules: {
      'no-restricted-imports': ['error', { patterns: UI_TEST_PATTERNS }],
    },
  },
  {
    files: [
      'src/ui/testing/recordingCallbacks.{ts,tsx}',
      'src/ui/testing/testData.{ts,tsx}',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            ...UI_TEST_PATTERNS,
            REACT_FORBIDDEN_PATTERN,
            UI_DOM_IDS_FORBIDDEN_PATTERN,
            UI_PARENT_BARREL_PATTERN,
            UI_REACT_HARNESS_FORBIDDEN_PATTERN,
            {
              regex:
                '^(?:(?:\\./)*\\.\\./|src/ui/)' +
                '(?:components|state|gameUi|index)(?:\\.[cm]?[jt]sx?)?(?:/|$)',
              message:
                'Pure UI test helpers cannot import UI components or state.',
            },
            {
              regex: '^\\./testUtils(?:\\.[cm]?[jt]sx?)?(?:/|$)',
              message: UI_REACT_HARNESS_FORBIDDEN_PATTERN.message,
            },
          ],
        },
      ],
      'no-restricted-globals': PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/ui/utils/**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            ...UI_TEST_PATTERNS,
            REACT_FORBIDDEN_PATTERN,
            UI_DOM_IDS_FORBIDDEN_PATTERN,
            UI_UTILS_CROSS_SUBMODULE_PATTERN,
            UI_PARENT_BARREL_PATTERN,
            UI_REACT_HARNESS_FORBIDDEN_PATTERN,
          ],
        },
      ],
      'no-restricted-globals': PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/ui/state/**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            ...UI_TEST_PATTERNS,
            REDUX_REACT_FORBIDDEN_PATTERN,
            UI_DOM_IDS_FORBIDDEN_PATTERN,
            UI_STATE_CROSS_SUBMODULE_PATTERN,
            UI_PARENT_BARREL_PATTERN,
            UI_REACT_HARNESS_FORBIDDEN_PATTERN,
          ],
        },
      ],
      'no-restricted-globals': PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/app/tutorialController.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            ...APP_PROD_PATTERNS,
            STORAGE_SLICE_PATTERN,
            STORAGE_BACKED_APP_PATTERN,
          ],
        },
      ],
      'no-restricted-globals': PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/app/**/*.{ts,tsx}'],
    ignores: [
      '**/*.test.{ts,tsx}',
      'src/app/tutorialController.ts',
      'src/app/testing/**/*.{ts,tsx}',
    ],
    rules: {
      'no-restricted-imports': ['error', { patterns: APP_PROD_PATTERNS }],
      'no-restricted-globals': PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/app/**/*.test.{ts,tsx}', 'src/app/testing/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', { patterns: APP_TEST_PATTERNS }],
      'no-restricted-globals': PURE_RESTRICTED_GLOBALS,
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
            TUTORIAL_DEEP_PATTERN,
            AUDIO_DEEP_PATTERN,
            UI_DEEP_PATTERN,
            APP_DEEP_PATTERN,
            DEV_DEEP_PATTERN,
            PWA_DEEP_PATTERN,
            TESTING_PATTERN,
          ],
        },
      ],
    },
  },
  {
    files: ['src/dev/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}', 'src/dev/testing/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', { patterns: DEV_PROD_PATTERNS }],
      'no-restricted-globals': PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/dev/**/*.test.{ts,tsx}', 'src/dev/testing/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', { patterns: DEV_TEST_PATTERNS }],
    },
  },
  {
    files: ['vite.config.ts', 'scripts/**/*.{mjs,ts}'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [DEEP_RELATIVE_PATTERN, PWA_DEEP_PATTERN] },
      ],
    },
  },
  {
    files: ['src/audio/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}', 'src/audio/browserAudioAdapter.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [...AUDIO_PROD_PATTERNS, AUDIO_ROOT_PARENT_PATTERN] },
      ],
      'no-restricted-globals': AUDIO_PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/audio/browserAudioAdapter.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [...AUDIO_PROD_PATTERNS, AUDIO_ROOT_PARENT_PATTERN] },
      ],
    },
  },
  {
    files: ['src/audio/**/*.{ts,tsx}'],
    ignores: [
      'src/audio/*.{ts,tsx}',
      '**/*.test.{ts,tsx}',
      'src/audio/testing/**/*.{ts,tsx}',
    ],
    rules: {
      'no-restricted-imports': ['error', { patterns: AUDIO_PROD_PATTERNS }],
      'no-restricted-globals': AUDIO_PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/audio/*.test.{ts,tsx}'],
    ignores: ['src/audio/browserAudioAdapter.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [...AUDIO_TEST_PATTERNS, AUDIO_ROOT_PARENT_PATTERN] },
      ],
      'no-restricted-globals': AUDIO_PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/audio/browserAudioAdapter.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [...AUDIO_TEST_PATTERNS, AUDIO_ROOT_PARENT_PATTERN] },
      ],
    },
  },
  {
    files: ['src/audio/**/*.test.{ts,tsx}', 'src/audio/testing/**/*.{ts,tsx}'],
    ignores: ['src/audio/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', { patterns: AUDIO_TEST_PATTERNS }],
      'no-restricted-globals': AUDIO_PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/pwa/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [...PWA_PROD_PATTERNS, PWA_ROOT_PARENT_PATTERN] },
      ],
      'no-restricted-globals': PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/pwa/**/*.{ts,tsx}'],
    ignores: [
      'src/pwa/*.{ts,tsx}',
      '**/*.test.{ts,tsx}',
      'src/pwa/testing/**/*.{ts,tsx}',
    ],
    rules: {
      'no-restricted-imports': ['error', { patterns: PWA_PROD_PATTERNS }],
      'no-restricted-globals': PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/pwa/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        { patterns: [...PWA_TEST_PATTERNS, PWA_ROOT_PARENT_PATTERN] },
      ],
      'no-restricted-globals': PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/pwa/**/*.test.{ts,tsx}', 'src/pwa/testing/**/*.{ts,tsx}'],
    ignores: ['src/pwa/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-imports': ['error', { patterns: PWA_TEST_PATTERNS }],
      'no-restricted-globals': PURE_RESTRICTED_GLOBALS,
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: [
      'src/game/**/*.{ts,tsx}',
      'src/renderer/**/*.{ts,tsx}',
      'src/input/**/*.{ts,tsx}',
      'src/storage/**/*.{ts,tsx}',
      'src/tutorial/**/*.{ts,tsx}',
      'src/audio/**/*.{ts,tsx}',
      'src/ui/**/*.{ts,tsx}',
      'src/app/**/*.{ts,tsx}',
      'src/dev/**/*.{ts,tsx}',
      'src/pwa/**/*.{ts,tsx}',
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
            TUTORIAL_DEEP_PATTERN,
            AUDIO_DEEP_PATTERN,
            UI_DEEP_PATTERN,
            APP_DEEP_PATTERN,
            PWA_DEEP_PATTERN,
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
      'src/tutorial/**/*.{ts,tsx}',
      'src/audio/**/*.{ts,tsx}',
      'src/ui/**/*.{ts,tsx}',
      'src/app/**/*.{ts,tsx}',
      'src/dev/**/*.{ts,tsx}',
      'src/pwa/**/*.{ts,tsx}',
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
            TUTORIAL_DEEP_PATTERN,
            AUDIO_DEEP_PATTERN,
            UI_DEEP_PATTERN,
            APP_DEEP_PATTERN,
            PWA_DEEP_PATTERN,
            DEV_PATTERN,
            EXTERNAL_TESTING_PATTERN,
          ],
        },
      ],
    },
  },
  {
    files: ['e2e/**/*.{ts,tsx}'],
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
              regex: '^(?:\\.\\./src/|src/)tutorial/',
              message:
                'Import from the src/tutorial barrel instead of deep ' +
                'internals.',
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
            AUDIO_DEEP_PATTERN,
            PWA_DEEP_PATTERN,
            {
              regex: '^(?:\\.\\./src/|src/)main(?:\\.[cm]?[jt]sx?)?$',
              message: 'E2E tests cannot import browser bootstrap src/main.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['**/*.{test,spec}.{mjs,ts,tsx}'],
    rules: {
      'max-lines-per-function': 'off',
    },
  },
  eslintConfigPrettier,
]);
