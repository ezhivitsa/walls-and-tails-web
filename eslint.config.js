import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import eslintConfigPrettier from 'eslint-config-prettier/flat';
import reactHooks from 'eslint-plugin-react-hooks';
import simpleImportSort from 'eslint-plugin-simple-import-sort';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/**
 * Declarative 4-layer architecture DAG for ESLint import & global boundaries:
 * - L0 (Pure Core): `game`, `tutorial`
 * - L1 (Peer Drivers & Representation): `renderer`, `input`, `storage`,
 *   `audio`, `pwa`, `ui`
 * - L2 (Orchestration): `app`
 * - L3 (Composition Root & Tooling): `main.ts`, `dev`, `e2e`, `scripts`
 *
 * Enforces cross-slice public barrels and safety/isolation invariants without
 * policing intra-slice subfolder barrels. In ESLint flat config, every block
 * declaring `no-restricted-imports` composes its complete slice base patterns
 * (because flat config replaces rather than merges rule options).
 */
const ALL_SLICES = [
  'game',
  'tutorial',
  'renderer',
  'input',
  'storage',
  'audio',
  'ui',
  'app',
  'dev',
  'pwa',
];
const ALL_TARGETS = [...ALL_SLICES, 'main', 'domIds', 'styles'];
const UI_SCREEN_COMPONENTS = [
  'boardGuide',
  'gameOver',
  'hud',
  'leaderboard',
  'menu',
  'scoreNotice',
  'tutorial',
];
const EXT_SUFFIX = '(?:\\.[cm]?[jt]sx?)?(?:/|$)';
const TEST_GLOB = '**/*.test.{ts,tsx}';

const BASE_RESTRICTED_GLOBALS = [
  'window',
  'document',
  'navigator',
  'sessionStorage',
];
const STORAGE_COORDINATOR_GLOBALS = ['error', ...BASE_RESTRICTED_GLOBALS];
const PURE_GLOBALS = [
  'error',
  ...BASE_RESTRICTED_GLOBALS,
  'localStorage',
  'indexedDB',
  'AudioContext',
  'webkitAudioContext',
];
const GAME_PURE_GLOBALS = [
  ...PURE_GLOBALS,
  'Date',
  'performance',
  'setTimeout',
  'setInterval',
  'requestAnimationFrame',
  'globalThis',
  'self',
  'clearTimeout',
  'clearInterval',
  'cancelAnimationFrame',
  'queueMicrotask',
];
const NODE_FILES = [
  'eslint.config.js',
  'vite.config.ts',
  'playwright.config.ts',
  'scripts/**/*.{mjs,ts}',
  'tests/**/*.ts',
];
const IMPORT_SORT_GROUPS = [
  ['^\\u0000'],
  ['^node:', '^bun:', '^@(?!/)\\w', '^(?!src/)\\w'],
  ['^src/'],
  ['^\\.\\.', '^\\.'],
];

