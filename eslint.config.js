import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import eslintConfigPrettier from 'eslint-config-prettier/flat';
import reactHooks from 'eslint-plugin-react-hooks';
import simpleImportSort from 'eslint-plugin-simple-import-sort';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/**
 * Declarative monorepo architecture DAG for ESLint import & global boundaries:
 * - Shared (`packages/shared/src/`): pure ES2022 `game`, `hosting`, `api`
 *   modules with zero DOM, Worker, or external runtime dependencies
 * - Backend (`packages/backend/src/`): Cloudflare Worker runtime importing
 *   only local backend modules and `@walls-and-tails/shared/{api,game,hosting}`
 * - Frontend (`packages/frontend/src/`): 4-layer slice DAG
 *   - L0 (Pure Core): `tutorial`, `i18n`
 *   - L1 (Peer Drivers & Representation): `renderer`, `input`, `storage`,
 *     `audio`, `pwa`, `ui`
 *   - L2 (Orchestration): `app`
 *   - L3 (Composition Root & Tooling): `main.ts`, `dev`, `e2e`, `scripts`
 *
 * Enforces workspace/package boundaries, cross-slice public barrels, CQRS
 * isolation, UI purity/direction guards, and global restrictions. In ESLint
 * flat config, every block declaring `no-restricted-imports` composes its
 * complete base patterns (because flat config replaces rather than merges
 * rule options).
 */
const FRONTEND_SRC = 'packages/frontend/src';
const SHARED_SRC = 'packages/shared/src';
const BACKEND_SRC = 'packages/backend/src';

const SHARED_MODULES = ['api', 'game', 'hosting'];
const FRONTEND_SLICES = [
  'tutorial',
  'i18n',
  'renderer',
  'input',
  'storage',
  'audio',
  'ui',
  'app',
  'dev',
  'pwa',
];
const FRONTEND_TARGETS = [...FRONTEND_SLICES, 'main', 'domIds', 'styles'];
const UI_SCREEN_COMPONENTS = [
  'boardGuide',
  'confirmDialog',
  'gameOver',
  'hud',
  'leaderboard',
  'menu',
  'scoreNotice',
  'settings',
  'tutorial',
];
const UI_CONNECTED_COMPONENTS = [...UI_SCREEN_COMPONENTS, 'shell'];
const EXT_SUFFIX = '(?:\\.[cm]?[jt]sx?)?(?:/|$)';
const TEST_GLOB = '**/*.test.{ts,tsx}';

const BASE_RESTRICTED_GLOBALS = [
  'window',
  'document',
  'navigator',
  'sessionStorage',
];
const STORAGE_COORDINATOR_GLOBALS = ['error', ...BASE_RESTRICTED_GLOBALS];
const AUDIO_ADAPTER_GLOBALS = [
  'error',
  {
    globals: ['localStorage', 'indexedDB', 'sessionStorage'],
    checkGlobalObject: true,
  },
];
const PURE_GLOBAL_NAMES = [
  ...BASE_RESTRICTED_GLOBALS,
  'localStorage',
  'indexedDB',
  'AudioContext',
  'webkitAudioContext',
];
const PURE_GLOBALS = ['error', ...PURE_GLOBAL_NAMES];
const WORKER_GLOBALS = [
  'error',
  {
    globals: [
      ...PURE_GLOBAL_NAMES,
      'Bun',
      'Buffer',
      'process',
      'location',
      'history',
      'XMLHttpRequest',
      'DOMParser',
      'alert',
      'confirm',
      'prompt',
    ],
    checkGlobalObject: true,
  },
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
  'playwright.config.ts',
  'packages/frontend/vite.config.ts',
  'packages/frontend/scripts/**/*.{mjs,ts}',
  'packages/frontend/tests/**/*.ts',
  'scripts/**/*.{mjs,ts}',
];
const IMPORT_SORT_GROUPS = [
  ['^\\u0000'],
  ['^node:', '^bun:', '^@(?!walls-and-tails/|/)\\w', '^(?!src/)\\w'],
  ['^@walls-and-tails/'],
  ['^src/'],
  ['^\\.\\.', '^\\.'],
];

