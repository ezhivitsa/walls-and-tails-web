import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import eslintConfigPrettier from 'eslint-config-prettier/flat';
import reactHooks from 'eslint-plugin-react-hooks';
import simpleImportSort from 'eslint-plugin-simple-import-sort';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/**
 * Declarative 4-layer architecture DAG for ESLint import & global boundaries:
 * - L0 (Pure Core): `game`, `tutorial`, `i18n`
 * - L1 (Peer Drivers & Representation): `renderer`, `input`, `storage`,
 *   `audio`, `analytics`, `pwa`, `ui`
 * - L2 (Orchestration): `app`
 * - L3 (Composition Root & Tooling): `main.ts`, `dev`, `e2e`, `scripts`,
 *   `worker`
 *
 * Enforces cross-slice public barrels, CQRS isolation, UI purity/direction
 * guards, and global restrictions without policing intra-slice subfolder
 * barrels. In ESLint flat config, every block declaring
 * `no-restricted-imports` composes its complete slice base patterns (because
 * flat config replaces rather than merges rule options).
 */
const ALL_SLICES = [
  'game',
  'tutorial',
  'i18n',
  'renderer',
  'input',
  'storage',
  'audio',
  'analytics',
  'ui',
  'app',
  'dev',
  'pwa',
];
const ALL_TARGETS = [...ALL_SLICES, 'main', 'domIds', 'styles'];
const UI_SCREEN_COMPONENTS = [
  'boardGuide',
  'confirmDialog',
  'consentDialog',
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
const STORAGE_FREE_ADAPTER_GLOBALS = [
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
    `src/${slice}/**/*.test.{ts,tsx}`,
    `src/${slice}/testing/**/*.{ts,tsx}`,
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

/**
 * Builds default prod, prod-override, and test flat-config blocks for a
 * top-level slice.
 *
 * - `globalsRule`: defaults to `PURE_GLOBALS` when omitted (`undefined`); pass
 *   `null` to emit `'no-restricted-globals': 'off'`.
 * - `prodOverrides`: layered after the default prod block and automatically
 *   ignoring test and `testing/` files. Omit `globalsRule` on an entry to
 *   inherit the slice default; pass `null` to clear global restrictions. Each
 *   matching override replaces `no-restricted-imports` with
 *   `[...prod, ...extraPatterns]`, so overlapping overrides must be merged
 *   into a single entry.
 * - `testsPure`, `pureTestGlobs`, `domTestGlobs`: mutually exclusive test
 *   global-isolation modes (default: all tests use `globalsRule`).
 */
function sliceRules(spec) {
  const { slice, prodOverrides = [] } = spec;
  const globalsRule =
    spec.globalsRule === undefined ? PURE_GLOBALS : spec.globalsRule;
  const { prod, test } = buildSlicePatterns(spec);
  const testIgnores = [TEST_GLOB, `src/${slice}/testing/**/*.{ts,tsx}`];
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
      files: [`src/${slice}/**/*.{ts,tsx}`],
      ignores: testIgnores,
      patterns: prod,
      globalsRule,
    }),
    ...overrideRules,
    ...buildSliceTestRules(slice, test, spec),
  ];
}

/**
 * Builds rules for a zero-dependency slice (local prod, bun:test tests) and
 * blocks `..` imports from root-level files.
 *
 * `prodOverrides` cannot set `extraPatterns` (the trailing root block replaces
 * `no-restricted-imports`); `allowed`, `message`, `prodPatterns`, and
 * `testPatterns` are fixed by this helper.
 */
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
      files: [`src/${slice}/*.{ts,tsx}`],
      ignores: [TEST_GLOB],
      patterns: [...prod, rootParent],
    }),
    rule({
      files: [`src/${slice}/*.test.{ts,tsx}`],
      patterns: [...test, rootParent],
    }),
  ];
}