const DEEP_RELATIVE = {
  regex: '^(?:\\.{1,2}|src)/(?:[^/]+/)*\\.{1,2}(?:/|$)',
  message:
    'Avoid ../../ or non-canonical ./.. path segments; use src/... or ' +
    'normalized ./ or ../ imports instead.',
};
const NO_REACT = {
  regex:
    '^(?:react(?:-dom|-redux)?|@reduxjs/toolkit|@testing-library/react)(?:/|$)',
  message: 'Only src/ui may import React or Redux packages.',
};
const NO_REACT_IN_STATE = {
  regex: '^(?:react(?:-dom|-redux)?|@testing-library/react)(?:/|$)',
  message: 'src/ui/state must stay pure Redux without React bindings.',
};
const NO_REDUX = {
  regex: '^(?:react-redux|@reduxjs/toolkit)(?:/|$)',
  message: 'Pure UI modules and leaf components cannot import Redux.',
};
const NO_REACT_DOM_OR_REDUX = {
  regex:
    '^(?:react-dom|react-redux|@reduxjs/toolkit|@testing-library/react)(?:/|$)',
  message: 'src/ui/context production code may only import core react APIs.',
};
const NO_FAKE_IDB = {
  regex: '^fake-indexeddb(?:/|$)',
  message: 'fake-indexeddb is test-only and cannot be imported in prod code.',
};
const NO_TESTING = {
  regex: '^(?:\\.{1,2}/|src/(?:[^/]+/)*)testing(?:/|$)',
  message: 'Production modules cannot import testing helpers or fixtures.',
};
const NO_EXTERNAL_TESTING = {
  regex: '^(?:\\.\\./|src/(?:[^/]+/)*)testing(?:/|$)',
  message: 'Tests cannot import external testing folders.',
};
const NO_DEV_SLICE = {
  regex: '^(?:\\.{1,2}/|(?:\\.\\./)?src/)dev(?:/|$)',
  message: 'Only src/main.ts and E2E tests may import src/dev.',
};
const NO_DOM_IDS = {
  regex: '^(?:\\.{1,2}/|src/)domIds' + EXT_SUFFIX,
  message: 'Pure UI modules and leaf components cannot import domIds.',
};
const NO_UI_HARNESS = {
  regex: '^(?:\\.{1,2}/|src/ui/)testing/testUtils' + EXT_SUFFIX,
  message: 'Pure UI tests cannot import the React rendering harness.',
};
const NO_UI_STATE_OR_CONTEXT = {
  regex: '^(?:\\.{1,2}/|src/ui/)(?:state|context)' + EXT_SUFFIX,
  message: 'Leaf UI components cannot import UI state or context.',
};

/** Builds a regex restricting deep imports into `slice/` internals. */
function deepSlice(slice, prefix = '(?:\\.{1,2}/|src/)') {
  return {
    regex: `^${prefix}${slice}/`,
    message: `Import from the src/${slice} barrel instead of deep internals.`,
  };
}

/** Builds a regex banning imports from any target outside `allowed`. */
function denyTargets(options) {
  const { allowed, prefix = '(?:\\.{1,2}/|src/)', message } = options;
  const blocked = ALL_TARGETS.filter((name) => !allowed.includes(name));
  return { regex: `^${prefix}(?:${blocked.join('|')})${EXT_SUFFIX}`, message };
}

/** Builds a regex banning external `src/<other>/testing` imports in tests. */
function denyExternalTesting(slice) {
  return {
    regex: `^src/(?!${slice}/)(?:[^/]+/)*testing(?:/|$)`,
    message: 'Tests cannot import external testing folders.',
  };
}

/** Builds an ESLint flat-config entry with restricted imports and globals. */
function rule(options) {
  const { files, ignores, patterns, globalsRule } = options;
  const rules = { 'no-restricted-imports': ['error', { patterns }] };
  if (globalsRule) {
    rules['no-restricted-globals'] = globalsRule;
  }
  return ignores ? { files, ignores, rules } : { files, rules };
}

/** Builds prod and test `no-restricted-imports` pattern arrays for a slice. */
function buildSlicePatterns(spec) {
  const { slice, allowed, message } = spec;
  const deps = allowed.filter(
    (name) => name !== slice && ALL_SLICES.includes(name),
  );
  const common = [
    DEEP_RELATIVE,
    NO_REACT,
    ...(spec.allowDev ? [] : [NO_DEV_SLICE]),
  ];
  const crossSlice = [
    ...deps.map((dep) => deepSlice(dep)),
    denyTargets({ allowed, message }),
  ];
  return {
    prod: [...common, NO_TESTING, ...(spec.prodPatterns ?? []), ...crossSlice],
    test: [
      ...common,
      denyExternalTesting(slice),
      ...(spec.testPatterns ?? []),
      ...crossSlice,
    ],
  };
}