const DEEP_RELATIVE = {
  regex: '^(?:\\.{1,2}|src)/(?:[^/]+/)*\\.{1,2}(?:/|$)',
  message:
    'Avoid ../../ or non-canonical ./.. path segments; use ' +
    '@walls-and-tails/shared/..., src/..., or normalized ./ or ../ imports ' +
    'instead.',
};
const NO_REACT = {
  regex:
    '^(?:react(?:-dom|-redux)?|@reduxjs/toolkit|@testing-library/react)(?:/|$)',
  message: 'Only packages/frontend/src/ui may import React or Redux packages.',
};
const NO_REACT_IN_STATE = {
  regex: '^(?:react(?:-dom|-redux)?|@testing-library/react)(?:/|$)',
  message: 'src/ui/state must stay pure Redux without React bindings.',
};
const NO_REDUX = {
  regex: '^(?:react-redux|@reduxjs/toolkit)(?:/|$)',
  message: 'Pure UI modules and leaf components cannot import Redux.',
};
/** Builds a pattern limiting a pure React UI folder to core react APIs. */
function noReactDomOrRedux(dir) {
  return {
    regex:
      '^(?:react-dom|react-redux|@reduxjs/toolkit|@testing-library/react)(?:/|$)',
    message: `src/ui/${dir} production code may only import core react APIs.`,
  };
}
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
const NO_LOCAL_TEST_UTILS = {
  regex: '^\\./testUtils' + EXT_SUFFIX,
  message: NO_UI_HARNESS.message,
};
const NO_UI_STATE_OR_CONTEXT = {
  regex: '^src/ui/(?:state|context)' + EXT_SUFFIX,
  message: 'Leaf UI components cannot import UI state or context.',
};
const NO_UI_ROOT_OR_MOUNT_ALIAS = {
  regex: '^src/ui(?:/(?:index|gameUi)' + EXT_SUFFIX + '|/?$)',
  message:
    'Pure UI modules and leaf components cannot import src/ui root or ' +
    'gameUi.',
};
const NO_UI_ROOT_OR_MOUNT = [
  NO_UI_ROOT_OR_MOUNT_ALIAS,
  {
    regex: '^\\.\\.(?:/(?:index|gameUi)' + EXT_SUFFIX + '|/?$)',
    message: 'Pure UI modules cannot import parent UI root or gameUi.',
  },
];
const NO_UI_CONNECTED_COMPONENTS = {
  regex:
    `^(?:\\.\\./|src/ui/components/)(?:${UI_CONNECTED_COMPONENTS.join('|')}|index)` +
    EXT_SUFFIX +
    '|^(?:\\.\\.|src/ui/components)/?$',
  message:
    'Leaf UI components cannot import connected screen or shell components.',
};
const NO_SHARED_DEEP = {
  regex: '^@walls-and-tails/shared/(?:api|game|hosting)/',
  message:
    'Import from the @walls-and-tails/shared/{api,game,hosting} barrel ' +
    'instead of deep internals.',
};
const NO_BACKEND_PKG = {
  regex: '^(?:@walls-and-tails/backend|(?:\\.\\./)+packages/backend)(?:/|$)',
  message: 'Only packages/backend may import backend modules.',
};
const NO_FRONTEND_PKG = {
  regex: '^(?:@walls-and-tails/frontend|(?:\\.\\./)+packages/frontend)(?:/|$)',
  message: 'Shared and backend code cannot import frontend modules.',
};
const NO_LEGACY_SRC_GAME = {
  regex: '^(?:\\.{1,2}/|src/)game' + EXT_SUFFIX,
  message:
    'Import game logic from @walls-and-tails/shared/game instead of src/game.',
};

/** Builds a regex restricting deep imports into a frontend `slice/` internals. */
function deepSlice(slice, prefix = '(?:\\.{1,2}/|src/)') {
  return {
    regex: `^${prefix}${slice}/`,
    message: `Import from the src/${slice} barrel instead of deep internals.`,
  };
}

/** Builds a regex banning frontend imports outside `allowed`. */
function denyTargets(options) {
  const { allowed, prefix = '(?:\\.{1,2}/|src/)', message } = options;
  const blocked = FRONTEND_TARGETS.filter((name) => !allowed.includes(name));
  return { regex: `^${prefix}(?:${blocked.join('|')})${EXT_SUFFIX}`, message };
}

/** Builds patterns banning `@walls-and-tails/shared/*` modules outside `allowed`. */
function denySharedModules(allowed, message) {
  const blocked = SHARED_MODULES.filter((name) => !allowed.includes(name));
  if (blocked.length === 0) {
    return [];
  }
  return [
    {
      regex: `^@walls-and-tails/shared/(?:${blocked.join('|')})${EXT_SUFFIX}`,
      message,
    },
  ];
}

/** Builds a regex banning external `src/<other>/testing` imports in tests. */
function denyExternalTesting(slice) {
  return {
    regex: `^src/(?!${slice}/)(?:[^/]+/)*testing(?:/|$)`,
    message: 'Tests cannot import external testing folders.',
  };
}

/**
 * Builds an ESLint flat-config entry with restricted imports and optional
 * global restrictions (`null` sets `'no-restricted-globals': 'off'`, while
 * `undefined` omits the rule so it inherits from earlier matching blocks).
 */
function rule(options) {
  const { files, ignores, patterns, globalsRule } = options;
  const rules = { 'no-restricted-imports': ['error', { patterns }] };
  if (globalsRule === null) {
    rules['no-restricted-globals'] = 'off';
  } else if (globalsRule !== undefined) {
    rules['no-restricted-globals'] = globalsRule;
  }
  return ignores ? { files, ignores, rules } : { files, rules };
}

