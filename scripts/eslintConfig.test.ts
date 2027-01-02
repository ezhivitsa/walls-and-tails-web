/**
 * Architectural boundary, global-isolation, and threshold invariant tests for
 * the root `eslint.config.js` (`scripts/eslintConfig.test.ts`).
 *
 * Uses ESLint's programmatic API against a single shared instance to verify
 * 4-layer slice purity, cross-slice barrels, CQRS read/write isolation, UI
 * directionality and leaf guards, flat-config inheritance on overridden paths,
 * preserved global lint rules (`DEEP_RELATIVE`, `simple-import-sort`,
 * `react-hooks`, `complexity`, `max-depth`), and the `max-lines-per-function`
 * (80) and `max-params` (4) thresholds.
 */
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, it } from 'bun:test';
import { ESLint, type Linter } from 'eslint';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG_PATH = join(REPO_ROOT, 'eslint.config.js');
const WARMUP_TIMEOUT_MS = 15_000;
const FUNCTION_WRAPPER_LINES = 4;

type TestedRuleId =
  | 'complexity'
  | 'max-depth'
  | 'max-lines-per-function'
  | 'max-params'
  | 'no-restricted-globals'
  | 'no-restricted-imports'
  | 'prefer-rest-params'
  | 'react-hooks/rules-of-hooks'
  | 'simple-import-sort/imports';

const eslint = new ESLint({
  cwd: REPO_ROOT,
  overrideConfigFile: CONFIG_PATH,
});

/** Formats lint messages into compact `ruleId (sev N): message` strings. */
function formatMessages(messages: readonly Linter.LintMessage[]): string {
  const formatted = messages.map(
    (item) =>
      `${item.ruleId ?? 'null'} (sev ${item.severity}): ${item.message}`,
  );
  return JSON.stringify(formatted);
}

/**
 * Lints a virtual snippet as if it lived at `relativePath`, failing loudly on
 * missing results, ignored files, or fatal/null-ruleId parse diagnostics.
 */
async function lintVirtual(
  relativePath: string,
  code: string,
): Promise<readonly Linter.LintMessage[]> {
  const results = await eslint.lintText(code, {
    filePath: join(REPO_ROOT, relativePath),
    warnIgnored: true,
  });
  if (results.length !== 1 || !results[0]) {
    throw new Error(
      `Expected 1 ESLint result for ${relativePath}, got ${results.length}.`,
    );
  }
  const { messages } = results[0];
  const unlinted = messages.filter(
    (item) => item.fatal === true || item.ruleId === null,
  );
  if (unlinted.length > 0) {
    throw new Error(
      `ESLint failed to lint ${relativePath}: ${formatMessages(unlinted)}`,
    );
  }
  return messages;
}

/** Filters lint messages down to a single exact ESLint rule ID. */
function messagesForRule(
  messages: readonly Linter.LintMessage[],
  ruleId: TestedRuleId,
): readonly Linter.LintMessage[] {
  return messages.filter((message) => message.ruleId === ruleId);
}

/**
 * Asserts that linting `relativePath` reports at least one severity-2 error
 * for `ruleId` (optionally containing `messageSubstring`), throwing with full
 * diagnostic context on failure.
 */
async function expectRuleError(
  relativePath: string,
  code: string,
  ruleId: TestedRuleId,
  messageSubstring?: string,
): Promise<void> {
  const messages = await lintVirtual(relativePath, code);
  const errors = messagesForRule(messages, ruleId)
    .filter((item) => item.severity === 2)
    .map((item) => item.message);
  if (errors.length === 0) {
    throw new Error(
      `Expected severity-2 ${ruleId} on ${relativePath}, got: ` +
        formatMessages(messages),
    );
  }
  if (
    messageSubstring !== undefined &&
    !errors.some((text) => text.includes(messageSubstring))
  ) {
    throw new Error(
      `Expected ${ruleId} on ${relativePath} to contain ` +
        `${JSON.stringify(messageSubstring)}, got: ${JSON.stringify(errors)}`,
    );
  }
}

/**
 * Asserts that linting `relativePath` emits zero messages for `ruleId`,
 * throwing with full diagnostic context on unexpected violations.
 */
async function expectRuleClean(
  relativePath: string,
  code: string,
  ruleId: TestedRuleId,
): Promise<void> {
  const messages = await lintVirtual(relativePath, code);
  const matched = messagesForRule(messages, ruleId);
  if (matched.length > 0) {
    throw new Error(
      `Expected zero ${ruleId} diagnostics on ${relativePath}, got: ` +
        formatMessages(matched),
    );
  }
}

/**
 * Generates an exported function spanning `totalLines` counted non-blank lines
 * (including its 4 wrapper lines), optionally inserting skipped blank and
 * comment lines and omitting TS return annotations for `.mjs` files.
 */
function buildSizedFunctionSource(
  totalLines: number,
  includeBlanksAndComments = false,
  useTsTypes = true,
): string {
  if (totalLines < FUNCTION_WRAPPER_LINES) {
    throw new RangeError(
      `totalLines must be >= ${FUNCTION_WRAPPER_LINES}, got ${totalLines}.`,
    );
  }
  const statements = Array.from(
    { length: totalLines - FUNCTION_WRAPPER_LINES },
    (_, index) => `  total += ${index + 1};`,
  );
  const header = useTsTypes
    ? 'export function computeSum(): number {'
    : 'export function computeSum() {';
  const extras = includeBlanksAndComments
    ? ['', '  // Comment lines are ignored by max-lines-per-function.']
    : [];
  return [
    header,
    '  let total = 0;',
    ...extras,
    ...statements,
    '  return total;',
    '}',
    '',
  ].join('\n');
}

const DEV_IMPORT_SNIPPET =
  "import { APP_TEST_EVENT } from 'src/dev';\nexport const ev = APP_TEST_EVENT;\n";

const DEV_BLOCKED_PATHS = [
  'src/game/types.ts',
  'src/tutorial/stepMachine.ts',
  'src/i18n/catalog.ts',
  'src/i18n/locales/en.ts',
  'src/renderer/boardRenderer.ts',
  'src/renderer/animationDriver.ts',
  'src/input/inputController.ts',
  'src/storage/gameStorage.ts',
  'src/storage/db/fallbackDatabase.ts',
  'src/storage/queries/handlers/getSavedGameHandler.ts',
  'src/storage/commands/handlers/startNewRunHandler.ts',
  'src/audio/browserAudioAdapter.ts',
  'src/analytics/config.ts',
  'src/analytics/browserGtagAdapter.ts',
  'src/pwa/serviceWorkerSource.ts',
  'src/ui/gameUi.tsx',
  'src/ui/components/shared.tsx',
  'src/ui/hooks/useFoo.ts',
  'src/app/gameApp.ts',
  'src/app/tutorialController.ts',
  'src/app/moveSound.ts',
  'src/domIds.ts',
];