/** Builds test/testing flat-config blocks with pure vs DOM global isolation. */
function buildSliceTestRules(slice, patterns, spec) {
  const globalsRule = spec.globalsRule ?? PURE_GLOBALS;
  const allTests = [
    `src/${slice}/**/*.test.{ts,tsx}`,
    `src/${slice}/testing/**/*.{ts,tsx}`,
  ];
  if (spec.testsPure === false) {
    return [rule({ files: allTests, patterns })];
  }
  if (spec.pureTestGlobs) {
    return [
      rule({ files: spec.pureTestGlobs, patterns, globalsRule }),
      rule({ files: allTests, ignores: spec.pureTestGlobs, patterns }),
    ];
  }
  if (spec.domTestGlobs) {
    return [
      rule({
        files: allTests,
        ignores: spec.domTestGlobs,
        patterns,
        globalsRule,
      }),
      rule({ files: spec.domTestGlobs, patterns }),
    ];
  }
  return [rule({ files: allTests, patterns, globalsRule })];
}

/** Builds prod, override, and test flat-config blocks for a top-level slice. */
function sliceRules(spec) {
  const { slice, prodOverrides = [] } = spec;
  const globalsRule = spec.globalsRule ?? PURE_GLOBALS;
  const { prod, test } = buildSlicePatterns(spec);
  const overrideFiles = prodOverrides.flatMap((entry) => entry.files);
  const overrideRules = prodOverrides.map((entry) =>
    rule({
      files: entry.files,
      ignores: entry.ignores,
      patterns: [...prod, ...(entry.extraPatterns ?? [])],
      globalsRule:
        entry.globalsRule === undefined ? globalsRule : entry.globalsRule,
    }),
  );
  return [
    ...overrideRules,
    rule({
      files: [`src/${slice}/**/*.{ts,tsx}`],
      ignores: [
        TEST_GLOB,
        `src/${slice}/testing/**/*.{ts,tsx}`,
        ...overrideFiles,
      ],
      patterns: prod,
      globalsRule,
    }),
    ...buildSliceTestRules(slice, test, spec),
  ];
}

/** Builds rules for a zero-dependency slice (local prod, bun:test tests). */
function standaloneSliceRules(spec) {
  const { slice } = spec;
  return sliceRules({
    ...spec,
    allowed: [slice],
    message: `src/${slice} must stay pure with zero sibling slice imports.`,
    prodPatterns: [
      {
        regex: '^(?!\\.{1,2}/)',
        message: `src/${slice} production code may only import local modules.`,
      },
    ],
    testPatterns: [
      {
        regex: '^(?!\\.{1,2}/|bun:test$)',
        message: `src/${slice} tests may only import bun:test and local modules.`,
      },
    ],
  });
}

// ---------------------------------------------------------------------------
// L0–L3 Slice Rules (`game`, `tutorial`, `renderer`, `input`, `storage`,
// `audio`, `pwa`, `app`, `dev`)
// ---------------------------------------------------------------------------
const STORAGE_QUERY_READ_ONLY_MSG =
  'CQRS queries are read-only and cannot import commands or db.';
const STORAGE_QUERY_READ_ONLY = [
  {
    regex: '^(?:\\.{1,2}/)(?:commands|db)' + EXT_SUFFIX,
    message: STORAGE_QUERY_READ_ONLY_MSG,
  },
  {
    regex: '^src/storage/(?:commands|db)' + EXT_SUFFIX,
    message: STORAGE_QUERY_READ_ONLY_MSG,
  },
];
const TUTORIAL_CTRL_NO_STORAGE = [
  {
    regex: '^(?:\\.{1,2}/|src/)storage' + EXT_SUFFIX,
    message: 'tutorialController must stay storage-blind without src/storage.',
  },
  {
    regex: '^\\.(?:/(?:(?:playSession|gameApp|index)' + EXT_SUFFIX + ')?)?$',
    message: 'tutorialController cannot import storage-backed app modules.',
  },
];
const MOVE_SOUND_ISOLATION = [
  denyTargets({
    allowed: ['game', 'audio'],
    message: 'moveSound must depend only on src/game and src/audio.',
  }),
  {
    regex: '^\\.(?:/|$)',
    message: 'moveSound cannot import sibling app modules.',
  },
];