// ---------------------------------------------------------------------------
// Shared Package (`packages/shared/src/{game,hosting,api}`)
// ---------------------------------------------------------------------------
/** Builds strict pure-ES2022 rules for one module under `packages/shared/src`. */
function sharedModuleRules(mod) {
  const prod = [
    DEEP_RELATIVE,
    NO_REACT,
    NO_FRONTEND_PKG,
    NO_BACKEND_PKG,
    NO_DEV_SLICE,
    NO_TESTING,
    {
      regex: '^(?!\\.{1,2}/)',
      message: `packages/shared/src/${mod} production code may only import local modules.`,
    },
  ];
  const test = [
    DEEP_RELATIVE,
    NO_REACT,
    NO_FRONTEND_PKG,
    NO_BACKEND_PKG,
    NO_DEV_SLICE,
    NO_SHARED_DEEP,
    {
      regex: '^(?!\\.{1,2}/|bun:test$)',
      message: `packages/shared/src/${mod} tests may only import bun:test and local modules.`,
    },
  ];
  const rootParent = {
    regex: '^\\.\\.(?:/|$)',
    message: `packages/shared/src/${mod} root files cannot import parent directories.`,
  };
  const testIgnores = [TEST_GLOB, `${SHARED_SRC}/${mod}/testing/**/*.ts`];
  return [
    rule({
      files: [`${SHARED_SRC}/${mod}/**/*.ts`],
      ignores: testIgnores,
      patterns: prod,
      globalsRule: GAME_PURE_GLOBALS,
    }),
    rule({
      files: [`${SHARED_SRC}/${mod}/*.ts`],
      ignores: [TEST_GLOB],
      patterns: [...prod, rootParent],
    }),
    rule({
      files: [
        `${SHARED_SRC}/${mod}/**/*.test.ts`,
        `${SHARED_SRC}/${mod}/testing/**/*.ts`,
      ],
      patterns: test,
      globalsRule: GAME_PURE_GLOBALS,
    }),
    rule({
      files: [`${SHARED_SRC}/${mod}/*.test.ts`],
      patterns: [...test, rootParent],
    }),
  ];
}

const SHARED_MODULE_GLOBS = SHARED_MODULES.map(
  (mod) => `${SHARED_SRC}/${mod}/**/*.ts`,
);
const SHARED_RULES = [
  ...SHARED_MODULES.flatMap(sharedModuleRules),
  rule({
    files: [`${SHARED_SRC}/**/*.ts`],
    ignores: [...SHARED_MODULE_GLOBS, TEST_GLOB],
    patterns: [
      DEEP_RELATIVE,
      NO_REACT,
      NO_FRONTEND_PKG,
      NO_BACKEND_PKG,
      NO_DEV_SLICE,
      NO_TESTING,
      NO_SHARED_DEEP,
    ],
    globalsRule: GAME_PURE_GLOBALS,
  }),
];

// ---------------------------------------------------------------------------
// Backend Package (`packages/backend/src/`)
// ---------------------------------------------------------------------------
const BACKEND_PROD_PATTERNS = [
  DEEP_RELATIVE,
  NO_REACT,
  NO_FRONTEND_PKG,
  NO_DEV_SLICE,
  NO_TESTING,
  NO_SHARED_DEEP,
  {
    regex: '^(?!\\.{1,2}/|@walls-and-tails/shared/(?:api|game|hosting)$)',
    message:
      'packages/backend production code may only import local backend ' +
      'modules and @walls-and-tails/shared/{api,game,hosting}.',
  },
];
const BACKEND_TEST_PATTERNS = [
  DEEP_RELATIVE,
  NO_REACT,
  NO_FRONTEND_PKG,
  NO_DEV_SLICE,
  NO_EXTERNAL_TESTING,
  NO_SHARED_DEEP,
  {
    regex:
      '^(?!\\.{1,2}/|@walls-and-tails/shared/(?:api|game|hosting)$|bun:test$)',
    message:
      'packages/backend tests may only import bun:test, local backend ' +
      'modules, and @walls-and-tails/shared/{api,game,hosting}.',
  },
];
const BACKEND_ROOT_PARENT = {
  regex: '^\\.\\.(?:/|$)',
  message: 'packages/backend/src root files cannot import parent directories.',
};
const BACKEND_RULES = [
  rule({
    files: [`${BACKEND_SRC}/**/*.ts`],
    ignores: [TEST_GLOB, `${BACKEND_SRC}/**/testing/**/*.ts`],
    patterns: BACKEND_PROD_PATTERNS,
    globalsRule: WORKER_GLOBALS,
  }),
  rule({
    files: [`${BACKEND_SRC}/*.ts`],
    ignores: [TEST_GLOB],
    patterns: [...BACKEND_PROD_PATTERNS, BACKEND_ROOT_PARENT],
  }),
  rule({
    files: [`${BACKEND_SRC}/**/*.test.ts`, `${BACKEND_SRC}/**/testing/**/*.ts`],
    patterns: BACKEND_TEST_PATTERNS,
    globalsRule: PURE_GLOBALS,
  }),
  rule({
    files: [`${BACKEND_SRC}/*.test.ts`],
    patterns: [...BACKEND_TEST_PATTERNS, BACKEND_ROOT_PARENT],
  }),
];