describe('eslint.config.js architectural invariants', () => {
  beforeAll(async () => {
    await lintVirtual('src/game/types.ts', 'export const warmup = 1;\n');
  }, WARMUP_TIMEOUT_MS);

  it('enforces GAME_PURE_GLOBALS and slice purity on src/game/ and src/tutorial/', async () => {
    await expectRuleError(
      'src/game/engine/engine.ts',
      'export const now = Date.now();\n',
      'no-restricted-globals',
    );
    await expectRuleError(
      'src/game/engine/engine.ts',
      'export const hasWin = Boolean(window);\n',
      'no-restricted-globals',
    );
    await expectRuleError(
      'src/game/engine/engine.ts',
      "import { createBoardCanvas } from 'src/renderer';\nexport const fn = createBoardCanvas;\n",
      'no-restricted-imports',
    );
    await expectRuleClean(
      'src/tutorial/stepMachine.ts',
      "import { Direction } from 'src/game';\nexport const d = Direction;\n",
      'no-restricted-imports',
    );
    await expectRuleError(
      'src/tutorial/stepMachine.ts',
      "import { Direction } from 'src/game/types';\nexport const d = Direction;\n",
      'no-restricted-imports',
      'src/game barrel',
    );
    await expectRuleError(
      'src/tutorial/stepMachine.ts',
      'export const hasWin = Boolean(window);\n',
      'no-restricted-globals',
    );
  });

  it('enforces src/i18n/ internal purity, globals, root-parent, and circular-import guards', async () => {
    await expectRuleClean(
      'src/i18n/locales/en.ts',
      "import { StepPhase } from 'src/game';\nimport { selectPluralForm } from '../plural';\nexport const pair = [StepPhase, selectPluralForm];\n",
      'no-restricted-imports',
    );
    await expectRuleClean(
      'src/i18n/plural.ts',
      "import { StepPhase } from '../game';\nimport { Locale } from './types';\nexport const pair = [StepPhase, Locale];\n",
      'no-restricted-imports',
    );
    await expectRuleError(
      'src/i18n/locales/en.ts',
      "import { StepPhase } from 'src/game/types';\nexport const p = StepPhase;\n",
      'no-restricted-imports',
      'src/game barrel',
    );
    await expectRuleError(
      'src/i18n/locales/en.ts',
      "import { getMessages } from '../catalog';\nexport const fn = getMessages;\n",
      'no-restricted-imports',
      'circular dependencies',
    );
    await expectRuleError(
      'src/i18n/locales/en.ts',
      "import { getMessages } from '..';\nexport const fn = getMessages;\n",
      'no-restricted-imports',
      'circular dependencies',
    );
    await expectRuleError(
      'src/i18n/locales/en.ts',
      "import { getMessages } from '../index';\nexport const fn = getMessages;\n",
      'no-restricted-imports',
      'circular dependencies',
    );
    await expectRuleError(
      'src/i18n/locales/en.ts',
      "import { getMessages } from 'src/i18n';\nexport const fn = getMessages;\n",
      'no-restricted-imports',
      'circular dependencies',
    );
    await expectRuleError(
      'src/i18n/plural.ts',
      "import { getMessages } from './index';\nexport const fn = getMessages;\n",
      'no-restricted-imports',
      'src/i18n barrel',
    );
    await expectRuleError(
      'src/i18n/plural.ts',
      "import { getMessages } from './';\nexport const fn = getMessages;\n",
      'no-restricted-imports',
      'src/i18n barrel',
    );
    await expectRuleError(
      'src/i18n/plural.ts',
      "import { FOO } from '../constants';\nexport const c = FOO;\n",
      'no-restricted-imports',
      'parent directories',
    );
    await expectRuleError(
      'src/i18n/plural.ts',
      "import { createGameStorage } from 'src/storage';\nexport const fn = createGameStorage;\n",
      'no-restricted-imports',
    );
    await expectRuleError(
      'src/i18n/plural.ts',
      "import { TutorialBoardId } from 'src/tutorial';\nexport const id = TutorialBoardId;\n",
      'no-restricted-imports',
    );
    await expectRuleError(
      'src/i18n/plural.ts',
      "import { createElement } from 'react';\nexport const el = createElement;\n",
      'no-restricted-imports',
    );
    await expectRuleClean(
      'src/i18n/plural.ts',
      "export const pr = new Intl.PluralRules('ru-RU');\nexport const tags = Intl.getCanonicalLocales('ru-RU');\n",
      'no-restricted-globals',
    );
    await expectRuleError(
      'src/i18n/localeResolution.ts',
      'export const val = localStorage.getItem("k");\n',
      'no-restricted-globals',
    );
    await expectRuleError(
      'src/i18n/localeResolution.ts',
      'export const val = globalThis.localStorage.getItem("k");\n',
      'no-restricted-globals',
    );
    await expectRuleError(
      'src/i18n/localeResolution.ts',
      'export const langs = navigator.languages;\n',
      'no-restricted-globals',
    );
    await expectRuleError(
      'src/i18n/localeResolution.ts',
      'export const langs = self.navigator.languages;\n',
      'no-restricted-globals',
    );
    await expectRuleError(
      'src/i18n/localeResolution.test.ts',
      'export const val = globalThis.localStorage.getItem("k");\n',
      'no-restricted-globals',
    );
    await expectRuleError(
      'src/app/tutorialController.ts',
      "import { getMessages } from '../i18n';\nexport const fn = getMessages;\n",
      'no-restricted-imports',
      'language-agnostic',
    );
  });

  const i18nBarrelImport =
    "import { Locale } from 'src/i18n';\nexport const l = Locale;\n";
  const i18nDeepImport =
    "import { EN_MESSAGES } from 'src/i18n/locales/en';\nexport const m = EN_MESSAGES;\n";

  for (const blockedConsumer of [
    'src/game/types.ts',
    'src/tutorial/stepMachine.ts',
    'src/renderer/boardRenderer.ts',
    'src/input/inputController.ts',
    'src/audio/webAudioSoundPlayer.ts',
    'src/pwa/serviceWorkerSource.ts',
    'src/dev/appTestHook.ts',
    'src/app/moveSound.ts',
    'src/app/tutorialController.ts',
  ]) {
    it(`blocks src/i18n imports in ${blockedConsumer}`, async () => {
      await expectRuleError(
        blockedConsumer,
        i18nBarrelImport,
        'no-restricted-imports',
      );
    });
  }

  for (const allowedConsumer of [
    'src/storage/gameStorage.ts',
    'src/storage/preferences/preferencesValidator.ts',
    'src/ui/utils/formatDate.ts',
    'src/ui/utils/boardHint.ts',
    'src/ui/utils/tutorialCopy.ts',
    'src/ui/state/uiSlice.ts',
    'src/ui/components/menu/mainMenu.tsx',
    'src/ui/components/settings/settingsScreen.tsx',
    'src/ui/components/button/sketchButton.tsx',
    'src/ui/components/menu/mainMenu.test.tsx',
    'src/app/gameApp.ts',
    'src/app/gameApp.test.ts',
    'src/main.ts',
    'e2e/uiScreens.spec.ts',
  ]) {
    it(`allows src/i18n barrel and blocks deep internals in ${allowedConsumer}`, async () => {
      await expectRuleClean(
        allowedConsumer,
        i18nBarrelImport,
        'no-restricted-imports',
      );
      await expectRuleError(
        allowedConsumer,
        i18nDeepImport,
        'no-restricted-imports',
        'src/i18n barrel',
      );
    });
  }

  const allowedStorageI18n =
    "import { assertSupportedLocale, Locale, parseLocale } from 'src/i18n';\n" +
    'export const items = [assertSupportedLocale, Locale, parseLocale];\n';
  const blockedStorageCatalog =
    "import { getMessages } from 'src/i18n';\nexport const fn = getMessages;\n";
  const blockedStorageResolve =
    "import { resolveInitialLocale } from 'src/i18n';\nexport const fn = resolveInitialLocale;\n";

  for (const storageFile of [
    'src/storage/preferences/preferencesValidator.ts',
    'src/storage/queries/handlers/getLocaleHandler.ts',
    'src/storage/commands/handlers/setLocaleHandler.ts',
  ]) {
    it(`narrows src/i18n imports to canonical locale types/guards in ${storageFile}`, async () => {
      await expectRuleClean(
        storageFile,
        allowedStorageI18n,
        'no-restricted-imports',
      );
      await expectRuleError(
        storageFile,
        blockedStorageCatalog,
        'no-restricted-imports',
        'canonical locale types and guards',
      );
      await expectRuleError(
        storageFile,
        blockedStorageResolve,
        'no-restricted-imports',
        'canonical locale types and guards',
      );
    });
  }

  it('blocks bare and qualified storage globals in browserAudioAdapter while keeping DOM/audio globals', async () => {
    await expectRuleClean(
      'src/audio/browserAudioAdapter.ts',
      'export const refs = [window, document, navigator, AudioContext];\n',
      'no-restricted-globals',
    );
    await expectRuleError(
      'src/audio/browserAudioAdapter.ts',
      'export const val = localStorage.getItem("k");\n',
      'no-restricted-globals',
    );
    await expectRuleError(
      'src/audio/browserAudioAdapter.ts',
      'export const val = window.localStorage.getItem("k");\n',
      'no-restricted-globals',
    );
    await expectRuleError(
      'src/audio/browserAudioAdapter.ts',
      'export const idb = indexedDB;\n',
      'no-restricted-globals',
    );
    await expectRuleError(
      'src/audio/browserAudioAdapter.ts',
      'export const idb = globalThis.indexedDB;\n',
      'no-restricted-globals',
    );
    await expectRuleError(
      'src/audio/browserAudioAdapter.ts',
      'export const val = sessionStorage.getItem("k");\n',
      'no-restricted-globals',
    );
    await expectRuleError(
      'src/audio/browserAudioAdapter.ts',
      'export const val = self.sessionStorage.getItem("k");\n',
      'no-restricted-globals',
    );
  });

  it('blocks bare and qualified storage globals in browserGtagAdapter while enforcing PURE_GLOBALS on pure analytics modules', async () => {
    await expectRuleClean(
      'src/analytics/browserGtagAdapter.ts',
      'export const refs = [window, document];\n',
      'no-restricted-globals',
    );
    await expectRuleError(
      'src/analytics/browserGtagAdapter.ts',
      'export const val = localStorage.getItem("k");\n',
      'no-restricted-globals',
    );
    await expectRuleError(
      'src/analytics/browserGtagAdapter.ts',
      'export const val = window.localStorage.getItem("k");\n',
      'no-restricted-globals',
    );
    await expectRuleError(
      'src/analytics/browserGtagAdapter.ts',
      'export const idb = indexedDB;\n',
      'no-restricted-globals',
    );
    await expectRuleError(
      'src/analytics/browserGtagAdapter.ts',
      'export const idb = globalThis.indexedDB;\n',
      'no-restricted-globals',
    );
    await expectRuleError(
      'src/analytics/browserGtagAdapter.ts',
      'export const val = sessionStorage.getItem("k");\n',
      'no-restricted-globals',
    );
    await expectRuleError(
      'src/analytics/browserGtagAdapter.ts',
      'export const val = self.sessionStorage.getItem("k");\n',
      'no-restricted-globals',
    );
    await expectRuleError(
      'src/analytics/config.ts',
      'export const hasWin = Boolean(window);\n',
      'no-restricted-globals',
    );
    await expectRuleError(
      'src/analytics/config.ts',
      'export const val = globalThis.localStorage.getItem("k");\n',
      'no-restricted-globals',
    );
    await expectRuleError(
      'src/analytics/config.ts',
      'export const idb = self.indexedDB;\n',
      'no-restricted-globals',
    );
    await expectRuleError(
      'src/analytics/config.test.ts',
      'export const hasDoc = Boolean(document);\n',
      'no-restricted-globals',
    );
    await expectRuleError(
      'src/analytics/config.test.ts',
      'export const hasDoc = Boolean(globalThis.document);\n',
      'no-restricted-globals',
    );
    await expectRuleClean(
      'src/analytics/browserGtagAdapter.test.ts',
      'export const hasDoc = Boolean(document);\n',
      'no-restricted-globals',
    );
    await expectRuleClean(
      'src/analytics/browserGtagAdapter.ts',
      'export function pushArgs(): unknown { return arguments; }\n',
      'prefer-rest-params',
    );
    await expectRuleError(
      'src/analytics/config.ts',
      'export function pushArgs(): unknown { return arguments; }\n',
      'prefer-rest-params',
    );
  });

  it('keeps PURE_GLOBALS on all constructor-injected DB engines and scopes STORAGE_COORDINATOR_GLOBALS', async () => {
    await expectRuleError(
      'src/storage/db/indexedDb/indexedDbDatabase.ts',
      'export const hasIdb = Boolean(indexedDB);\n',
      'no-restricted-globals',
    );
    await expectRuleError(
      'src/storage/db/localStorage/localStorageDatabase.ts',
      'export const val = localStorage.getItem("k");\n',
      'no-restricted-globals',
    );
    await expectRuleError(
      'src/storage/db/memory/memoryDatabase.ts',
      'export const hasIdb = Boolean(indexedDB);\n',
      'no-restricted-globals',
    );
    await expectRuleClean(
      'src/storage/db/fallbackDatabase.ts',
      'export const hasIdb = Boolean(indexedDB) && Boolean(localStorage);\n',
      'no-restricted-globals',
    );
    await expectRuleError(
      'src/storage/db/fallbackDatabase.ts',
      'export const hasDoc = Boolean(document);\n',
      'no-restricted-globals',
    );
  });

  it('enforces browser adapter and pure-vs-DOM test global boundaries', async () => {
    await expectRuleClean(
      'src/renderer/animationDriver.ts',
      'export const raf = window.requestAnimationFrame;\n',
      'no-restricted-globals',
    );
    await expectRuleClean(
      'src/renderer/viewport.ts',
      'export const w = window.innerWidth;\n',
      'no-restricted-globals',
    );
    await expectRuleError(
      'src/renderer/animation/animationTimeline.test.ts',
      'export const w = window.innerWidth;\n',
      'no-restricted-globals',
    );
    await expectRuleClean(
      'src/input/inputController.ts',
      'export const w = window.innerWidth;\n',
      'no-restricted-globals',
    );
    await expectRuleError(
      'src/input/inputController.ts',
      'export const body = document.body;\n',
      'no-restricted-globals',
    );
    await expectRuleError(
      'src/input/keyboard/keyboardMapper.test.ts',
      'export const w = window.innerWidth;\n',
      'no-restricted-globals',
    );
    await expectRuleError(
      'src/dev/boardTestHook.ts',
      'export const w = window.innerWidth;\n',
      'no-restricted-globals',
    );
    await expectRuleClean(
      'src/dev/boardTestHook.test.ts',
      'export const body = document.body;\n',
      'no-restricted-globals',
    );
  });

  for (const filePath of DEV_BLOCKED_PATHS) {
    it(`blocks src/dev imports via NO_DEV_SLICE in ${filePath}`, async () => {
      await expectRuleError(
        filePath,
        DEV_IMPORT_SNIPPET,
        'no-restricted-imports',
        'Only src/main.ts and E2E tests',
      );
    });
  }

  it('enforces NO_REACT outside src/ui and isolates pure UI submodules', async () => {
    const reactImport =
      "import { createElement } from 'react';\nexport const el = createElement;\n";
    await expectRuleError(
      'src/renderer/boardRenderer.ts',
      reactImport,
      'no-restricted-imports',
    );
    await expectRuleError(
      'src/app/gameApp.ts',
      reactImport,
      'no-restricted-imports',
    );
    await expectRuleError(
      'src/ui/utils/formatDate.ts',
      reactImport,
      'no-restricted-imports',
    );
    await expectRuleError(
      'src/ui/utils/formatDate.ts',
      "import { useUiCallbacks } from '../context';\nexport const cb = useUiCallbacks;\n",
      'no-restricted-imports',
      'src/ui/utils cannot import',
    );
    await expectRuleError(
      'src/ui/utils/formatDate.ts',
      "import { mountReactGameUi } from 'src/ui/gameUi';\nexport const m = mountReactGameUi;\n",
      'no-restricted-imports',
      'src/ui root or gameUi',
    );
    await expectRuleError(
      'src/ui/state/uiSlice.ts',
      reactImport,
      'no-restricted-imports',
    );
    await expectRuleError(
      'src/ui/state/uiSlice.ts',
      "import { useUiCallbacks } from '../context';\nexport const cb = useUiCallbacks;\n",
      'no-restricted-imports',
      'src/ui/state cannot import',
    );
    await expectRuleClean(
      'src/ui/context/uiCallbacksContext.tsx',
      reactImport,
      'no-restricted-imports',
    );
    await expectRuleError(
      'src/ui/context/uiCallbacksContext.tsx',
      "import { createRoot } from 'react-dom/client';\nexport const fn = createRoot;\n",
      'no-restricted-imports',
      'src/ui/context production code may only import core react APIs',
    );
    await expectRuleError(
      'src/ui/context/uiCallbacksContext.tsx',
      "import { createGameUiStore } from '../state';\nexport const s = createGameUiStore;\n",
      'no-restricted-imports',
      'src/ui/context cannot import',
    );
    await expectRuleError(
      'src/ui/utils/formatDate.test.ts',
      "import { GameUiShell } from '../components';\nexport const S = GameUiShell;\n",
      'no-restricted-imports',
      'src/ui/utils cannot import',
    );
    await expectRuleError(
      'src/ui/state/uiStore.test.ts',
      "import { mountReactGameUi } from 'src/ui';\nexport const m = mountReactGameUi;\n",
      'no-restricted-imports',
      'src/ui root or gameUi',
    );
  });

  it('isolates src/ui/hooks as pure React hooks and blocks hooks from utils, state, context, and pure UI test helpers', async () => {
    const hookPath = 'src/ui/hooks/useScreenFocus.ts';
    await expectRuleClean(
      hookPath,
      "import { useEffect } from 'react';\nexport const fn = useEffect;\n",
      'no-restricted-imports',
    );
    await expectRuleError(
      hookPath,
      "import { useSelector } from 'react-redux';\nexport const hook = useSelector;\n",
      'no-restricted-imports',
      'src/ui/hooks production code may only import core react APIs',
    );
    await expectRuleError(
      hookPath,
      "import { createRoot } from 'react-dom/client';\nexport const fn = createRoot;\n",
      'no-restricted-imports',
      'src/ui/hooks production code may only import core react APIs',
    );
    await expectRuleError(
      hookPath,
      "import { SETTINGS_SCREEN_ELEMENT_ID } from 'src/domIds';\nexport const id = SETTINGS_SCREEN_ELEMENT_ID;\n",
      'no-restricted-imports',
      'domIds',
    );
    await expectRuleError(
      hookPath,
      "import { selectBusy } from '../state';\nexport const sel = selectBusy;\n",
      'no-restricted-imports',
      'src/ui/hooks cannot import',
    );
    await expectRuleError(
      hookPath,
      "import { useUiCallbacks } from '../context';\nexport const cb = useUiCallbacks;\n",
      'no-restricted-imports',
      'src/ui/hooks cannot import',
    );
    await expectRuleError(
      hookPath,
      "import { SketchButton } from '../components/button';\nexport const B = SketchButton;\n",
      'no-restricted-imports',
      'src/ui/hooks cannot import',
    );
    await expectRuleError(
      hookPath,
      "import { mountReactGameUi } from 'src/ui/gameUi';\nexport const m = mountReactGameUi;\n",
      'no-restricted-imports',
      'src/ui root or gameUi',
    );
    await expectRuleError(
      'src/ui/utils/formatDate.ts',
      "import { useScreenFocus } from '../hooks';\nexport const fn = useScreenFocus;\n",
      'no-restricted-imports',
      'src/ui/utils cannot import',
    );
    await expectRuleError(
      'src/ui/state/uiSlice.ts',
      "import { useScreenFocus } from '../hooks';\nexport const fn = useScreenFocus;\n",
      'no-restricted-imports',
      'src/ui/state cannot import',
    );
    await expectRuleError(
      'src/ui/context/uiCallbacksContext.tsx',
      "import { useScreenFocus } from '../hooks';\nexport const fn = useScreenFocus;\n",
      'no-restricted-imports',
      'src/ui/context cannot import',
    );
    await expectRuleError(
      'src/ui/testing/recordingCallbacks.ts',
      "import { useScreenFocus } from '../hooks';\nexport const fn = useScreenFocus;\n",
      'no-restricted-imports',
      'Pure UI test helpers cannot import',
    );
  });

  it('isolates leaf UI components from Redux, domIds, state/context, screens, and gameUi while allowing local ./state', async () => {
    const leafPath = 'src/ui/components/button/sketchButton.tsx';
    await expectRuleError(
      leafPath,
      "import { useSelector } from 'react-redux';\nexport const hook = useSelector;\n",
      'no-restricted-imports',
      'Redux',
    );
    await expectRuleError(
      leafPath,
      "import { GAME_ROOT_ELEMENT_ID } from 'src/domIds';\nexport const id = GAME_ROOT_ELEMENT_ID;\n",
      'no-restricted-imports',
      'domIds',
    );
    await expectRuleError(
      leafPath,
      "import { selectBusy } from 'src/ui/state';\nexport const sel = selectBusy;\n",
      'no-restricted-imports',
      'UI state or context',
    );
    await expectRuleError(
      leafPath,
      "import { useUiCallbacks } from 'src/ui/context';\nexport const cb = useUiCallbacks;\n",
      'no-restricted-imports',
      'UI state or context',
    );
    await expectRuleError(
      leafPath,
      "import { GameUiShell } from '../shell';\nexport const S = GameUiShell;\n",
      'no-restricted-imports',
      'connected screen or shell',
    );
    await expectRuleError(
      leafPath,
      "import { GameUiShell } from '..';\nexport const S = GameUiShell;\n",
      'no-restricted-imports',
      'connected screen or shell',
    );
    await expectRuleError(
      leafPath,
      "import { mountReactGameUi } from 'src/ui/gameUi';\nexport const m = mountReactGameUi;\n",
      'no-restricted-imports',
      'src/ui root or gameUi',
    );
    await expectRuleClean(
      leafPath,
      "import { localState } from './state';\nexport const s = localState;\n",
      'no-restricted-imports',
    );
    await expectRuleClean(
      leafPath,
      "import { MenuIcon } from '../icons';\nexport const I = MenuIcon;\n",
      'no-restricted-imports',
    );

    const settingsControlsPath =
      'src/ui/components/settingsControls/settingsControls.tsx';
    await expectRuleError(
      settingsControlsPath,
      "import { useSelector } from 'react-redux';\nexport const hook = useSelector;\n",
      'no-restricted-imports',
      'Redux',
    );
    await expectRuleError(
      settingsControlsPath,
      "import { SETTINGS_SCREEN_ELEMENT_ID } from 'src/domIds';\nexport const id = SETTINGS_SCREEN_ELEMENT_ID;\n",
      'no-restricted-imports',
      'domIds',
    );
    await expectRuleClean(
      settingsControlsPath,
      "import { SketchButton } from '../button';\nexport const B = SketchButton;\n",
      'no-restricted-imports',
    );

    // ConfirmDialog is a connected screen component allowed Redux/domIds/state/context,
    // while leaf components cannot import it.
    const confirmDialogPath =
      'src/ui/components/confirmDialog/confirmDialog.tsx';
    await expectRuleClean(
      confirmDialogPath,
      [
        "import { useSelector } from 'react-redux';",
        "import { CONFIRM_RESET_ELEMENT_ID } from 'src/domIds';",
        "import { useUiCallbacks } from 'src/ui/context';",
        "import { selectConfirmResetVisible } from 'src/ui/state';",
        'export const items = [useSelector, CONFIRM_RESET_ELEMENT_ID, useUiCallbacks, selectConfirmResetVisible];',
        '',
      ].join('\n'),
      'no-restricted-imports',
    );
    await expectRuleError(
      leafPath,
      "import { ConfirmDialog } from '../confirmDialog';\nexport const D = ConfirmDialog;\n",
      'no-restricted-imports',
      'connected screen or shell',
    );
    await expectRuleError(
      leafPath,
      "import { ConfirmDialog } from 'src/ui/components/confirmDialog';\nexport const D = ConfirmDialog;\n",
      'no-restricted-imports',
      'connected screen or shell',
    );

    // ConsentDialog is a connected screen component allowed Redux/domIds/state/context
    // but blocked from importing src/analytics, while leaf components cannot import it.
    const consentDialogPath =
      'src/ui/components/consentDialog/consentDialog.tsx';
    await expectRuleClean(
      consentDialogPath,
      [
        "import { useSelector } from 'react-redux';",
        "import { ANALYTICS_CONSENT_ELEMENT_ID } from 'src/domIds';",
        "import { useUiCallbacks } from 'src/ui/context';",
        "import { selectAnalyticsConsentVisible } from 'src/ui/state';",
        'export const items = [useSelector, ANALYTICS_CONSENT_ELEMENT_ID, useUiCallbacks, selectAnalyticsConsentVisible];',
        '',
      ].join('\n'),
      'no-restricted-imports',
    );
    await expectRuleError(
      consentDialogPath,
      "import { AnalyticsEventName } from 'src/analytics';\nexport const ev = AnalyticsEventName;\n",
      'no-restricted-imports',
    );
    await expectRuleError(
      leafPath,
      "import { ConsentDialog } from '../consentDialog';\nexport const D = ConsentDialog;\n",
      'no-restricted-imports',
      'connected screen or shell',
    );
    await expectRuleError(
      leafPath,
      "import { ConsentDialog } from 'src/ui/components/consentDialog';\nexport const D = ConsentDialog;\n",
      'no-restricted-imports',
      'connected screen or shell',
    );
  });

  it('fails closed on flat UI component files, new UI folders, and pure UI test helpers', async () => {
    await expectRuleError(
      'src/ui/components/shared.tsx',
      "import { createGameStorage } from 'src/storage';\nexport const fn = createGameStorage;\n",
      'no-restricted-imports',
    );
    await expectRuleError(
      'src/ui/components/shared.tsx',
      'export const w = window.innerWidth;\n',
      'no-restricted-globals',
    );
    await expectRuleError(
      'src/ui/hooks/useFoo.ts',
      "import { createGameStorage } from 'src/storage';\nexport const fn = createGameStorage;\n",
      'no-restricted-imports',
    );
    await expectRuleError(
      'src/ui/hooks/useFoo.ts',
      'export const w = window.innerWidth;\n',
      'no-restricted-globals',
    );
    await expectRuleError(
      'src/ui/hooks/useFoo.test.ts',
      "import { FOUR_WALLS } from 'src/game/testing/testData';\nexport const walls = FOUR_WALLS;\n",
      'no-restricted-imports',
      'external testing',
    );
    await expectRuleError(
      'src/ui/experimental/foo.ts',
      "import { createGameStorage } from 'src/storage';\nexport const fn = createGameStorage;\n",
      'no-restricted-imports',
    );
    await expectRuleError(
      'src/ui/experimental/foo.ts',
      'export const w = window.innerWidth;\n',
      'no-restricted-globals',
    );
    await expectRuleError(
      'src/ui/experimental/foo.test.ts',
      "import { FOUR_WALLS } from 'src/game/testing/testData';\nexport const walls = FOUR_WALLS;\n",
      'no-restricted-imports',
      'external testing',
    );
    await expectRuleError(
      'src/ui/testing/recordingCallbacks.ts',
      "import { renderWithUiStore } from './testUtils';\nexport const fn = renderWithUiStore;\n",
      'no-restricted-imports',
      'React rendering harness',
    );
    await expectRuleError(
      'src/ui/testing/testData.ts',
      "import { renderWithUiStore } from 'src/ui/testing/testUtils';\nexport const fn = renderWithUiStore;\n",
      'no-restricted-imports',
      'React rendering harness',
    );
    await expectRuleError(
      'src/ui/testing/recordingCallbacks.ts',
      "import { UiCallbacksProvider } from '../context';\nexport const P = UiCallbacksProvider;\n",
      'no-restricted-imports',
      'Pure UI test helpers cannot import',
    );
    await expectRuleError(
      'src/ui/testing/testData.ts',
      "import { createGameUiStore } from '../state';\nexport const s = createGameUiStore;\n",
      'no-restricted-imports',
      'Pure UI test helpers cannot import',
    );
    await expectRuleError(
      'src/ui/testing/recordingCallbacks.ts',
      'export const w = window.innerWidth;\n',
      'no-restricted-globals',
    );
  });

  it('blocks testing imports in prod and cross-slice testing imports in tests', async () => {
    await expectRuleError(
      'src/renderer/boardRenderer.ts',
      "import { OPENING_BOARD_STATE } from './testing/testData';\nexport const state = OPENING_BOARD_STATE;\n",
      'no-restricted-imports',
      'testing',
    );
    await expectRuleError(
      'src/renderer/boardRenderer.test.ts',
      "import { FOUR_WALLS } from 'src/game/testing/testData';\nexport const walls = FOUR_WALLS;\n",
      'no-restricted-imports',
      'external testing',
    );
  });

  it('blocks fake-indexeddb in production storage while permitting storage testing helpers', async () => {
    const fakeIdbImport =
      "import { IDBFactory } from 'fake-indexeddb';\nexport const Ctor = IDBFactory;\n";
    await expectRuleError(
      'src/storage/gameStorage.ts',
      fakeIdbImport,
      'no-restricted-imports',
      'fake-indexeddb',
    );
    await expectRuleError(
      'src/storage/queries/handlers/getSavedGameHandler.ts',
      fakeIdbImport,
      'no-restricted-imports',
      'fake-indexeddb',
    );
    await expectRuleClean(
      'src/storage/testing/testUtils.ts',
      fakeIdbImport,
      'no-restricted-imports',
    );
  });

  it('enforces CQRS read-only boundaries on src/storage/queries/**', async () => {
    await expectRuleError(
      'src/storage/queries/queryBus.ts',
      "import { CommandType } from '../commands';\nexport const t = CommandType;\n",
      'no-restricted-imports',
      'CQRS queries are read-only',
    );
    await expectRuleError(
      'src/storage/queries/queryBus.ts',
      "import { MemoryDatabase } from '../db';\nexport const Db = MemoryDatabase;\n",
      'no-restricted-imports',
      'CQRS queries are read-only',
    );
    await expectRuleError(
      'src/storage/queries/queryBus.ts',
      "import { createGameStorage } from '../gameStorage';\nexport const fn = createGameStorage;\n",
      'no-restricted-imports',
      'CQRS queries are read-only',
    );
    await expectRuleError(
      'src/storage/queries/queryBus.ts',
      "import { MemoryDatabase } from '..';\nexport const Db = MemoryDatabase;\n",
      'no-restricted-imports',
      'CQRS queries are read-only',
    );
    await expectRuleError(
      'src/storage/queries/handlers/getSavedGameHandler.ts',
      "import { CommandType } from 'src/storage/commands';\nexport const t = CommandType;\n",
      'no-restricted-imports',
      'CQRS queries are read-only',
    );
    await expectRuleError(
      'src/storage/queries/handlers/getSavedGameHandler.ts',
      "import { MemoryDatabase } from 'src/storage/db';\nexport const Db = MemoryDatabase;\n",
      'no-restricted-imports',
      'CQRS queries are read-only',
    );
    await expectRuleError(
      'src/storage/queries/handlers/getSavedGameHandler.ts',
      "import { createGameStorage } from 'src/storage';\nexport const fn = createGameStorage;\n",
      'no-restricted-imports',
      'CQRS queries are read-only',
    );
    await expectRuleError(
      'src/storage/queries/handlers/getSavedGameHandler.ts',
      "import { createGameStorage } from 'src/storage/gameStorage';\nexport const fn = createGameStorage;\n",
      'no-restricted-imports',
      'CQRS queries are read-only',
    );
    await expectRuleClean(
      'src/storage/queries/handlers/getSavedGameHandler.test.ts',
      "import { MemoryDatabase } from 'src/storage/db';\nexport const Db = MemoryDatabase;\n",
      'no-restricted-imports',
    );
  });

  it('enforces CQRS write-only boundaries on src/storage/commands/**', async () => {
    await expectRuleError(
      'src/storage/commands/commandBus.ts',
      "import { QueryType } from '../queries';\nexport const t = QueryType;\n",
      'no-restricted-imports',
      'CQRS commands cannot import',
    );
    await expectRuleError(
      'src/storage/commands/commandBus.ts',
      "import { createGameStorage } from '..';\nexport const fn = createGameStorage;\n",
      'no-restricted-imports',
      'CQRS commands cannot import',
    );
    await expectRuleError(
      'src/storage/commands/handlers/startNewRunHandler.ts',
      "import { QueryType } from 'src/storage/queries';\nexport const t = QueryType;\n",
      'no-restricted-imports',
      'CQRS commands cannot import',
    );
    await expectRuleError(
      'src/storage/commands/handlers/startNewRunHandler.ts',
      "import { createGameStorage } from 'src/storage';\nexport const fn = createGameStorage;\n",
      'no-restricted-imports',
      'CQRS commands cannot import',
    );
    await expectRuleClean(
      'src/storage/commands/handlers/startNewRunHandler.ts',
      "import { DbTransactionMode } from 'src/storage/db';\nexport const m = DbTransactionMode;\n",
      'no-restricted-imports',
    );
  });

  it('keeps tutorialController isolated from src/storage and storage-backed app modules', async () => {
    await expectRuleError(
      'src/app/tutorialController.ts',
      "import { CommandType } from 'src/storage';\nexport const t = CommandType;\n",
      'no-restricted-imports',
      'storage-blind',
    );
    await expectRuleError(
      'src/app/tutorialController.ts',
      "import { PlaySessionController } from './playSession';\nexport const C = PlaySessionController;\n",
      'no-restricted-imports',
      'storage-backed app modules',
    );
    await expectRuleError(
      'src/app/tutorialController.ts',
      "import { PlaySessionController } from 'src/app/playSession';\nexport const C = PlaySessionController;\n",
      'no-restricted-imports',
      'storage-backed app modules',
    );
    await expectRuleError(
      'src/app/tutorialController.ts',
      "import { createGameApp } from 'src/app';\nexport const fn = createGameApp;\n",
      'no-restricted-imports',
      'storage-backed app modules',
    );
    await expectRuleError(
      'src/app/tutorialController.ts',
      "import { PlaySessionController } from '../app/playSession';\nexport const C = PlaySessionController;\n",
      'no-restricted-imports',
      'storage-backed app modules',
    );
    await expectRuleError(
      'src/app/tutorialController.ts',
      "import { helper } from 'src/app/playSession/sub';\nexport const h = helper;\n",
      'no-restricted-imports',
      'storage-backed app modules',
    );
    await expectRuleError(
      'src/app/tutorialController.ts',
      "import { helper } from './gameApp/sub';\nexport const h = helper;\n",
      'no-restricted-imports',
      'storage-backed app modules',
    );
    await expectRuleClean(
      'src/app/tutorialController.ts',
      "import { helper } from './playSessionHelper';\nexport const h = helper;\n",
      'no-restricted-imports',
    );
    await expectRuleClean(
      'src/app/tutorialController.ts',
      "import { playMoveSound } from './moveSound';\nexport const fn = playMoveSound;\n",
      'no-restricted-imports',
    );
  });

  it('limits moveSound to src/game and src/audio without sibling app imports', async () => {
    await expectRuleError(
      'src/app/moveSound.ts',
      "import { CommandType } from 'src/storage';\nexport const t = CommandType;\n",
      'no-restricted-imports',
      'src/game and src/audio',
    );
    await expectRuleError(
      'src/app/moveSound.ts',
      "import { PlaySessionController } from './playSession';\nexport const C = PlaySessionController;\n",
      'no-restricted-imports',
      'sibling app modules',
    );
    await expectRuleError(
      'src/app/moveSound.ts',
      "import { PlaySessionController } from 'src/app/playSession';\nexport const C = PlaySessionController;\n",
      'no-restricted-imports',
      'src/game and src/audio',
    );
    await expectRuleClean(
      'src/app/moveSound.ts',
      "import { SoundEffect } from 'src/audio';\nexport const fx = SoundEffect;\n",
      'no-restricted-imports',
    );
  });

  it('enforces standalone root-parent guards and browserAudioAdapter exemptions on audio and pwa', async () => {
    await expectRuleError(
      'src/audio/soundRecipes.ts',
      "import { CONSTANT } from '../constants';\nexport const c = CONSTANT;\n",
      'no-restricted-imports',
      'parent directories',
    );
    await expectRuleError(
      'src/audio/soundRecipes.ts',
      "import { SoundEffect } from '../audio/types';\nexport const fx = SoundEffect;\n",
      'no-restricted-imports',
      'parent directories',
    );
    await expectRuleError(
      'src/pwa/index.ts',
      "import { CONSTANT } from '../constants';\nexport const c = CONSTANT;\n",
      'no-restricted-imports',
      'parent directories',
    );
    await expectRuleError(
      'src/audio/soundRecipes.test.ts',
      "import { helper } from '../testing/helper';\nexport const h = helper;\n",
      'no-restricted-imports',
      'parent directories',
    );
    await expectRuleClean(
      'src/audio/sub/helper.ts',
      "import { SoundEffect } from '../types';\nexport const fx = SoundEffect;\n",
      'no-restricted-imports',
    );
    await expectRuleClean(
      'src/audio/browserAudioAdapter.ts',
      'export const hasCtx = Boolean(AudioContext);\n',
      'no-restricted-globals',
    );
    await expectRuleError(
      'src/audio/browserAudioAdapter.ts',
      "import { CONSTANT } from '../constants';\nexport const c = CONSTANT;\n",
      'no-restricted-imports',
      'parent directories',
    );
    await expectRuleClean(
      'src/audio/browserAudioAdapter.test.ts',
      'export const val = localStorage.getItem("k");\n',
      'no-restricted-globals',
    );
    await expectRuleError(
      'src/analytics/config.ts',
      "import { CONSTANT } from '../constants';\nexport const c = CONSTANT;\n",
      'no-restricted-imports',
      'parent directories',
    );
    await expectRuleError(
      'src/analytics/browserGtagAdapter.ts',
      "import { createGameStorage } from 'src/storage';\nexport const fn = createGameStorage;\n",
      'no-restricted-imports',
      'local modules',
    );
    await expectRuleError(
      'src/analytics/config.test.ts',
      "import { helper } from '../testing/helper';\nexport const h = helper;\n",
      'no-restricted-imports',
      'parent directories',
    );
    await expectRuleClean(
      'src/app/gameApp.ts',
      "import { AnalyticsEventName } from 'src/analytics';\nexport const ev = AnalyticsEventName;\n",
      'no-restricted-imports',
    );
    await expectRuleError(
      'src/app/gameApp.ts',
      "import { parseMeasurementId } from 'src/analytics/config';\nexport const fn = parseMeasurementId;\n",
      'no-restricted-imports',
      'src/analytics barrel',
    );
    await expectRuleError(
      'src/app/moveSound.ts',
      "import { AnalyticsEventName } from 'src/analytics';\nexport const ev = AnalyticsEventName;\n",
      'no-restricted-imports',
      'src/game and src/audio',
    );
    await expectRuleError(
      'src/app/tutorialController.ts',
      "import { AnalyticsEventName } from 'src/analytics';\nexport const ev = AnalyticsEventName;\n",
      'no-restricted-imports',
      'analytics-free',
    );
    await expectRuleError(
      'src/storage/gameStorage.ts',
      "import { AnalyticsEventName } from 'src/analytics';\nexport const ev = AnalyticsEventName;\n",
      'no-restricted-imports',
    );
    await expectRuleError(
      'src/ui/components/shell/gameUiShell.tsx',
      "import { AnalyticsEventName } from 'src/analytics';\nexport const ev = AnalyticsEventName;\n",
      'no-restricted-imports',
    );
    await expectRuleError(
      'src/dev/testHook.ts',
      "import { parseMeasurementId } from 'src/analytics';\nexport const fn = parseMeasurementId;\n",
      'no-restricted-imports',
    );
  });

  it('enforces cross-slice barrels, L3 entry/tooling boundaries, and documented exemptions', async () => {
    await expectRuleError(
      'src/renderer/boardRenderer.ts',
      "import { Direction } from 'src/game/types';\nexport const d = Direction;\n",
      'no-restricted-imports',
      'src/game barrel',
    );
    await expectRuleClean(
      'src/renderer/boardRenderer.ts',
      "import { drawWalls } from './entities/wall/wallRenderer';\nexport const fn = drawWalls;\n",
      'no-restricted-imports',
    );
    await expectRuleClean(
      'src/ui/components/shell/gameUiShell.tsx',
      "import { TutorialChrome } from '../tutorial';\nexport const Comp = TutorialChrome;\n",
      'no-restricted-imports',
    );
    await expectRuleClean(
      'src/ui/components/shell/gameUiShell.tsx',
      "import { TutorialChrome } from '../tutorial/tutorialChrome';\nexport const Comp = TutorialChrome;\n",
      'no-restricted-imports',
    );
    await expectRuleError(
      'src/ui/components/shell/gameUiShell.tsx',
      "import { createTutorialSession } from 'src/tutorial';\nexport const fn = createTutorialSession;\n",
      'no-restricted-imports',
      'src/tutorial metadata is limited',
    );
    await expectRuleError(
      'src/ui/components/shell/gameUiShell.tsx',
      "import { getTutorialBoardSpec } from 'src/tutorial/scenarios';\nexport const fn = getTutorialBoardSpec;\n",
      'no-restricted-imports',
      'src/tutorial metadata is limited',
    );
    await expectRuleError(
      'src/ui/state/uiSlice.ts',
      "import { createTutorialSession } from 'src/tutorial';\nexport const fn = createTutorialSession;\n",
      'no-restricted-imports',
      'src/tutorial metadata is limited',
    );
    await expectRuleClean(
      'src/ui/types.ts',
      "import type { TutorialBoardId } from 'src/tutorial';\nexport type Id = TutorialBoardId;\n",
      'no-restricted-imports',
    );
    await expectRuleError(
      'src/ui/types.ts',
      "import { getTutorialBoardSpec } from '../tutorial/scenarios';\nexport const fn = getTutorialBoardSpec;\n",
      'no-restricted-imports',
      'src/tutorial barrel',
    );
    await expectRuleError(
      'src/ui/types.ts',
      "import { applyTutorialMove } from '../tutorial';\nexport const fn = applyTutorialMove;\n",
      'no-restricted-imports',
      'step-machine transition functions',
    );
    await expectRuleClean(
      'src/ui/utils/tutorialCopy.ts',
      "import { TutorialBoardId } from 'src/tutorial';\nexport const id = TutorialBoardId;\n",
      'no-restricted-imports',
    );
    await expectRuleError(
      'src/ui/utils/tutorialCopy.ts',
      "import { getTutorialBoardSpec } from 'src/tutorial/scenarios';\nexport const fn = getTutorialBoardSpec;\n",
      'no-restricted-imports',
      'src/tutorial barrel',
    );
    await expectRuleError(
      'src/ui/utils/tutorialCopy.ts',
      "import { applyTutorialMove } from 'src/tutorial';\nexport const fn = applyTutorialMove;\n",
      'no-restricted-imports',
      'step-machine transition functions',
    );
    await expectRuleError(
      'src/ui/utils/tutorialCopy.ts',
      "import { undoTutorialMove } from 'src/tutorial';\nexport const fn = undoTutorialMove;\n",
      'no-restricted-imports',
      'step-machine transition functions',
    );
    await expectRuleClean(
      'src/ui/utils/tutorialCopy.test.ts',
      "import { applyTutorialMove } from 'src/tutorial';\nexport const fn = applyTutorialMove;\n",
      'no-restricted-imports',
    );
    await expectRuleClean(
      'src/ui/components/tutorial/tutorialChrome.test.tsx',
      "import { TutorialBoardId } from 'src/tutorial';\nexport const id = TutorialBoardId;\n",
      'no-restricted-imports',
    );
    await expectRuleError(
      'src/ui/components/tutorial/tutorialChrome.test.tsx',
      "import { getTutorialBoardSpec } from 'src/tutorial/scenarios';\nexport const fn = getTutorialBoardSpec;\n",
      'no-restricted-imports',
      'src/tutorial barrel',
    );
    await expectRuleError(
      'src/ui/components/shell/gameUiShell.tsx',
      "import { createGameStorage } from 'src/storage';\nexport const fn = createGameStorage;\n",
      'no-restricted-imports',
    );
    await expectRuleClean(
      'src/ui/context/uiCallbacksContext.test.tsx',
      "import { render } from '@testing-library/react';\nexport const fn = render;\n",
      'no-restricted-imports',
    );
    await expectRuleClean(
      'src/main.ts',
      DEV_IMPORT_SNIPPET,
      'no-restricted-imports',
    );
    await expectRuleError(
      'src/main.ts',
      "import { Direction } from 'src/game/types';\nexport const d = Direction;\n",
      'no-restricted-imports',
      'src/game barrel',
    );
    await expectRuleError(
      'scripts/pwaPrecachePlugin.ts',
      "import { buildServiceWorker } from 'src/pwa/serviceWorkerSource';\nexport const fn = buildServiceWorker;\n",
      'no-restricted-imports',
      'src/pwa barrel',
    );
    await expectRuleClean(
      'scripts/verifyProdBundle.mjs',
      "import { parseMeasurementId } from 'src/analytics';\nexport const fn = parseMeasurementId;\n",
      'no-restricted-imports',
    );
    await expectRuleError(
      'scripts/verifyProdBundle.mjs',
      "import { parseMeasurementId } from 'src/analytics/config';\nexport const fn = parseMeasurementId;\n",
      'no-restricted-imports',
      'src/analytics barrel',
    );
    await expectRuleClean(
      'src/main.ts',
      "import { createBrowserGtagTracker } from 'src/analytics';\nexport const fn = createBrowserGtagTracker;\n",
      'no-restricted-imports',
    );
    await expectRuleError(
      'src/main.ts',
      "import { createBrowserGtagTracker } from 'src/analytics/browserGtagAdapter';\nexport const fn = createBrowserGtagTracker;\n",
      'no-restricted-imports',
      'src/analytics barrel',
    );
    await expectRuleClean(
      'e2e/animations.spec.ts',
      "import { OPENING_BOARD_STATE } from 'src/renderer/testing/testData';\nexport const s = OPENING_BOARD_STATE;\n",
      'no-restricted-imports',
    );
    await expectRuleError(
      'e2e/animations.spec.ts',
      "import { bootstrap } from 'src/main';\nexport const b = bootstrap;\n",
      'no-restricted-imports',
      'browser bootstrap src/main',
    );
  });

  describe('enforces Worker runtime import and global isolation', () => {
    it('allows hostingConfig imports and Fetch globals in worker/index.ts', async () => {
      await expectRuleClean(
        'worker/index.ts',
        "import { CLOUDFLARE_SECURITY_HEADERS } from '../scripts/hostingConfig';\nexport const h = CLOUDFLARE_SECURITY_HEADERS;\n",
        'no-restricted-imports',
      );
      await expectRuleClean(
        'worker/index.ts',
        'export const run = (req: Request) => globalThis.fetch(new Request(new URL(req.url), { headers: new Headers() }));\n',
        'no-restricted-globals',
      );
    });

    it('blocks slice imports in worker/index.ts', async () => {
      await expectRuleError(
        'worker/index.ts',
        "import { Direction } from 'src/game';\nexport const d = Direction;\n",
        'no-restricted-imports',
        'worker/ production code',
      );
    });

    for (const badGlobal of [
      'window',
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
    ]) {
      it(`blocks bare ${badGlobal} in worker/index.ts`, async () => {
        await expectRuleError(
          'worker/index.ts',
          `export const bad = ${badGlobal};\n`,
          'no-restricted-globals',
        );
      });
    }

    for (const { label, snippet } of [
      {
        label: 'globalThis.location',
        snippet: 'export const href = globalThis.location.href;\n',
      },
      {
        label: 'self.XMLHttpRequest',
        snippet: 'export const ctor = self.XMLHttpRequest;\n',
      },
      {
        label: 'globalThis.process',
        snippet: 'export const env = globalThis.process;\n',
      },
      {
        label: 'self.window',
        snippet: 'export const w = self.window;\n',
      },
    ]) {
      it(`blocks qualified ${label} in worker/index.ts`, async () => {
        await expectRuleError(
          'worker/index.ts',
          snippet,
          'no-restricted-globals',
        );
      });
    }

    it('allows bun:test and hostingConfig in worker/index.test.ts while blocking slice imports and DOM globals', async () => {
      await expectRuleClean(
        'worker/index.test.ts',
        "import { expect } from 'bun:test';\nimport { CLOUDFLARE_SECURITY_HEADERS } from '../scripts/hostingConfig';\nexport const pair = [expect, CLOUDFLARE_SECURITY_HEADERS];\n",
        'no-restricted-imports',
      );
      await expectRuleError(
        'worker/index.test.ts',
        "import { Direction } from 'src/game';\nexport const d = Direction;\n",
        'no-restricted-imports',
        'worker/ tests',
      );
      await expectRuleError(
        'worker/index.test.ts',
        'export const w = window;\n',
        'no-restricted-globals',
      );
    });
  });

  it('preserves DEEP_RELATIVE, simple-import-sort, react-hooks, complexity, and max-depth', async () => {
    await expectRuleError(
      'src/storage/queries/handlers/getSavedGameHandler.ts',
      "import { GameState } from '../../game';\nexport const g = GameState;\n",
      'no-restricted-imports',
      'Avoid ../../',
    );
    await expectRuleError(
      'src/game/types.ts',
      "import { b } from './b';\nimport { a } from './a';\nexport const pair = [a, b];\n",
      'simple-import-sort/imports',
    );
    await expectRuleError(
      'src/ui/components/button/sketchButton.tsx',
      "import { useState } from 'react';\nexport function Bad(flag: boolean): number {\n  if (flag) {\n    return useState(0)[0];\n  }\n  return 0;\n}\n",
      'react-hooks/rules-of-hooks',
    );
    await expectRuleError(
      'src/game/types.ts',
      [
        'export function branchy(n: number): number {',
        '  if (n === 1) return 1;',
        '  if (n === 2) return 2;',
        '  if (n === 3) return 3;',
        '  if (n === 4) return 4;',
        '  if (n === 5) return 5;',
        '  if (n === 6) return 6;',
        '  if (n === 7) return 7;',
        '  if (n === 8) return 8;',
        '  if (n === 9) return 9;',
        '  if (n === 10) return 10;',
        '  return 0;',
        '}',
        '',
      ].join('\n'),
      'complexity',
    );
    await expectRuleError(
      'src/game/types.ts',
      [
        'export function nested(a: boolean, b: boolean, c: boolean, d: boolean): number {',
        '  if (a) {',
        '    if (b) {',
        '      if (c) {',
        '        if (d) {',
        '          return 1;',
        '        }',
        '      }',
        '    }',
        '  }',
        '  return 0;',
        '}',
        '',
      ].join('\n'),
      'max-depth',
    );
  });

  it('enforces exact max-lines-per-function (80/81) and max-params (4/5) thresholds', async () => {
    await expectRuleClean(
      'src/game/types.ts',
      buildSizedFunctionSource(
        /* totalLines= */ 80,
        /* includeBlanksAndComments= */ true,
      ),
      'max-lines-per-function',
    );
    await expectRuleError(
      'src/game/types.ts',
      buildSizedFunctionSource(/* totalLines= */ 81),
      'max-lines-per-function',
    );
    await expectRuleClean(
      'src/game/types.test.ts',
      buildSizedFunctionSource(/* totalLines= */ 81),
      'max-lines-per-function',
    );
    await expectRuleClean(
      'src/game/types.spec.ts',
      buildSizedFunctionSource(/* totalLines= */ 81),
      'max-lines-per-function',
    );
    await expectRuleClean(
      'scripts/sample.test.mjs',
      buildSizedFunctionSource(
        /* totalLines= */ 81,
        /* includeBlanksAndComments= */ false,
        /* useTsTypes= */ false,
      ),
      'max-lines-per-function',
    );
    await expectRuleClean(
      'src/game/types.ts',
      'export function sumFour(a: number, b: number, c: number, d: number): number {\n  return a + b + c + d;\n}\n',
      'max-params',
    );
    await expectRuleError(
      'src/game/types.ts',
      'export function sumFive(a: number, b: number, c: number, d: number, e: number): number {\n  return a + b + c + d + e;\n}\n',
      'max-params',
    );
  });
});