const SLICE_RULES = [
  ...sliceRules({
    slice: 'game',
    allowed: ['game'],
    message: 'src/game must stay pure with zero external or DOM imports.',
    prodPatterns: [
      {
        regex: '^(?!\\.{1,2}/)',
        message: 'src/game production code may only import local modules.',
      },
    ],
    globalsRule: GAME_PURE_GLOBALS,
  }),
  ...sliceRules({
    slice: 'tutorial',
    allowed: ['game', 'tutorial'],
    message: 'src/tutorial may only import src/game and its own internals.',
    prodPatterns: [
      {
        regex: '^(?!\\.{1,2}/|src/game$)',
        message: 'Tutorial prod code may only use local modules and src/game.',
      },
    ],
  }),
  ...sliceRules({
    slice: 'renderer',
    allowed: ['game', 'renderer', 'styles'],
    message: 'src/renderer may only import src/game and its own internals.',
    prodOverrides: [
      {
        files: ['src/renderer/animationDriver.ts', 'src/renderer/viewport.ts'],
        globalsRule: null,
      },
    ],
    pureTestGlobs: [
      'src/renderer/animation/**/*.test.{ts,tsx}',
      'src/renderer/sketch/**/*.test.{ts,tsx}',
    ],
  }),
  ...sliceRules({
    slice: 'input',
    allowed: ['game', 'input'],
    message: 'src/input may only import src/game and its own internals.',
    prodOverrides: [
      {
        files: ['src/input/inputController.ts'],
        globalsRule: ['error', 'document'],
      },
    ],
    pureTestGlobs: [
      'src/input/swipe/**/*.test.{ts,tsx}',
      'src/input/keyboard/**/*.test.{ts,tsx}',
    ],
  }),
  ...sliceRules({
    slice: 'storage',
    allowed: ['game', 'storage'],
    message: 'src/storage may only import src/game and its own internals.',
    prodPatterns: [NO_FAKE_IDB],
    prodOverrides: [
      {
        files: ['src/storage/queries/**/*.{ts,tsx}'],
        ignores: [TEST_GLOB],
        extraPatterns: STORAGE_QUERY_READ_ONLY,
      },
      {
        files: ['src/storage/db/fallbackDatabase.ts'],
        globalsRule: STORAGE_COORDINATOR_GLOBALS,
      },
    ],
    domTestGlobs: [
      'src/storage/*.test.{ts,tsx}',
      'src/storage/testing/**/*.{ts,tsx}',
    ],
  }),
  ...standaloneSliceRules({
    slice: 'audio',
    prodOverrides: [
      { files: ['src/audio/browserAudioAdapter.ts'], globalsRule: null },
    ],
    domTestGlobs: ['src/audio/browserAudioAdapter.test.ts'],
  }),
  ...standaloneSliceRules({ slice: 'pwa' }),
  ...sliceRules({
    slice: 'app',
    allowed: [
      'game',
      'tutorial',
      'renderer',
      'input',
      'storage',
      'audio',
      'ui',
      'app',
    ],
    message: 'src/app cannot import dev, pwa, main, domIds, or styles.',
    prodOverrides: [
      {
        files: ['src/app/tutorialController.ts'],
        extraPatterns: TUTORIAL_CTRL_NO_STORAGE,
      },
      {
        files: ['src/app/moveSound.ts'],
        extraPatterns: MOVE_SOUND_ISOLATION,
      },
    ],
  }),
  ...sliceRules({
    slice: 'dev',
    allowed: ['game', 'renderer', 'storage', 'domIds', 'dev'],
    allowDev: true,
    message:
      'src/dev may only import game, renderer, storage, domIds, and itself.',
    testsPure: false,
  }),
];

// ---------------------------------------------------------------------------
// L1 UI Slice (`src/ui/` — React/Redux boundary & leaf component isolation)
// ---------------------------------------------------------------------------
const UI_FORBIDDEN_MSG =
  'src/ui may only import src/game, src/domIds, and its own internals ' +
  '(zero src/storage or sibling slice imports).';