// ---------------------------------------------------------------------------
// Frontend Package Helpers & Slices (`packages/frontend/src/`)
// ---------------------------------------------------------------------------
/** Builds prod and test `no-restricted-imports` pattern arrays for a slice. */
function buildSlicePatterns(spec) {
  const { slice, allowed, sharedAllowed = [], message } = spec;
  const deps = allowed.filter(
    (name) => name !== slice && FRONTEND_SLICES.includes(name),
  );
  const common = [
    DEEP_RELATIVE,
    NO_REACT,
    NO_BACKEND_PKG,
    NO_SHARED_DEEP,
    NO_LEGACY_SRC_GAME,
    ...(spec.allowDev ? [] : [NO_DEV_SLICE]),
  ];
  const crossSlice = [
    ...deps.map((dep) => deepSlice(dep)),
    denyTargets({ allowed, message }),
    ...denySharedModules(sharedAllowed, message),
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
  const modeCount =
    Number(spec.testsPure !== undefined) +
    Number(spec.pureTestGlobs !== undefined) +
    Number(spec.domTestGlobs !== undefined);
  if (modeCount > 1) {
    throw new Error(
      `Slice "${slice}" may set at most one of testsPure, pureTestGlobs, or ` +
        'domTestGlobs.',
    );
  }
  const globalsRule =
    spec.globalsRule === undefined ? PURE_GLOBALS : spec.globalsRule;
  const allTests = [
    `${FRONTEND_SRC}/${slice}/**/*.test.{ts,tsx}`,
    `${FRONTEND_SRC}/${slice}/testing/**/*.{ts,tsx}`,
  ];
  if (spec.testsPure === false) {
    return [rule({ files: allTests, patterns, globalsRule: null })];
  }
  if (spec.pureTestGlobs) {
    return [
      rule({ files: allTests, patterns, globalsRule: null }),
      rule({ files: spec.pureTestGlobs, patterns, globalsRule }),
    ];
  }
  if (spec.domTestGlobs) {
    return [
      rule({ files: allTests, patterns, globalsRule }),
      rule({ files: spec.domTestGlobs, patterns, globalsRule: null }),
    ];
  }
  return [rule({ files: allTests, patterns, globalsRule })];
}

/** Builds default prod, prod-override, and test blocks for a frontend slice. */
function sliceRules(spec) {
  const { slice, prodOverrides = [] } = spec;
  const globalsRule =
    spec.globalsRule === undefined ? PURE_GLOBALS : spec.globalsRule;
  const { prod, test } = buildSlicePatterns(spec);
  const testIgnores = [
    TEST_GLOB,
    `${FRONTEND_SRC}/${slice}/testing/**/*.{ts,tsx}`,
  ];
  const overrideRules = prodOverrides.map((entry) =>
    rule({
      files: entry.files,
      ignores: [...testIgnores, ...(entry.ignores ?? [])],
      patterns: [...prod, ...(entry.extraPatterns ?? [])],
      globalsRule: entry.globalsRule,
    }),
  );
  return [
    rule({
      files: [`${FRONTEND_SRC}/${slice}/**/*.{ts,tsx}`],
      ignores: testIgnores,
      patterns: prod,
      globalsRule,
    }),
    ...overrideRules,
    ...buildSliceTestRules(slice, test, spec),
  ];
}

/** Builds rules for a zero-dependency frontend slice (`audio`, `pwa`). */
function standaloneSliceRules(spec) {
  const { slice } = spec;
  if (spec.prodOverrides?.some((entry) => entry.extraPatterns !== undefined)) {
    throw new Error(
      `Standalone slice "${slice}" prodOverrides cannot set extraPatterns.`,
    );
  }
  const fullSpec = {
    ...spec,
    allowed: [slice],
    sharedAllowed: [],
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
  };
  const { prod, test } = buildSlicePatterns(fullSpec);
  const rootParent = {
    regex: '^\\.\\.(?:/|$)',
    message: `src/${slice} root files cannot import parent directories.`,
  };
  return [
    ...sliceRules(fullSpec),
    rule({
      files: [`${FRONTEND_SRC}/${slice}/*.{ts,tsx}`],
      ignores: [TEST_GLOB],
      patterns: [...prod, rootParent],
    }),
    rule({
      files: [`${FRONTEND_SRC}/${slice}/*.test.{ts,tsx}`],
      patterns: [...test, rootParent],
    }),
  ];
}

const I18N_NO_SELF_BARREL = {
  regex:
    '^(?:\\.\\./|src/)i18n(?:/|$)|^\\./index' + EXT_SUFFIX + '|^\\.\\.?/?$',
  message:
    'src/i18n modules must use relative sibling imports rather than the ' +
    'src/i18n barrel.',
};
const I18N_ROOT_NO_PARENT = {
  regex: '^\\.\\.(?:/|$)',
  message: 'src/i18n root files cannot import parent directories.',
};
const I18N_LOCALE_NO_BARREL_OR_CATALOG = {
  regex: '^\\.\\.(?:/(?:index|catalog)' + EXT_SUFFIX + '|/?$)|^src/i18n(?:/|$)',
  message:
    'src/i18n/locales modules cannot import src/i18n barrel or catalog to ' +
    'prevent circular dependencies.',
};

/** Builds relative and alias `src/storage` CQRS isolation patterns. */
function storageCqrsPatterns(blocked, message) {
  const names = [...blocked, 'gameStorage', 'index'].join('|');
  return [
    { regex: `^\\.{1,2}/(?:${names})${EXT_SUFFIX}`, message },
    { regex: `^src/storage(?:/(?:${names})${EXT_SUFFIX}|/?$)`, message },
    { regex: '^\\.\\./?$', message },
  ];
}

const STORAGE_I18N_IMPORTS_ONLY = {
  regex: '^(?:\\.{1,2}/|src/)i18n(?:/index)?(?:\\.[cm]?[jt]sx?)?$',
  allowImportNames: ['assertSupportedLocale', 'Locale', 'parseLocale'],
  message:
    'src/storage production code may only import canonical locale types and ' +
    'guards (Locale, parseLocale, assertSupportedLocale) from src/i18n, not ' +
    'message catalogs or resolution helpers.',
};
const STORAGE_QUERY_READ_ONLY = storageCqrsPatterns(
  ['commands', 'db'],
  'CQRS queries are read-only and cannot import commands, db, gameStorage, ' +
    'or the storage barrel.',
);
const STORAGE_COMMAND_WRITE_ONLY = storageCqrsPatterns(
  ['queries'],
  'CQRS commands cannot import queries, gameStorage, or the storage barrel.',
);
const TUTORIAL_CTRL_ISOLATION = [
  {
    regex: '^(?:\\.{1,2}/|src/)storage' + EXT_SUFFIX,
    message: 'tutorialController must stay storage-blind without src/storage.',
  },
  {
    regex: '^(?:\\.{1,2}/|src/)i18n' + EXT_SUFFIX,
    message:
      'tutorialController stays language-agnostic; resolve copy in ' +
      'src/ui/utils.',
  },
  {
    regex:
      '^(?:\\.|(?:\\.\\./|src/)app)(?:/(?:playSession|gameApp|index)' +
      EXT_SUFFIX +
      '|/?$)',
    message: 'tutorialController cannot import storage-backed app modules.',
  },
];
const MOVE_SOUND_ISOLATION = [
  denyTargets({
    allowed: ['audio'],
    message:
      'moveSound must depend only on @walls-and-tails/shared/game and ' +
      'src/audio.',
  }),
  ...denySharedModules(
    ['game'],
    'moveSound must depend only on @walls-and-tails/shared/game and src/audio.',
  ),
  {
    regex: '^\\.(?:/|$)',
    message: 'moveSound cannot import sibling app modules.',
  },
];

const SLICE_RULES = [
  ...sliceRules({
    slice: 'tutorial',
    allowed: ['tutorial'],
    sharedAllowed: ['game'],
    message:
      'src/tutorial may only import @walls-and-tails/shared/game and its own ' +
      'internals.',
    prodPatterns: [
      {
        regex: '^(?!\\.{1,2}/|@walls-and-tails/shared/game$)',
        message:
          'Tutorial prod code may only use local modules and ' +
          '@walls-and-tails/shared/game.',
      },
    ],
  }),
  ...sliceRules({
    slice: 'i18n',
    allowed: ['i18n'],
    sharedAllowed: ['game'],
    message:
      'src/i18n may only import @walls-and-tails/shared/game and its own ' +
      'internals.',
    globalsRule: GAME_PURE_GLOBALS,
    prodPatterns: [
      {
        regex: '^(?!\\.{1,2}/|@walls-and-tails/shared/game$)',
        message:
          'src/i18n production code may only import local modules and ' +
          '@walls-and-tails/shared/game.',
      },
      I18N_NO_SELF_BARREL,
    ],
    prodOverrides: [
      {
        files: [`${FRONTEND_SRC}/i18n/*.{ts,tsx}`],
        extraPatterns: [I18N_ROOT_NO_PARENT],
      },
      {
        files: [`${FRONTEND_SRC}/i18n/locales/**/*.{ts,tsx}`],
        extraPatterns: [I18N_LOCALE_NO_BARREL_OR_CATALOG],
      },
    ],
  }),
  ...sliceRules({
    slice: 'renderer',
    allowed: ['renderer', 'styles'],
    sharedAllowed: ['game'],
    message:
      'src/renderer may only import @walls-and-tails/shared/game, ' +
      'src/styles, and its own internals.',
    prodOverrides: [
      {
        files: [
          `${FRONTEND_SRC}/renderer/animationDriver.ts`,
          `${FRONTEND_SRC}/renderer/viewport.ts`,
        ],
        globalsRule: null,
      },
    ],
    pureTestGlobs: [
      `${FRONTEND_SRC}/renderer/animation/**/*.test.{ts,tsx}`,
      `${FRONTEND_SRC}/renderer/sketch/**/*.test.{ts,tsx}`,
    ],
  }),
  ...sliceRules({
    slice: 'input',
    allowed: ['input'],
    sharedAllowed: ['game'],
    message:
      'src/input may only import @walls-and-tails/shared/game and its own ' +
      'internals.',
    prodOverrides: [
      {
        files: [`${FRONTEND_SRC}/input/inputController.ts`],
        globalsRule: ['error', 'document'],
      },
    ],
    pureTestGlobs: [
      `${FRONTEND_SRC}/input/swipe/**/*.test.{ts,tsx}`,
      `${FRONTEND_SRC}/input/keyboard/**/*.test.{ts,tsx}`,
    ],
  }),
  ...sliceRules({
    slice: 'storage',
    allowed: ['i18n', 'storage'],
    sharedAllowed: ['game'],
    message:
      'src/storage may only import @walls-and-tails/shared/game, src/i18n, ' +
      'and its own internals.',
    prodPatterns: [NO_FAKE_IDB, STORAGE_I18N_IMPORTS_ONLY],
    prodOverrides: [
      {
        files: [`${FRONTEND_SRC}/storage/queries/**/*.{ts,tsx}`],
        extraPatterns: STORAGE_QUERY_READ_ONLY,
      },
      {
        files: [`${FRONTEND_SRC}/storage/commands/**/*.{ts,tsx}`],
        extraPatterns: STORAGE_COMMAND_WRITE_ONLY,
      },
      {
        files: [`${FRONTEND_SRC}/storage/db/fallbackDatabase.ts`],
        globalsRule: STORAGE_COORDINATOR_GLOBALS,
      },
    ],
    domTestGlobs: [
      `${FRONTEND_SRC}/storage/*.test.{ts,tsx}`,
      `${FRONTEND_SRC}/storage/testing/**/*.{ts,tsx}`,
    ],
  }),
  ...standaloneSliceRules({
    slice: 'audio',
    prodOverrides: [
      {
        files: [`${FRONTEND_SRC}/audio/browserAudioAdapter.ts`],
        globalsRule: AUDIO_ADAPTER_GLOBALS,
      },
    ],
    domTestGlobs: [`${FRONTEND_SRC}/audio/browserAudioAdapter.test.ts`],
  }),
  ...standaloneSliceRules({ slice: 'pwa' }),
  ...sliceRules({
    slice: 'app',
    allowed: [
      'tutorial',
      'i18n',
      'renderer',
      'input',
      'storage',
      'audio',
      'ui',
      'app',
    ],
    sharedAllowed: ['game'],
    message: 'src/app cannot import dev, pwa, main, domIds, or styles.',
    prodOverrides: [
      {
        files: [`${FRONTEND_SRC}/app/tutorialController.ts`],
        extraPatterns: TUTORIAL_CTRL_ISOLATION,
      },
      {
        files: [`${FRONTEND_SRC}/app/moveSound.ts`],
        extraPatterns: MOVE_SOUND_ISOLATION,
      },
    ],
  }),
  ...sliceRules({
    slice: 'dev',
    allowed: ['renderer', 'storage', 'domIds', 'dev'],
    sharedAllowed: ['game'],
    allowDev: true,
    message:
      'src/dev may only import @walls-and-tails/shared/game, renderer, ' +
      'storage, domIds, and itself.',
    testsPure: false,
  }),
];

// ---------------------------------------------------------------------------
// L1 UI Slice (`packages/frontend/src/ui/` — React/Redux & leaf isolation)
// ---------------------------------------------------------------------------
const UI_FORBIDDEN_MSG =
  'src/ui may only import @walls-and-tails/shared/game, src/i18n, ' +
  'src/domIds, and its own internals (src/tutorial metadata is limited to ' +
  'src/ui/types.ts, src/ui/utils/, and UI tests; zero src/storage or sibling ' +
  'slice imports).';
const UI_FORBIDDEN_ROOT = denyTargets({
  allowed: ['i18n', 'ui', 'domIds'],
  message: UI_FORBIDDEN_MSG,
});
const UI_FORBIDDEN_ROOT_WITH_TUTORIAL = denyTargets({
  allowed: ['tutorial', 'i18n', 'ui', 'domIds'],
  message: UI_FORBIDDEN_MSG,
});
const UI_FORBIDDEN_NESTED = denyTargets({
  allowed: ['i18n', 'ui', 'domIds'],
  prefix: 'src/',
  message: UI_FORBIDDEN_MSG,
});
const UI_FORBIDDEN_NESTED_TEST = denyTargets({
  allowed: ['tutorial', 'i18n', 'ui', 'domIds'],
  prefix: 'src/',
  message: UI_FORBIDDEN_MSG,
});
const UI_SHARED_DENY = denySharedModules(['game'], UI_FORBIDDEN_MSG);
const TUTORIAL_SEMANTIC_IMPORTS_ONLY = {
  regex: '^(?:\\.{1,2}/|src/)tutorial(?:/index)?(?:\\.[cm]?[jt]sx?)?$',
  allowImportNames: [
    'TutorialBoardId',
    'TutorialFeedback',
    'TutorialFeedbackCode',
    'TutorialOffPathKey',
    'TutorialPhase',
    'TutorialPrompt',
    'TutorialPromptKey',
  ],
  message:
    'src/ui production code may only import semantic types and enums from ' +
    'src/tutorial, not step-machine transition functions or other exports.',
};
const UI_BASE_COMMON = [
  DEEP_RELATIVE,
  NO_BACKEND_PKG,
  NO_SHARED_DEEP,
  NO_LEGACY_SRC_GAME,
  NO_DEV_SLICE,
  ...UI_SHARED_DENY,
];
const UI_ROOT_PROD = [
  ...UI_BASE_COMMON,
  NO_TESTING,
  deepSlice('i18n'),
  UI_FORBIDDEN_ROOT,
];
const UI_TUTORIAL_META_PROD = [
  ...UI_BASE_COMMON,
  NO_TESTING,
  deepSlice('tutorial'),
  deepSlice('i18n'),
  TUTORIAL_SEMANTIC_IMPORTS_ONLY,
  UI_FORBIDDEN_ROOT_WITH_TUTORIAL,
];
const UI_ROOT_TEST = [
  ...UI_BASE_COMMON,
  denyExternalTesting('ui'),
  deepSlice('tutorial'),
  deepSlice('i18n'),
  UI_FORBIDDEN_ROOT_WITH_TUTORIAL,
];
const UI_COMP_PROD = [
  ...UI_BASE_COMMON,
  NO_TESTING,
  deepSlice('i18n'),
  UI_FORBIDDEN_NESTED,
];
const UI_COMP_TEST = [
  ...UI_BASE_COMMON,
  denyExternalTesting('ui'),
  deepSlice('tutorial', 'src/'),
  deepSlice('i18n'),
  UI_FORBIDDEN_NESTED_TEST,
];
const UI_CONNECTED_GLOBS = UI_CONNECTED_COMPONENTS.map(
  (name) => `${FRONTEND_SRC}/ui/components/${name}/**/*.{ts,tsx}`,
);
const UI_PURE_TEST_HELPERS = [
  `${FRONTEND_SRC}/ui/testing/recordingCallbacks.{ts,tsx}`,
  `${FRONTEND_SRC}/ui/testing/testData.{ts,tsx}`,
];
const UI_RULES = [
  rule({
    files: [`${FRONTEND_SRC}/ui/**/*.{ts,tsx}`],
    ignores: [TEST_GLOB, `${FRONTEND_SRC}/ui/testing/**/*.{ts,tsx}`],
    patterns: UI_ROOT_PROD,
    globalsRule: PURE_GLOBALS,
  }),
  rule({
    files: [`${FRONTEND_SRC}/ui/types.ts`],
    patterns: UI_TUTORIAL_META_PROD,
  }),
  rule({
    files: [
      `${FRONTEND_SRC}/ui/**/*.test.{ts,tsx}`,
      `${FRONTEND_SRC}/ui/testing/**/*.{ts,tsx}`,
    ],
    patterns: UI_ROOT_TEST,
    globalsRule: null,
  }),
  ...[
    {
      dir: 'utils',
      baseProd: UI_TUTORIAL_META_PROD,
      prod: [NO_REACT],
      test: [NO_REACT],
      cross: [
        ...NO_UI_ROOT_OR_MOUNT,
        {
          regex:
            '^(?:\\.\\./|src/ui/)(?:components|context|hooks|state)' +
            EXT_SUFFIX,
          message:
            'src/ui/utils cannot import UI components, context, hooks, or ' +
            'state.',
        },
      ],
      pureTest: true,
    },
    {
      dir: 'state',
      prod: [NO_REACT_IN_STATE],
      test: [NO_REACT_IN_STATE],
      cross: [
        ...NO_UI_ROOT_OR_MOUNT,
        {
          regex:
            '^(?:\\.\\./|src/ui/)(?:components|context|hooks)' + EXT_SUFFIX,
          message:
            'src/ui/state cannot import UI components, context, or hooks.',
        },
      ],
      pureTest: true,
    },
    {
      dir: 'context',
      prod: [noReactDomOrRedux('context')],
      test: [NO_REDUX],
      cross: [
        ...NO_UI_ROOT_OR_MOUNT,
        {
          regex: '^(?:\\.\\./|src/ui/)(?:components|hooks|state)' + EXT_SUFFIX,
          message:
            'src/ui/context cannot import UI components, hooks, or Redux ' +
            'state.',
        },
      ],
      pureTest: false,
    },
    {
      dir: 'hooks',
      prod: [noReactDomOrRedux('hooks')],
      test: [NO_REDUX],
      cross: [
        ...NO_UI_ROOT_OR_MOUNT,
        {
          regex:
            '^(?:\\.\\./|src/ui/)(?:components|context|state)' + EXT_SUFFIX,
          message:
            'src/ui/hooks cannot import UI components, context, or Redux ' +
            'state.',
        },
      ],
      pureTest: false,
    },
  ].flatMap(({ dir, baseProd = UI_ROOT_PROD, prod, test, cross, pureTest }) => [
    rule({
      files: [`${FRONTEND_SRC}/ui/${dir}/**/*.{ts,tsx}`],
      ignores: [TEST_GLOB],
      patterns: [...baseProd, ...prod, ...cross, NO_DOM_IDS],
    }),
    rule({
      files: [`${FRONTEND_SRC}/ui/${dir}/**/*.test.{ts,tsx}`],
      patterns: [...UI_ROOT_TEST, ...test, ...cross, NO_DOM_IDS, NO_UI_HARNESS],
      globalsRule: pureTest ? PURE_GLOBALS : null,
    }),
  ]),
  rule({
    files: [`${FRONTEND_SRC}/ui/components/**/*.{ts,tsx}`],
    ignores: [TEST_GLOB],
    patterns: UI_COMP_PROD,
  }),
  rule({
    files: [`${FRONTEND_SRC}/ui/components/*/**/*.{ts,tsx}`],
    ignores: [TEST_GLOB, ...UI_CONNECTED_GLOBS],
    patterns: [
      ...UI_COMP_PROD,
      NO_REDUX,
      NO_DOM_IDS,
      NO_UI_STATE_OR_CONTEXT,
      NO_UI_ROOT_OR_MOUNT_ALIAS,
      NO_UI_CONNECTED_COMPONENTS,
    ],
  }),
  rule({
    files: [`${FRONTEND_SRC}/ui/components/**/*.test.{ts,tsx}`],
    patterns: UI_COMP_TEST,
  }),
  rule({
    files: UI_PURE_TEST_HELPERS,
    patterns: [
      ...UI_ROOT_TEST,
      NO_REACT,
      NO_DOM_IDS,
      NO_UI_HARNESS,
      NO_LOCAL_TEST_UTILS,
      ...NO_UI_ROOT_OR_MOUNT,
      {
        regex:
          '^(?:\\.\\./|src/ui/)(?:components|context|hooks|state)' + EXT_SUFFIX,
        message:
          'Pure UI test helpers cannot import UI components, context, hooks, ' +
          'or state.',
      },
    ],
    globalsRule: PURE_GLOBALS,
  }),
];

// ---------------------------------------------------------------------------
// L3 Composition Root, Scripts, Root Catch-Alls, & E2E
// ---------------------------------------------------------------------------
/** Builds a deep-import ban for source-root files outside named slices. */
function rootDeepSlice(slice) {
  return deepSlice(
    slice,
    '(?:\\.{1,2}/|(?:\\.{1,2}/)?(?:packages/frontend/)?src/)',
  );
}

const FRONTEND_SLICE_GLOBS = FRONTEND_SLICES.map(
  (slice) => `${FRONTEND_SRC}/${slice}/**/*.{ts,tsx}`,
);
const NON_DEV_DEEP = FRONTEND_SLICES.filter((slice) => slice !== 'dev').map(
  rootDeepSlice,
);
const E2E_DEEP = FRONTEND_SLICES.map((slice) =>
  slice === 'renderer'
    ? {
        regex:
          '^(?:\\.\\./packages/frontend/src/|src/)renderer/(?!testing/testData$)',
        message:
          'Import from src/renderer barrel or renderer/testing/testData.',
      }
    : deepSlice(slice, '(?:\\.\\./packages/frontend/src/|src/)'),
);
const ENTRY_AND_TOOLING_RULES = [
  rule({
    files: [`${FRONTEND_SRC}/main.ts`],
    patterns: [
      DEEP_RELATIVE,
      NO_REACT,
      NO_BACKEND_PKG,
      NO_SHARED_DEEP,
      NO_LEGACY_SRC_GAME,
      NO_TESTING,
      ...FRONTEND_SLICES.map(rootDeepSlice),
    ],
  }),
  rule({
    files: [
      'packages/frontend/vite.config.ts',
      'packages/frontend/scripts/**/*.{mjs,ts}',
      'scripts/**/*.{mjs,ts}',
    ],
    patterns: [
      DEEP_RELATIVE,
      NO_BACKEND_PKG,
      NO_SHARED_DEEP,
      rootDeepSlice('pwa'),
    ],
  }),
  rule({
    files: [`${FRONTEND_SRC}/**/*.{ts,tsx}`],
    ignores: [
      ...FRONTEND_SLICE_GLOBS,
      `${FRONTEND_SRC}/main.ts`,
      TEST_GLOB,
      `${FRONTEND_SRC}/**/testing/**/*.{ts,tsx}`,
    ],
    patterns: [
      DEEP_RELATIVE,
      NO_REACT,
      NO_BACKEND_PKG,
      NO_SHARED_DEEP,
      NO_LEGACY_SRC_GAME,
      NO_DEV_SLICE,
      NO_TESTING,
      ...NON_DEV_DEEP,
    ],
  }),
  rule({
    files: [
      `${FRONTEND_SRC}/**/*.test.{ts,tsx}`,
      `${FRONTEND_SRC}/**/testing/**/*.{ts,tsx}`,
    ],
    ignores: FRONTEND_SLICE_GLOBS,
    patterns: [
      DEEP_RELATIVE,
      NO_REACT,
      NO_BACKEND_PKG,
      NO_SHARED_DEEP,
      NO_LEGACY_SRC_GAME,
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
      NO_BACKEND_PKG,
      NO_SHARED_DEEP,
      NO_LEGACY_SRC_GAME,
      ...E2E_DEEP,
      {
        regex:
          '^(?:\\.\\./packages/frontend/src/|src/)main(?:\\.[cm]?[jt]sx?)?$',
        message: 'E2E tests cannot import browser bootstrap src/main.',
      },
    ],
  }),
];

export default defineConfig([
  globalIgnores([
    'dist',
    'packages/*/dist',
    '.wrangler',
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
    files: [`${FRONTEND_SRC}/ui/**/*.{ts,tsx}`],
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
    },
  },
  ...SHARED_RULES,
  ...BACKEND_RULES,
  ...SLICE_RULES,
  ...UI_RULES,
  ...ENTRY_AND_TOOLING_RULES,
  {
    files: ['**/*.{test,spec}.{mjs,ts,tsx}'],
    rules: { 'max-lines-per-function': 'off' },
  },
  eslintConfigPrettier,
]);