// ---------------------------------------------------------------------------
// L0–L3 Slice Rules (`game`, `tutorial`, `i18n`, `renderer`, `input`,
// `storage`, `audio`, `analytics`, `pwa`, `app`, `dev`)
// ---------------------------------------------------------------------------
const I18N_NO_SELF_BARREL = {
  regex:
    '^(?:\\.\\./|src/)i18n(?:/|$)|^\\./index' + EXT_SUFFIX + '|^\\.\\.?/?$',
  message:
    'src/i18n modules must use relative sibling imports rather than the ' +
    'src/i18n barrel.',
};
const I18N_ROOT_NO_PARENT = {
  regex: '^\\.\\.(?:/(?!game(?:\\.[cm]?[jt]sx?)?$)|$)',
  message:
    'src/i18n root files cannot import parent directories other than the ' +
    'src/game barrel.',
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
    regex: '^(?:\\.{1,2}/|src/)analytics' + EXT_SUFFIX,
    message:
      'tutorialController stays analytics-free; emit tutorial events from ' +
      'gameApp.',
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
    slice: 'i18n',
    allowed: ['game', 'i18n'],
    message: 'src/i18n may only import src/game and its own internals.',
    globalsRule: GAME_PURE_GLOBALS,
    prodPatterns: [
      {
        regex: '^(?!\\.{1,2}/|src/game$)',
        message:
          'src/i18n production code may only import local modules and ' +
          'src/game.',
      },
      I18N_NO_SELF_BARREL,
    ],
    prodOverrides: [
      {
        files: ['src/i18n/*.{ts,tsx}'],
        extraPatterns: [I18N_ROOT_NO_PARENT],
      },
      {
        files: ['src/i18n/locales/**/*.{ts,tsx}'],
        extraPatterns: [I18N_LOCALE_NO_BARREL_OR_CATALOG],
      },
    ],
  }),
  ...sliceRules({
    slice: 'renderer',
    allowed: ['game', 'renderer', 'styles'],
    message:
      'src/renderer may only import src/game, src/styles, and its own ' +
      'internals.',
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
    allowed: ['game', 'i18n', 'storage'],
    message:
      'src/storage may only import src/game, src/i18n, and its own internals.',
    prodPatterns: [NO_FAKE_IDB, STORAGE_I18N_IMPORTS_ONLY],
    prodOverrides: [
      {
        files: ['src/storage/queries/**/*.{ts,tsx}'],
        extraPatterns: STORAGE_QUERY_READ_ONLY,
      },
      {
        files: ['src/storage/commands/**/*.{ts,tsx}'],
        extraPatterns: STORAGE_COMMAND_WRITE_ONLY,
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
      {
        files: ['src/audio/browserAudioAdapter.ts'],
        globalsRule: STORAGE_FREE_ADAPTER_GLOBALS,
      },
    ],
    domTestGlobs: ['src/audio/browserAudioAdapter.test.ts'],
  }),
  ...standaloneSliceRules({
    slice: 'analytics',
    globalsRule: [...PURE_GLOBALS, 'globalThis', 'self'],
    prodOverrides: [
      {
        files: ['src/analytics/browserGtagAdapter.ts'],
        globalsRule: STORAGE_FREE_ADAPTER_GLOBALS,
      },
    ],
    domTestGlobs: ['src/analytics/browserGtagAdapter.test.ts'],
  }),
  ...standaloneSliceRules({ slice: 'pwa' }),
  ...sliceRules({
    slice: 'app',
    allowed: [
      'game',
      'tutorial',
      'i18n',
      'renderer',
      'input',
      'storage',
      'audio',
      'analytics',
      'ui',
      'app',
    ],
    message: 'src/app cannot import dev, pwa, main, domIds, or styles.',
    prodOverrides: [
      {
        files: ['src/app/tutorialController.ts'],
        extraPatterns: TUTORIAL_CTRL_ISOLATION,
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
  'src/ui may only import src/game, src/i18n, src/domIds, and its own ' +
  'internals (src/tutorial metadata is limited to src/ui/types.ts, ' +
  'src/ui/utils/, and UI tests; zero src/storage or sibling slice imports).';
const UI_FORBIDDEN_ROOT = denyTargets({
  allowed: ['game', 'i18n', 'ui', 'domIds'],
  message: UI_FORBIDDEN_MSG,
});
const UI_FORBIDDEN_ROOT_WITH_TUTORIAL = denyTargets({
  allowed: ['game', 'tutorial', 'i18n', 'ui', 'domIds'],
  message: UI_FORBIDDEN_MSG,
});
// `src/ui/components/tutorial/` shares a folder name with L0 `src/tutorial/`.
// Using `prefix: 'src/'` lets `../tutorial` and `./tutorial` work while
// blocking `src/tutorial` in prod components and deep `src/tutorial/*` in
// component tests, and `DEEP_RELATIVE` prevents `../../tutorial` escapes.
const UI_FORBIDDEN_NESTED = denyTargets({
  allowed: ['game', 'i18n', 'ui', 'domIds'],
  prefix: 'src/',
  message: UI_FORBIDDEN_MSG,
});
const UI_FORBIDDEN_NESTED_TEST = denyTargets({
  allowed: ['game', 'tutorial', 'i18n', 'ui', 'domIds'],
  prefix: 'src/',
  message: UI_FORBIDDEN_MSG,
});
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
const UI_ROOT_PROD = [
  DEEP_RELATIVE,
  NO_DEV_SLICE,
  NO_TESTING,
  deepSlice('game'),
  deepSlice('i18n'),
  UI_FORBIDDEN_ROOT,
];
const UI_TUTORIAL_META_PROD = [
  DEEP_RELATIVE,
  NO_DEV_SLICE,
  NO_TESTING,
  deepSlice('game'),
  deepSlice('tutorial'),
  deepSlice('i18n'),
  TUTORIAL_SEMANTIC_IMPORTS_ONLY,
  UI_FORBIDDEN_ROOT_WITH_TUTORIAL,
];
const UI_ROOT_TEST = [
  DEEP_RELATIVE,
  NO_DEV_SLICE,
  denyExternalTesting('ui'),
  deepSlice('game'),
  deepSlice('tutorial'),
  deepSlice('i18n'),
  UI_FORBIDDEN_ROOT_WITH_TUTORIAL,
];
const UI_COMP_PROD = [
  DEEP_RELATIVE,
  NO_DEV_SLICE,
  NO_TESTING,
  deepSlice('game'),
  deepSlice('i18n'),
  UI_FORBIDDEN_NESTED,
];
const UI_COMP_TEST = [
  DEEP_RELATIVE,
  NO_DEV_SLICE,
  denyExternalTesting('ui'),
  deepSlice('game'),
  deepSlice('tutorial', 'src/'),
  deepSlice('i18n'),
  UI_FORBIDDEN_NESTED_TEST,
];
const UI_CONNECTED_GLOBS = UI_CONNECTED_COMPONENTS.map(
  (name) => `src/ui/components/${name}/**/*.{ts,tsx}`,
);
const UI_PURE_TEST_HELPERS = [
  'src/ui/testing/recordingCallbacks.{ts,tsx}',
  'src/ui/testing/testData.{ts,tsx}',
];
const UI_RULES = [
  // Fail-closed recursive defaults for all UI prod & test files; specialized
  // overrides below layer cleanly on top.
  rule({
    files: ['src/ui/**/*.{ts,tsx}'],
    ignores: [TEST_GLOB, 'src/ui/testing/**/*.{ts,tsx}'],
    patterns: UI_ROOT_PROD,
    globalsRule: PURE_GLOBALS,
  }),
  rule({
    files: ['src/ui/types.ts'],
    patterns: UI_TUTORIAL_META_PROD,
  }),
  rule({
    files: ['src/ui/**/*.test.{ts,tsx}', 'src/ui/testing/**/*.{ts,tsx}'],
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
      files: [`src/ui/${dir}/**/*.{ts,tsx}`],
      ignores: [TEST_GLOB],
      patterns: [...baseProd, ...prod, ...cross, NO_DOM_IDS],
    }),
    rule({
      files: [`src/ui/${dir}/**/*.test.{ts,tsx}`],
      patterns: [...UI_ROOT_TEST, ...test, ...cross, NO_DOM_IDS, NO_UI_HARNESS],
      globalsRule: pureTest ? PURE_GLOBALS : null,
    }),
  ]),
  rule({
    files: ['src/ui/components/**/*.{ts,tsx}'],
    ignores: [TEST_GLOB],
    patterns: UI_COMP_PROD,
  }),
  rule({
    files: ['src/ui/components/*/**/*.{ts,tsx}'],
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
    files: ['src/ui/components/**/*.test.{ts,tsx}'],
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
    patterns: [DEEP_RELATIVE, rootDeepSlice('pwa'), rootDeepSlice('analytics')],
  }),
  rule({
    files: ['worker/**/*.ts'],
    ignores: [TEST_GLOB],
    patterns: [
      DEEP_RELATIVE,
      NO_REACT,
      NO_TESTING,
      {
        regex: '^(?!\\./|\\.\\./scripts/hostingConfig(?:\\.[cm]?[jt]s)?$)',
        message:
          'worker/ production code may only import local worker modules and ' +
          '../scripts/hostingConfig.',
      },
    ],
    globalsRule: WORKER_GLOBALS,
  }),
  rule({
    files: ['worker/**/*.test.ts'],
    patterns: [
      DEEP_RELATIVE,
      NO_REACT,
      NO_EXTERNAL_TESTING,
      {
        regex:
          '^(?!\\./|\\.\\./scripts/hostingConfig(?:\\.[cm]?[jt]s)?$|bun:test$)',
        message:
          'worker/ tests may only import bun:test, local worker modules, and ' +
          '../scripts/hostingConfig.',
      },
    ],
    globalsRule: PURE_GLOBALS,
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
  // `gtag.js` requires real `IArguments` objects pushed to `window.dataLayer`
  // (see `createGtagFn`); scoped here instead of inline `eslint-disable`.
  {
    files: ['src/analytics/browserGtagAdapter.ts'],
    rules: { 'prefer-rest-params': 'off' },
  },
  {
    files: ['**/*.{test,spec}.{mjs,ts,tsx}'],
    rules: { 'max-lines-per-function': 'off' },
  },
  eslintConfigPrettier,
]);