const UI_FORBIDDEN_ROOT = denyTargets({
  allowed: ['game', 'ui', 'domIds'],
  message: UI_FORBIDDEN_MSG,
});
// `src/ui/components/tutorial/` shares a folder name with L0 `src/tutorial/`.
// Using `prefix: 'src/'` lets `../tutorial` and `./tutorial` work while
// `DEEP_RELATIVE` prevents `../../tutorial` escapes.
const UI_FORBIDDEN_NESTED = denyTargets({
  allowed: ['game', 'ui', 'domIds'],
  prefix: 'src/',
  message: UI_FORBIDDEN_MSG,
});
const UI_ROOT_PROD = [
  DEEP_RELATIVE,
  NO_DEV_SLICE,
  NO_TESTING,
  deepSlice('game'),
  UI_FORBIDDEN_ROOT,
];
const UI_ROOT_TEST = [
  DEEP_RELATIVE,
  NO_DEV_SLICE,
  denyExternalTesting('ui'),
  deepSlice('game'),
  UI_FORBIDDEN_ROOT,
];
const UI_COMP_PROD = [
  DEEP_RELATIVE,
  NO_DEV_SLICE,
  NO_TESTING,
  deepSlice('game'),
  UI_FORBIDDEN_NESTED,
];
const UI_COMP_TEST = [
  DEEP_RELATIVE,
  NO_DEV_SLICE,
  denyExternalTesting('ui'),
  deepSlice('game'),
  UI_FORBIDDEN_NESTED,
];
const UI_SHELL_GLOB = 'src/ui/components/shell/**/*.{ts,tsx}';
const UI_SCREEN_GLOBS = UI_SCREEN_COMPONENTS.map(
  (name) => `src/ui/components/${name}/**/*.{ts,tsx}`,
);
const UI_PURE_TEST_HELPERS = [
  'src/ui/testing/recordingCallbacks.{ts,tsx}',
  'src/ui/testing/testData.{ts,tsx}',
];
const UI_RULES = [
  ...[
    { dir: 'utils', prod: [NO_REACT], test: [NO_REACT], pureTest: true },
    {
      dir: 'state',
      prod: [NO_REACT_IN_STATE],
      test: [NO_REACT_IN_STATE],
      pureTest: true,
    },
    {
      dir: 'context',
      prod: [NO_REACT_DOM_OR_REDUX],
      test: [NO_REDUX],
      pureTest: false,
    },
  ].flatMap(({ dir, prod, test, pureTest }) => [
    rule({
      files: [`src/ui/${dir}/**/*.{ts,tsx}`],
      ignores: [TEST_GLOB],
      patterns: [...UI_ROOT_PROD, ...prod, NO_DOM_IDS],
      globalsRule: PURE_GLOBALS,
    }),
    rule({
      files: [`src/ui/${dir}/**/*.test.{ts,tsx}`],
      patterns: [...UI_ROOT_TEST, ...test, NO_DOM_IDS, NO_UI_HARNESS],
      globalsRule: pureTest ? PURE_GLOBALS : undefined,
    }),
  ]),
  rule({
    files: ['src/ui/components/*/**/*.{ts,tsx}'],
    ignores: [TEST_GLOB, ...UI_SCREEN_GLOBS, UI_SHELL_GLOB],
    patterns: [...UI_COMP_PROD, NO_REDUX, NO_DOM_IDS, NO_UI_STATE_OR_CONTEXT],
    globalsRule: PURE_GLOBALS,
  }),
  rule({
    files: [...UI_SCREEN_GLOBS, UI_SHELL_GLOB, 'src/ui/components/index.ts'],
    ignores: [TEST_GLOB],
    patterns: UI_COMP_PROD,
    globalsRule: PURE_GLOBALS,
  }),
  rule({
    files: ['src/ui/*.{ts,tsx}'],
    ignores: [TEST_GLOB],
    patterns: UI_ROOT_PROD,
    globalsRule: PURE_GLOBALS,
  }),
  rule({
    files: ['src/ui/components/**/*.test.{ts,tsx}'],
    patterns: UI_COMP_TEST,
  }),
  rule({
    files: UI_PURE_TEST_HELPERS,
    patterns: [...UI_ROOT_TEST, NO_REACT, NO_DOM_IDS, NO_UI_HARNESS],
    globalsRule: PURE_GLOBALS,
  }),
  rule({
    files: ['src/ui/*.test.{ts,tsx}', 'src/ui/testing/**/*.{ts,tsx}'],
    ignores: UI_PURE_TEST_HELPERS,
    patterns: UI_ROOT_TEST,
  }),
];

