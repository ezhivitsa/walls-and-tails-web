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
 *   `audio`, `ui`
 * - L2 (Orchestration): `app`
 * - L3 (Composition Root & Tooling): `main.ts`, `pwa`, `dev`, `e2e`, `scripts`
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
const PARENT_BARREL_REGEX = '^(?:\\./)*\\.\\.(?:/index' + EXT_SUFFIX + '|/?$)';
const SHORT_PARENT_REGEX = '^(?:\\./)*\\.\\./?$';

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

/** Builds a regex restricting deep imports into `slice/` internals. */
function deepSlice(slice, prefix = '(?:\\.{1,2}/|src/)') {
  return {
    regex: `^${prefix}${slice}/`,
    message: `Import from the src/${slice} barrel instead of deep internals.`,
  };
}

/** Builds a regex banning self-imports through `src/<slice>` or `../`. */
function selfSlice(slice, allowSubpaths) {
  if (allowSubpaths) {
    return {
      regex: `^(?:\\.{1,2}/|src/)${slice}(?:/(?!(?:${allowSubpaths})$)|$)`,
      message: `Use relative imports inside src/${slice} or allowed barrels.`,
    };
  }
  return {
    regex: `^(?:\\.{1,2}/|src/)${slice}(?:/|$)`,
    message: `Use direct relative imports inside src/${slice} instead.`,
  };
}

/** Builds a regex banning imports from any target outside `allowed`. */
function denyTargets(options) {
  const {
    allowed,
    extra = [],
    prefix = '(?:\\.{1,2}/|src/)',
    message,
  } = options;
  const blocked = [
    ...ALL_TARGETS.filter((name) => !allowed.includes(name)),
    ...extra,
  ];
  return { regex: `^${prefix}(?:${blocked.join('|')})${EXT_SUFFIX}`, message };
}

/** Builds a regex banning relative imports to listed sibling paths. */
function denySiblings(names, message) {
  return {
    regex: `^(?:\\./)*\\.\\./(?:${names.join('|')})${EXT_SUFFIX}`,
    message,
  };
}

/** Builds a regex banning deep imports into a slice's named subfolders. */
function deepSubfolders(slice, folders, message) {
  return {
    regex: `^(?:\\.{1,2}/|src/${slice}/)(?:${folders.join('|')})/`,
    message,
  };
}

/** Builds a regex banning external `src/<other>/testing` imports in tests. */
function denyExternalTesting(slice) {
  return {
    regex: `^src/(?!${slice}/)(?:[^/]+/)*testing(?:/|$)`,
    message: 'Tests cannot import external testing folders.',
  };
}

/** Builds a cross-submodule exclusion pattern inside `src/ui/`. */
function denyUiSubmodules(names, message) {
  return {
    regex: `^(?:(?:\\./)*\\.\\./|src/ui/)(?:${names.join('|')})${EXT_SUFFIX}`,
    message,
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

/** Converts a declarative submodule spec into a flat-config boundary rule. */
function fromSubmoduleSpec(spec, defaults) {
  const base = spec.base ?? defaults.base;
  const extra = spec.deny ? [denySiblings(spec.deny, spec.msg)] : [];
  const allowSelf = spec.allowSelf ? [spec.allowSelf] : [];
  return rule({
    files: spec.files,
    ignores: spec.ignores === undefined ? [TEST_GLOB] : spec.ignores,
    patterns: [...base, ...allowSelf, ...extra, defaults.noParent],
    globalsRule: spec.globalsRule ?? PURE_GLOBALS,
  });
}

// ---------------------------------------------------------------------------
// L0: Pure Core (`src/game/`, `src/tutorial/`)
// ---------------------------------------------------------------------------
const GAME_SUB_DEEP = deepSubfolders(
  'game',
  ['grid', 'walls', 'targets', 'scoring', 'engine'],
  'Import game submodules through their folder barrel.',
);
const GAME_PROD = [
  DEEP_RELATIVE,
  {
    regex: '^(?!\\.{1,2}/)',
    message: 'src/game production code may only import local modules.',
  },
  selfSlice('game'),
  GAME_SUB_DEEP,
  denyTargets({
    allowed: ['game'],
    extra: ['testing'],
    message: 'src/game must stay pure with zero external or DOM imports.',
  }),
  NO_TESTING,
];
const GAME_LAYERS = [
  { dir: 'grid', deny: ['walls', 'targets', 'scoring', 'engine'] },
  { dir: 'walls', deny: ['targets', 'scoring', 'engine'] },
  { dir: 'targets', deny: ['scoring', 'engine'] },
  { dir: 'scoring', deny: ['grid', 'walls', 'targets', 'engine'] },
  { dir: 'engine', deny: null },
];
const GAME_RULES = [
  ...GAME_LAYERS.map(({ dir, deny }) =>
    fromSubmoduleSpec(
      {
        files: [`src/game/${dir}/**/*.{ts,tsx}`],
        deny,
        msg: deny ? `src/game/${dir} cannot import ${deny.join(', ')}.` : '',
        globalsRule: GAME_PURE_GLOBALS,
      },
      {
        base: GAME_PROD,
        noParent: {
          regex: PARENT_BARREL_REGEX,
          message: 'Game submodules cannot import the parent src/game barrel.',
        },
      },
    ),
  ),
  rule({
    files: ['src/game/**/*.{ts,tsx}'],
    ignores: [
      TEST_GLOB,
      ...GAME_LAYERS.map(({ dir }) => `src/game/${dir}/**/*.{ts,tsx}`),
      'src/game/testing/**/*.{ts,tsx}',
    ],
    patterns: GAME_PROD,
    globalsRule: GAME_PURE_GLOBALS,
  }),
  rule({
    files: ['src/game/**/*.test.{ts,tsx}', 'src/game/testing/**/*.{ts,tsx}'],
    patterns: [
      DEEP_RELATIVE,
      NO_REACT,
      selfSlice('game'),
      GAME_SUB_DEEP,
      denyTargets({
        allowed: ['game'],
        message: 'src/game tests must stay pure with zero external imports.',
      }),
      denyExternalTesting('game'),
    ],
    globalsRule: GAME_PURE_GLOBALS,
  }),
];

const TUTORIAL_FORBIDDEN = denyTargets({
  allowed: ['game', 'tutorial'],
  message: 'src/tutorial may only import src/game and its own internals.',
});
const TUTORIAL_RULES = [
  rule({
    files: ['src/tutorial/**/*.{ts,tsx}'],
    ignores: [TEST_GLOB, 'src/tutorial/testing/**/*.{ts,tsx}'],
    patterns: [
      DEEP_RELATIVE,
      {
        regex: '^(?!\\.{1,2}/|src/game$)',
        message: 'Tutorial prod code may only use local modules and src/game.',
      },
      deepSlice('game'),
      selfSlice('tutorial'),
      TUTORIAL_FORBIDDEN,
      NO_TESTING,
    ],
    globalsRule: PURE_GLOBALS,
  }),
  rule({
    files: [
      'src/tutorial/**/*.test.{ts,tsx}',
      'src/tutorial/testing/**/*.{ts,tsx}',
    ],
    patterns: [
      DEEP_RELATIVE,
      NO_REACT,
      deepSlice('game'),
      selfSlice('tutorial'),
      TUTORIAL_FORBIDDEN,
      denyExternalTesting('tutorial'),
    ],
    globalsRule: PURE_GLOBALS,
  }),
];

// ---------------------------------------------------------------------------
// L1: Peer Drivers & Representation (`renderer`, `input`, `storage`, `ui`,
//     `audio`)
// ---------------------------------------------------------------------------
const SKETCH_SIBLING = {
  regex: '^(?!\\.\\./(?:noise|line|circle|pen)$)(?:\\./)*\\.\\.(?:/|$)',
  message: 'src/renderer/sketch must stay generic and self-contained.',
};
const RENDERER_BASE = [
  DEEP_RELATIVE,
  NO_REACT,
  deepSlice('game'),
  {
    regex: '^(?:\\.{1,2}/|src/renderer/)animation/',
    message: 'Import animation engine modules through src/renderer/animation.',
  },
  {
    regex: '^(?:\\.{1,2}/|src/renderer/)entities/[^/]+/',
    message: 'Import entity renderers through their entities/<name> barrel.',
  },
  {
    regex: '^(?:\\.{1,2}/|src/renderer/)sketch/[^/]+/',
    message: 'Import sketch modules through their sketch/<name> barrel.',
  },
  NO_DEV_SLICE,
  denyTargets({
    allowed: ['game', 'renderer', 'dev', 'styles'],
    message: 'Lower layers cannot import bootstrap, DOM IDs, or upper slices.',
  }),
];
const RENDERER_PROD = [...RENDERER_BASE, NO_TESTING];
const RENDERER_RULES = [
  rule({
    files: ['src/renderer/sketch/**/*.{ts,tsx}'],
    ignores: [TEST_GLOB],
    patterns: [
      DEEP_RELATIVE,
      NO_REACT,
      SKETCH_SIBLING,
      {
        regex: '^\\./(?:noise|line|circle|pen)/',
        message: 'Import sketch modules through their sketch/<name> barrel.',
      },
      { regex: '^src/', message: SKETCH_SIBLING.message },
    ],
    globalsRule: PURE_GLOBALS,
  }),
  rule({
    files: ['src/renderer/sketch/**/*.test.{ts,tsx}'],
    patterns: [
      DEEP_RELATIVE,
      NO_REACT,
      SKETCH_SIBLING,
      {
        regex: '^src/(?!renderer/testing/testUtils$)',
        message:
          'Sketch tests may only import sketch or ' +
          'src/renderer/testing/testUtils.',
      },
    ],
    globalsRule: PURE_GLOBALS,
  }),
  rule({
    files: ['src/renderer/animation/**/*.{ts,tsx}'],
    ignores: [TEST_GLOB],
    patterns: [
      ...RENDERER_PROD,
      {
        regex: '^(?:\\./)*\\.\\.(?:/|$)',
        message: 'src/renderer/animation must stay pure and self-contained.',
      },
      {
        regex: '^src/renderer(?:/|$)',
        message: 'src/renderer/animation must stay pure and self-contained.',
      },
    ],
    globalsRule: PURE_GLOBALS,
  }),
  rule({
    files: ['src/renderer/animation/**/*.test.{ts,tsx}'],
    patterns: RENDERER_BASE,
    globalsRule: PURE_GLOBALS,
  }),
  rule({
    files: ['src/renderer/entities/**/*.{ts,tsx}'],
    ignores: [TEST_GLOB],
    patterns: [
      ...RENDERER_PROD,
      {
        regex: '^(?:\\./)*\\.\\.(?:/|$)',
        message: 'Entity renderers cannot import sibling entity folders.',
      },
      {
        regex: '^src/renderer/entities(?:/|$)',
        message: 'Entity renderers cannot import sibling entity folders.',
      },
      {
        regex: '^src/renderer/animation(?:/|$)',
        message: 'Entity renderers cannot import src/renderer/animation.',
      },
      {
        regex: '^src/renderer(?:/(?:index|boardRenderer)' + EXT_SUFFIX + ')?$',
        message: 'Entity renderers cannot import boardRenderer or index.',
      },
    ],
    globalsRule: PURE_GLOBALS,
  }),
  rule({
    files: ['src/renderer/**/*.{ts,tsx}'],
    ignores: [
      TEST_GLOB,
      'src/renderer/animationDriver.ts',
      'src/renderer/viewport.ts',
      'src/renderer/animation/**/*.{ts,tsx}',
      'src/renderer/sketch/**/*.{ts,tsx}',
      'src/renderer/entities/**/*.{ts,tsx}',
      'src/renderer/testing/**/*.{ts,tsx}',
    ],
    patterns: RENDERER_PROD,
    globalsRule: PURE_GLOBALS,
  }),
  rule({
    files: ['src/renderer/animationDriver.ts', 'src/renderer/viewport.ts'],
    patterns: RENDERER_PROD,
  }),
  rule({
    files: [
      'src/renderer/**/*.test.{ts,tsx}',
      'src/renderer/testing/**/*.{ts,tsx}',
    ],
    ignores: [
      'src/renderer/animation/**/*.test.{ts,tsx}',
      'src/renderer/sketch/**/*.test.{ts,tsx}',
    ],
    patterns: RENDERER_BASE,
  }),
];

const INPUT_BASE = [
  DEEP_RELATIVE,
  NO_REACT,
  deepSlice('game'),
  selfSlice('input'),
  deepSubfolders(
    'input',
    ['swipe', 'keyboard'],
    'Import input submodules through their swipe/keyboard barrel.',
  ),
  denyTargets({
    allowed: ['game', 'input'],
    message: 'src/input may only import src/game and its own internals.',
  }),
];
const INPUT_PROD = [...INPUT_BASE, NO_TESTING];
const INPUT_SUB_GLOBS = [
  'src/input/swipe/**/*.{ts,tsx}',
  'src/input/keyboard/**/*.{ts,tsx}',
];
const INPUT_SUB_TEST_GLOBS = [
  'src/input/swipe/**/*.test.{ts,tsx}',
  'src/input/keyboard/**/*.test.{ts,tsx}',
];
const INPUT_RULES = [
  fromSubmoduleSpec(
    {
      files: INPUT_SUB_GLOBS,
      deny: ['swipe', 'keyboard', 'inputController', 'index'],
      msg: 'Input submodules cannot import siblings or inputController.',
    },
    {
      base: INPUT_PROD,
      noParent: { regex: SHORT_PARENT_REGEX, message: 'No parent barrels.' },
    },
  ),
  rule({
    files: ['src/input/**/*.{ts,tsx}'],
    ignores: [
      TEST_GLOB,
      'src/input/inputController.ts',
      ...INPUT_SUB_GLOBS,
      'src/input/testing/**/*.{ts,tsx}',
    ],
    patterns: INPUT_PROD,
    globalsRule: PURE_GLOBALS,
  }),
  rule({
    files: ['src/input/inputController.ts'],
    patterns: INPUT_PROD,
    globalsRule: ['error', 'document'],
  }),
  rule({
    files: INPUT_SUB_TEST_GLOBS,
    patterns: INPUT_BASE,
    globalsRule: PURE_GLOBALS,
  }),
  rule({
    files: ['src/input/**/*.test.{ts,tsx}', 'src/input/testing/**/*.{ts,tsx}'],
    ignores: INPUT_SUB_TEST_GLOBS,
    patterns: INPUT_BASE,
  }),
];

const STORAGE_SHARED = [
  DEEP_RELATIVE,
  NO_REACT,
  deepSlice('game'),
  deepSubfolders(
    'storage',
    ['db', 'gameState', 'leaderboard', 'commands', 'queries'],
    'Import storage submodules through their folder barrel.',
  ),
  {
    regex: '^(?:\\.{1,2}/)(?:indexedDb|localStorage|memory)/',
    message: 'Import DB engines via their indexedDb/localStorage/memory dir.',
  },
  {
    regex: '^(?:\\.{1,2}/)handlers/',
    message: 'Import CQRS handlers through their handlers barrel.',
  },
  denyTargets({
    allowed: ['game', 'storage'],
    message: 'src/storage may only import src/game and its own internals.',
  }),
];
const STORAGE_HANDLER_BASE = [...STORAGE_SHARED, NO_FAKE_IDB, NO_TESTING];
const STORAGE_PROD = [...STORAGE_HANDLER_BASE, selfSlice('storage')];
const STORAGE_TEST = [
  ...STORAGE_SHARED,
  selfSlice(
    'storage',
    'db|gameState|leaderboard|types|testing/(?:testData|testUtils)',
  ),
];
const STORAGE_DB_ENGINES = [
  'src/storage/db/indexedDb/**/*.{ts,tsx}',
  'src/storage/db/localStorage/**/*.{ts,tsx}',
  'src/storage/db/memory/**/*.{ts,tsx}',
];
const STORAGE_DB_DENY = [
  'gameState',
  'leaderboard',
  'commands',
  'queries',
  'gameStorage',
  'index',
];
const STORAGE_SUB_TESTS = [
  'src/storage/db/**/*.test.{ts,tsx}',
  'src/storage/gameState/**/*.test.{ts,tsx}',
  'src/storage/leaderboard/**/*.test.{ts,tsx}',
  'src/storage/commands/**/*.test.{ts,tsx}',
  'src/storage/queries/**/*.test.{ts,tsx}',
];
const STORAGE_SUBMODULES = [
  {
    files: STORAGE_DB_ENGINES,
    deny: ['indexedDb', 'localStorage', 'memory', 'fallbackDatabase', 'index'],
    msg: 'Database engines cannot import sibling engines or fallback.',
  },
  {
    files: ['src/storage/db/**/*.{ts,tsx}'],
    ignores: [
      TEST_GLOB,
      'src/storage/db/fallbackDatabase.ts',
      ...STORAGE_DB_ENGINES,
    ],
    deny: STORAGE_DB_DENY,
    msg: 'src/storage/db cannot import upper storage layers.',
  },
  {
    files: ['src/storage/db/fallbackDatabase.ts'],
    ignores: null,
    deny: STORAGE_DB_DENY,
    msg: 'src/storage/db cannot import upper storage layers.',
    globalsRule: STORAGE_COORDINATOR_GLOBALS,
  },
  {
    files: ['src/storage/gameState/**/*.{ts,tsx}'],
    deny: ['leaderboard', 'commands', 'queries', 'gameStorage', 'index'],
    msg: 'src/storage/gameState cannot import upper layers.',
  },
  {
    files: ['src/storage/leaderboard/**/*.{ts,tsx}'],
    deny: ['gameState', 'commands', 'queries', 'gameStorage', 'index'],
    msg: 'src/storage/leaderboard cannot import upper layers.',
  },
  {
    files: ['src/storage/commands/handlers/**/*.{ts,tsx}'],
    base: STORAGE_HANDLER_BASE,
    allowSelf: selfSlice('storage', 'db|gameState|leaderboard|guards'),
    deny: ['commandBus', 'createStorageCommandBus', 'index'],
    msg: 'Command handlers cannot import the command bus.',
  },
  {
    files: ['src/storage/commands/**/*.{ts,tsx}'],
    ignores: [TEST_GLOB, 'src/storage/commands/handlers/**/*.{ts,tsx}'],
    deny: ['queries', 'gameStorage', 'index'],
    msg: 'CQRS commands cannot import queries or gameStorage.',
  },
  {
    files: ['src/storage/queries/handlers/**/*.{ts,tsx}'],
    base: STORAGE_HANDLER_BASE,
    allowSelf: selfSlice('storage', 'gameState|leaderboard|types'),
    deny: ['queryBus', 'createStorageQueryBus', 'index'],
    msg: 'Query handlers cannot import the query bus.',
  },
  {
    files: ['src/storage/queries/**/*.{ts,tsx}'],
    ignores: [TEST_GLOB, 'src/storage/queries/handlers/**/*.{ts,tsx}'],
    deny: ['commands', 'db', 'gameStorage', 'index'],
    msg: 'CQRS queries are read-only and cannot import commands or db.',
  },
];
const STORAGE_RULES = [
  ...STORAGE_SUBMODULES.map((spec) =>
    fromSubmoduleSpec(spec, {
      base: STORAGE_PROD,
      noParent: {
        regex: SHORT_PARENT_REGEX,
        message: 'Storage submodules cannot import parent barrels.',
      },
    }),
  ),
  rule({
    files: ['src/storage/**/*.{ts,tsx}'],
    ignores: [
      TEST_GLOB,
      'src/storage/db/**/*.{ts,tsx}',
      'src/storage/gameState/**/*.{ts,tsx}',
      'src/storage/leaderboard/**/*.{ts,tsx}',
      'src/storage/commands/**/*.{ts,tsx}',
      'src/storage/queries/**/*.{ts,tsx}',
      'src/storage/testing/**/*.{ts,tsx}',
    ],
    patterns: STORAGE_PROD,
    globalsRule: PURE_GLOBALS,
  }),
  rule({
    files: STORAGE_SUB_TESTS,
    patterns: STORAGE_TEST,
    globalsRule: PURE_GLOBALS,
  }),
  rule({
    files: [
      'src/storage/**/*.test.{ts,tsx}',
      'src/storage/testing/**/*.{ts,tsx}',
    ],
    ignores: STORAGE_SUB_TESTS,
    patterns: STORAGE_TEST,
  }),
];

const UI_SUB_DEEP = {
  regex:
    '^(?:\\.{1,2}/|src/ui/)' +
    '(?:components/[^/]+/|(?!(?:components|testing)/)[^/]+/)',
  message: 'Import UI submodules through their folder barrel.',
};
const UI_FORBIDDEN_MSG =
  'src/ui may only import src/game, src/domIds, and its own internals ' +
  '(zero src/storage or sibling slice imports).';
const UI_FORBIDDEN_ROOT = denyTargets({
  allowed: ['game', 'ui', 'domIds'],
  message: UI_FORBIDDEN_MSG,
});
const UI_FORBIDDEN_NESTED = denyTargets({
  allowed: ['game', 'ui', 'domIds'],
  prefix: 'src/',
  message: UI_FORBIDDEN_MSG,
});
const UI_COMMON = [DEEP_RELATIVE, deepSlice('game'), UI_SUB_DEEP];
const UI_ROOT_PROD = [
  ...UI_COMMON,
  UI_FORBIDDEN_ROOT,
  NO_TESTING,
  selfSlice('ui'),
];
const UI_COMP_BASE = [...UI_COMMON, UI_FORBIDDEN_NESTED, NO_TESTING];
const UI_SCREEN_SELF = selfSlice('ui', 'context|state|utils|types');
const UI_SHELL_SELF = selfSlice('ui', 'state|utils|types');
const UI_TEST_SELF = selfSlice(
  'ui',
  'context|state|utils|types|testing/(?:recordingCallbacks|testData|testUtils)',
);
const UI_TEST = [...UI_COMMON, UI_FORBIDDEN_ROOT, UI_TEST_SELF];
const UI_COMP_TEST = [...UI_COMMON, UI_FORBIDDEN_NESTED, UI_TEST_SELF];
const UI_NO_PARENT = {
  regex: SHORT_PARENT_REGEX,
  message: 'UI submodules cannot import parent barrels.',
};
const UI_COMPONENT_SUBDIR_GLOB = 'src/ui/components/*/**/*.{ts,tsx}';
const UI_SHELL_GLOB = 'src/ui/components/shell/**/*.{ts,tsx}';
const UI_SCREEN_GLOBS = UI_SCREEN_COMPONENTS.map(
  (name) => `src/ui/components/${name}/**/*.{ts,tsx}`,
);
const UI_SHELL_SIBLING_ALLOWLIST = {
  regex: `^(?!\\.\\./(?:${UI_SCREEN_COMPONENTS.join('|')})$)(?:\\./)*\\.\\.(?:/|$)`,
  message: 'GameUiShell may only import screen component barrels.',
};
const UI_UTILS_CROSS = denyUiSubmodules(
  ['components', 'context', 'state', 'gameUi', 'index'],
  'src/ui/utils cannot import UI components, context, or state.',
);
const UI_STATE_CROSS = denyUiSubmodules(
  ['components', 'context', 'utils', 'gameUi', 'index'],
  'src/ui/state cannot import UI components, context, or utils.',
);
const UI_CONTEXT_CROSS = denyUiSubmodules(
  ['components', 'state', 'utils', 'gameUi', 'index'],
  'src/ui/context cannot import UI components, state, or utils.',
);
const UI_PURE_SUBMODULES = [
  {
    dir: 'utils',
    frameworkRule: NO_REACT,
    crossRule: UI_UTILS_CROSS,
    pureTests: true,
  },
  {
    dir: 'state',
    frameworkRule: NO_REACT_IN_STATE,
    crossRule: UI_STATE_CROSS,
    pureTests: true,
  },
  {
    dir: 'context',
    frameworkRule: NO_REACT_DOM_OR_REDUX,
    testFrameworkRule: NO_REDUX,
    crossRule: UI_CONTEXT_CROSS,
    pureTests: false,
  },
];
const UI_RULES = [
  ...UI_PURE_SUBMODULES.flatMap(
    ({ dir, frameworkRule, testFrameworkRule, crossRule, pureTests }) => [
      rule({
        files: [`src/ui/${dir}/**/*.{ts,tsx}`],
        ignores: [TEST_GLOB],
        patterns: [
          ...UI_ROOT_PROD,
          frameworkRule,
          NO_DOM_IDS,
          crossRule,
          UI_NO_PARENT,
        ],
        globalsRule: PURE_GLOBALS,
      }),
      rule({
        files: [`src/ui/${dir}/**/*.test.{ts,tsx}`],
        patterns: [
          ...UI_TEST,
          testFrameworkRule ?? frameworkRule,
          NO_DOM_IDS,
          crossRule,
          UI_NO_PARENT,
          NO_UI_HARNESS,
        ],
        globalsRule: pureTests ? PURE_GLOBALS : undefined,
      }),
    ],
  ),
  rule({
    files: [UI_COMPONENT_SUBDIR_GLOB],
    ignores: [TEST_GLOB, ...UI_SCREEN_GLOBS, UI_SHELL_GLOB],
    patterns: [
      ...UI_COMP_BASE,
      selfSlice('ui'),
      NO_REDUX,
      NO_DOM_IDS,
      {
        regex: '^(?:\\./)*\\.\\.(?:/|$)',
        message: 'Leaf UI components cannot import sibling components.',
      },
    ],
    globalsRule: PURE_GLOBALS,
  }),
  rule({
    files: UI_SCREEN_GLOBS,
    ignores: [TEST_GLOB],
    patterns: [
      ...UI_COMP_BASE,
      UI_SCREEN_SELF,
      denySiblings(
        [...UI_SCREEN_COMPONENTS, 'shell', 'index'],
        'UI screens cannot import sibling screens or shell.',
      ),
      UI_NO_PARENT,
    ],
    globalsRule: PURE_GLOBALS,
  }),
  rule({
    files: [UI_SHELL_GLOB],
    ignores: [TEST_GLOB],
    patterns: [
      ...UI_COMP_BASE,
      UI_SHELL_SELF,
      UI_SHELL_SIBLING_ALLOWLIST,
      UI_NO_PARENT,
    ],
    globalsRule: PURE_GLOBALS,
  }),
  rule({
    files: ['src/ui/components/index.ts'],
    patterns: [...UI_COMP_BASE, selfSlice('ui'), UI_NO_PARENT],
    globalsRule: PURE_GLOBALS,
  }),
  rule({
    files: ['src/ui/**/*.{ts,tsx}'],
    ignores: [
      TEST_GLOB,
      ...UI_PURE_SUBMODULES.map(({ dir }) => `src/ui/${dir}/**/*.{ts,tsx}`),
      'src/ui/components/index.ts',
      UI_COMPONENT_SUBDIR_GLOB,
      'src/ui/testing/**/*.{ts,tsx}',
    ],
    patterns: UI_ROOT_PROD,
    globalsRule: PURE_GLOBALS,
  }),
  rule({
    files: ['src/ui/components/**/*.test.{ts,tsx}'],
    patterns: UI_COMP_TEST,
  }),
  rule({
    files: ['src/ui/**/*.test.{ts,tsx}', 'src/ui/testing/**/*.{ts,tsx}'],
    ignores: [
      'src/ui/components/**/*.test.{ts,tsx}',
      ...UI_PURE_SUBMODULES.map(
        ({ dir }) => `src/ui/${dir}/**/*.test.{ts,tsx}`,
      ),
      'src/ui/testing/recordingCallbacks.{ts,tsx}',
      'src/ui/testing/testData.{ts,tsx}',
    ],
    patterns: UI_TEST,
  }),
  rule({
    files: [
      'src/ui/testing/recordingCallbacks.{ts,tsx}',
      'src/ui/testing/testData.{ts,tsx}',
    ],
    patterns: [
      ...UI_TEST,
      NO_REACT,
      NO_DOM_IDS,
      UI_NO_PARENT,
      NO_UI_HARNESS,
      denyUiSubmodules(
        ['components', 'context', 'state', 'gameUi', 'index'],
        'Pure UI test helpers cannot import UI components, context, or state.',
      ),
      { regex: '^\\./testUtils' + EXT_SUFFIX, message: NO_UI_HARNESS.message },
    ],
    globalsRule: PURE_GLOBALS,
  }),
];

// ---------------------------------------------------------------------------
// L2: Application Orchestration (`src/app/`)
// ---------------------------------------------------------------------------
const APP_ALLOWED = [
  'game',
  'tutorial',
  'renderer',
  'input',
  'storage',
  'audio',
  'ui',
  'app',
];
const APP_BASE = [
  DEEP_RELATIVE,
  NO_REACT,
  ...APP_ALLOWED.filter((slice) => slice !== 'app').map((slice) =>
    deepSlice(slice),
  ),
  selfSlice('app'),
  denyTargets({
    allowed: APP_ALLOWED,
    message: 'src/app cannot import dev, pwa, main, domIds, or styles.',
  }),
];
const APP_PROD = [...APP_BASE, NO_TESTING];
const APP_RULES = [
  rule({
    files: ['src/app/tutorialController.ts'],
    patterns: [
      ...APP_PROD,
      {
        regex: '^(?:\\.{1,2}/|src/)storage' + EXT_SUFFIX,
        message:
          'tutorialController must stay storage-blind without src/storage.',
      },
      {
        regex:
          '^\\.(?:/(?:(?:playSession|gameApp|index)' + EXT_SUFFIX + ')?)?$',
        message: 'tutorialController cannot import storage-backed app modules.',
      },
    ],
    globalsRule: PURE_GLOBALS,
  }),
  rule({
    files: ['src/app/moveSound.ts'],
    patterns: [
      ...APP_PROD,
      denyTargets({
        allowed: ['game', 'audio'],
        message: 'moveSound must depend only on src/game and src/audio.',
      }),
      {
        regex: '^\\.(?:/|$)',
        message: 'moveSound cannot import sibling app modules.',
      },
    ],
    globalsRule: PURE_GLOBALS,
  }),
  rule({
    files: ['src/app/**/*.{ts,tsx}'],
    ignores: [
      TEST_GLOB,
      'src/app/tutorialController.ts',
      'src/app/moveSound.ts',
      'src/app/testing/**/*.{ts,tsx}',
    ],
    patterns: APP_PROD,
    globalsRule: PURE_GLOBALS,
  }),
  rule({
    files: ['src/app/**/*.test.{ts,tsx}', 'src/app/testing/**/*.{ts,tsx}'],
    patterns: APP_BASE,
    globalsRule: PURE_GLOBALS,
  }),
];

// ---------------------------------------------------------------------------
// Standalone Pure Slices (`src/audio/`, `src/pwa/`)
// ---------------------------------------------------------------------------
/** Builds production boundary entries for a standalone leaf slice. */
function standaloneProdRules({ slice, browserFiles, rootParent }) {
  const prod = [
    DEEP_RELATIVE,
    {
      regex: '^(?!\\.{1,2}/)',
      message: `src/${slice} production code may only import local modules.`,
    },
    selfSlice(slice),
    denyTargets({
      allowed: [slice],
      extra: ['testing'],
      message: `src/${slice} must stay pure with zero sibling slice imports.`,
    }),
    NO_TESTING,
  ];
  return [
    rule({
      files: [`src/${slice}/*.{ts,tsx}`],
      ignores: [TEST_GLOB, ...browserFiles],
      patterns: [...prod, rootParent],
      globalsRule: PURE_GLOBALS,
    }),
    ...(browserFiles.length > 0
      ? [rule({ files: browserFiles, patterns: [...prod, rootParent] })]
      : []),
    rule({
      files: [`src/${slice}/**/*.{ts,tsx}`],
      ignores: [
        `src/${slice}/*.{ts,tsx}`,
        TEST_GLOB,
        `src/${slice}/testing/**/*.{ts,tsx}`,
      ],
      patterns: prod,
      globalsRule: PURE_GLOBALS,
    }),
  ];
}

/** Builds test boundary entries for a standalone leaf slice. */
function standaloneTestRules({ slice, browserTestFiles, rootParent }) {
  const test = [
    DEEP_RELATIVE,
    {
      regex: '^(?!\\.{1,2}/|bun:test$)',
      message: `src/${slice} tests may only import bun:test and local modules.`,
    },
    selfSlice(slice),
    denyTargets({
      allowed: [slice],
      message: `src/${slice} tests must stay pure with zero sibling imports.`,
    }),
    denyExternalTesting(slice),
  ];
  return [
    rule({
      files: [`src/${slice}/*.test.{ts,tsx}`],
      ignores: browserTestFiles,
      patterns: [...test, rootParent],
      globalsRule: PURE_GLOBALS,
    }),
    ...(browserTestFiles.length > 0
      ? [rule({ files: browserTestFiles, patterns: [...test, rootParent] })]
      : []),
    rule({
      files: [
        `src/${slice}/**/*.test.{ts,tsx}`,
        `src/${slice}/testing/**/*.{ts,tsx}`,
      ],
      ignores: [`src/${slice}/*.test.{ts,tsx}`],
      patterns: test,
      globalsRule: PURE_GLOBALS,
    }),
  ];
}

/** Generates prod and test rules for zero-dependency standalone slices. */
function standaloneSliceRules(options) {
  const { slice, browserFiles = [], browserTestFiles = [] } = options;
  const rootParent = {
    regex: '^\\.\\.(?:/|$)',
    message: `Root files in src/${slice} cannot import parent directories.`,
  };
  return [
    ...standaloneProdRules({ slice, browserFiles, rootParent }),
    ...standaloneTestRules({ slice, browserTestFiles, rootParent }),
  ];
}

// ---------------------------------------------------------------------------
// L3: Composition Root, Quarantined Dev Hooks, Scripts, & E2E
// ---------------------------------------------------------------------------
const DEV_BASE = [
  DEEP_RELATIVE,
  NO_REACT,
  ...ALL_SLICES.filter((slice) => slice !== 'dev' && slice !== 'pwa').map(
    (slice) => deepSlice(slice),
  ),
  {
    regex: '^(?:\\.{1,2}/|(?:\\.\\./)?src/)dev(?:/|$)',
    message: 'Use direct relative imports inside src/dev instead of /dev.',
  },
  denyTargets({
    allowed: ['game', 'renderer', 'storage', 'domIds', 'dev'],
    message:
      'src/dev may only import game, renderer, storage, domIds, and itself.',
  }),
];
const DEV_RULES = [
  rule({
    files: ['src/dev/**/*.{ts,tsx}'],
    ignores: [TEST_GLOB, 'src/dev/testing/**/*.{ts,tsx}'],
    patterns: [...DEV_BASE, NO_TESTING],
    globalsRule: PURE_GLOBALS,
  }),
  rule({
    files: ['src/dev/**/*.test.{ts,tsx}', 'src/dev/testing/**/*.{ts,tsx}'],
    patterns: [...DEV_BASE, denyExternalTesting('dev')],
  }),
];

/** Builds a deep-import ban for source-root files outside named slices. */
function rootDeepSlice(slice) {
  return deepSlice(slice, '(?:\\.{1,2}/|(?:\\.{1,2}/)?src/)');
}

const ALL_SLICE_GLOBS = ALL_SLICES.map((slice) => `src/${slice}/**/*.{ts,tsx}`);
const NON_DEV_DEEP = ALL_SLICES.filter((slice) => slice !== 'dev').map(
  rootDeepSlice,
);
const ALL_DEEP = ALL_SLICES.map(rootDeepSlice);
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
    patterns: [DEEP_RELATIVE, NO_REACT, ...ALL_DEEP, NO_TESTING],
  }),
  rule({
    files: ['vite.config.ts', 'scripts/**/*.{mjs,ts}'],
    patterns: [
      DEEP_RELATIVE,
      deepSlice('pwa', '(?:\\.{1,2}/|(?:\\.{1,2}/)?src/)'),
    ],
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
      ...NON_DEV_DEEP,
      NO_DEV_SLICE,
      NO_TESTING,
    ],
  }),
  rule({
    files: ['src/**/*.test.{ts,tsx}', 'src/**/testing/**/*.{ts,tsx}'],
    ignores: ALL_SLICE_GLOBS,
    patterns: [
      DEEP_RELATIVE,
      NO_REACT,
      ...NON_DEV_DEEP,
      NO_DEV_SLICE,
      NO_EXTERNAL_TESTING,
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
      'max-params': ['error', 3],
      'max-lines-per-function': [
        'error',
        { max: 40, skipBlankLines: true, skipComments: true },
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
  ...GAME_RULES,
  ...TUTORIAL_RULES,
  ...RENDERER_RULES,
  ...INPUT_RULES,
  ...STORAGE_RULES,
  ...UI_RULES,
  ...APP_RULES,
  ...standaloneSliceRules({
    slice: 'audio',
    browserFiles: ['src/audio/browserAudioAdapter.ts'],
    browserTestFiles: ['src/audio/browserAudioAdapter.test.ts'],
  }),
  ...standaloneSliceRules({ slice: 'pwa' }),
  ...DEV_RULES,
  ...ENTRY_AND_TOOLING_RULES,
  {
    files: ['**/*.{test,spec}.{mjs,ts,tsx}'],
    rules: { 'max-lines-per-function': 'off' },
  },
  eslintConfigPrettier,
]);