// ---------------------------------------------------------------------------
// L3 Composition Root, Scripts, Root Catch-Alls, & E2E
// ---------------------------------------------------------------------------
/** Builds a deep-import ban for source-root files outside named slices. */
function rootDeepSlice(slice) {
  return deepSlice(slice, '(?:\\.{1,2}/|(?:\\.{1,2}/)?src/)');
}

const ALL_SLICE_GLOBS = ALL_SLICES.map((slice) => `src/${slice}/**/*.{ts,tsx}`);
const NON_DEV_DEEP = ALL_SLICES.filter((slice) => slice !== 'dev').map(
  rootDeepSlice,
);
const E2E_DEEP = ALL_SLICES.map((slice) =>
  slice === 'renderer'
    ? {
        regex: '^(?:\\.\\./src/|src/)renderer/(?!testing/testData$)',
        message:
          'Import from src/renderer barrel or renderer/testing/testData.',
      }
    : deepSlice(slice, '(?:\\.\\./src/|src/)'),
);
const ENTRY_AND_TOOLING_RULES = [
  rule({
    files: ['src/main.ts'],
    patterns: [
      DEEP_RELATIVE,
      NO_REACT,
      NO_TESTING,
      ...ALL_SLICES.map(rootDeepSlice),
    ],
  }),
  rule({
    files: ['vite.config.ts', 'scripts/**/*.{mjs,ts}'],
    patterns: [DEEP_RELATIVE, rootDeepSlice('pwa')],
  }),
  rule({
    files: ['src/**/*.{ts,tsx}'],
    ignores: [
      ...ALL_SLICE_GLOBS,
      'src/main.ts',
      TEST_GLOB,
      'src/**/testing/**/*.{ts,tsx}',
    ],
    patterns: [
      DEEP_RELATIVE,
      NO_REACT,
      NO_DEV_SLICE,
      NO_TESTING,
      ...NON_DEV_DEEP,
    ],
  }),
  rule({
    files: ['src/**/*.test.{ts,tsx}', 'src/**/testing/**/*.{ts,tsx}'],
    ignores: ALL_SLICE_GLOBS,
    patterns: [
      DEEP_RELATIVE,
      NO_REACT,
      NO_DEV_SLICE,
      NO_EXTERNAL_TESTING,
      ...NON_DEV_DEEP,
    ],
  }),
  rule({
    files: ['e2e/**/*.{ts,tsx}'],
    patterns: [
      DEEP_RELATIVE,
      NO_REACT,
      ...E2E_DEEP,
      {
        regex: '^(?:\\.\\./src/|src/)main(?:\\.[cm]?[jt]sx?)?$',
        message: 'E2E tests cannot import browser bootstrap src/main.',
      },
    ],
  }),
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
    languageOptions: { ecmaVersion: 2022 },
    plugins: { 'simple-import-sort': simpleImportSort },
    rules: {
      'max-params': ['error', 4],
      'max-lines-per-function': [
        'error',
        { max: 80, skipBlankLines: true, skipComments: true },
      ],
      complexity: ['error', 10],
      'max-depth': ['error', 3],
      'no-restricted-imports': ['error', { patterns: [DEEP_RELATIVE] }],
      'simple-import-sort/imports': ['error', { groups: IMPORT_SORT_GROUPS }],
      'simple-import-sort/exports': 'error',
    },
  },
  {
    files: ['**/*.{js,mjs,ts,tsx}'],
    ignores: NODE_FILES,
    languageOptions: { globals: globals.browser },
  },
  {
    files: NODE_FILES,
    languageOptions: { globals: globals.node },
  },
  {
    files: ['src/ui/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
    },
  },
  ...SLICE_RULES,
  ...UI_RULES,
  ...ENTRY_AND_TOOLING_RULES,
  {
    files: ['**/*.{test,spec}.{mjs,ts,tsx}'],
    rules: { 'max-lines-per-function': 'off' },
  },
  eslintConfigPrettier,
]);
