/**
 * Boundary and threshold invariant tests for the root `eslint.config.js`
 * (`scripts/eslintConfig.test.ts`).
 *
 * Uses ESLint's programmatic API against a single shared instance to verify
 * that simplifying `eslint.config.js` preserves all 8 architectural/security
 * invariants (including flat-config inheritance on overridden paths) and
 * enforces the relaxed `max-lines-per-function` (80) and `max-params` (4)
 * thresholds cleanly.
 */
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'bun:test';
import { ESLint, type Linter } from 'eslint';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG_PATH = join(REPO_ROOT, 'eslint.config.js');
const WARMUP_TIMEOUT_MS = 15_000;

const eslint = new ESLint({
  cwd: REPO_ROOT,
  overrideConfigFile: CONFIG_PATH,
});

/** Lints a virtual TypeScript/TSX snippet as if it lived at `relativePath`. */
async function lintVirtual(
  relativePath: string,
  code: string,
): Promise<readonly Linter.LintMessage[]> {
  const results = await eslint.lintText(code, {
    filePath: join(REPO_ROOT, relativePath),
  });
  return results[0]?.messages ?? [];
}

/** Filters lint messages down to a single exact ESLint rule ID. */
function messagesForRule(
  messages: readonly Linter.LintMessage[],
  ruleId: string,
): readonly Linter.LintMessage[] {
  return messages.filter((message) => message.ruleId === ruleId);
}

/** Asserts that linting `relativePath` triggers `ruleId` (and optional text). */
async function expectRuleError(
  relativePath: string,
  code: string,
  ruleId: string,
  messageSubstring?: string,
): Promise<void> {
  const messages = await lintVirtual(relativePath, code);
  const matched = messagesForRule(messages, ruleId);
  expect(matched.length).toBeGreaterThan(0);
  if (messageSubstring !== undefined) {
    expect(
      matched.some((item) => item.message.includes(messageSubstring)),
    ).toBe(true);
  }
}

/** Asserts that linting `relativePath` emits zero errors for `ruleId`. */
async function expectRuleClean(
  relativePath: string,
  code: string,
  ruleId: string,
): Promise<void> {
  const messages = await lintVirtual(relativePath, code);
  expect(messagesForRule(messages, ruleId)).toEqual([]);
}

/** Generates a synthetic exported function with `bodyLines` non-blank lines. */
function buildSizedFunctionSource(bodyLines: number): string {
  const statements = Array.from(
    { length: bodyLines },
    (_, index) => `  total += ${index + 1};`,
  ).join('\n');
  return [
    'export function computeSum(): number {',
    '  let total = 0;',
    statements,
    '  return total;',
    '}',
    '',
  ].join('\n');
}

describe('eslint.config.js architectural invariants', () => {
  beforeAll(async () => {
    await lintVirtual('src/game/types.ts', 'export const warmup = 1;\n');
  }, WARMUP_TIMEOUT_MS);

  it('enforces GAME_PURE_GLOBALS and slice purity on src/game/', async () => {
    await expectRuleError(
      'src/game/engine/engine.ts',
      'export const now = Date.now();\n',
      'no-restricted-globals',
    );
    await expectRuleError(
      'src/game/engine/engine.ts',
      'export const hasWin = typeof window !== "undefined" && Boolean(window);\n',
      'no-restricted-globals',
    );
    await expectRuleError(
      'src/game/engine/engine.ts',
      "import { createBoardCanvas } from 'src/renderer';\nexport const fn = createBoardCanvas;\n",
      'no-restricted-imports',
    );
  });

  it('keeps PURE_GLOBALS on constructor-injected DB engines', async () => {
    await expectRuleError(
      'src/storage/db/indexedDb/indexedDbDatabase.ts',
      'export const hasIdb = Boolean(indexedDB);\n',
      'no-restricted-globals',
    );
    await expectRuleClean(
      'src/storage/db/fallbackDatabase.ts',
      'export const hasIdb = Boolean(indexedDB);\n',
      'no-restricted-globals',
    );
    await expectRuleError(
      'src/storage/db/fallbackDatabase.ts',
      'export const hasDoc = Boolean(document);\n',
      'no-restricted-globals',
    );
  });

  it('blocks src/dev imports across production slices including overridden sub-slices', async () => {
    const devImport =
      "import { APP_TEST_EVENT } from 'src/dev';\nexport const ev = APP_TEST_EVENT;\n";
    for (const filePath of [
      'src/game/types.ts',
      'src/renderer/boardRenderer.ts',
      'src/ui/gameUi.tsx',
      'src/app/gameApp.ts',
      'src/storage/queries/handlers/getSavedGameHandler.ts',
    ]) {
      await expectRuleError(
        filePath,
        devImport,
        'no-restricted-imports',
        'src/dev',
      );
    }
  });

  it('enforces NO_REACT outside src/ui and isolates pure UI state and leaf components', async () => {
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
      'src/ui/state/uiSlice.ts',
      reactImport,
      'no-restricted-imports',
    );

    const leafPath = 'src/ui/components/button/SketchButton.tsx';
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

  it('enforces CQRS read-only queries (relative and alias) and storage-blind tutorialController', async () => {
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
    await expectRuleClean(
      'src/app/moveSound.ts',
      "import { SoundEffect } from 'src/audio';\nexport const fx = SoundEffect;\n",
      'no-restricted-imports',
    );
  });

  it('enforces cross-slice barrels while permitting intra-slice imports and documented test exemptions', async () => {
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
      'src/storage/queries/handlers/getSavedGameHandler.test.ts',
      "import { MemoryDatabase } from 'src/storage/db';\nexport const Db = MemoryDatabase;\n",
      'no-restricted-imports',
    );
    await expectRuleClean(
      'src/ui/components/shell/GameUiShell.tsx',
      "import { TutorialChrome } from '../tutorial';\nexport const Comp = TutorialChrome;\n",
      'no-restricted-imports',
    );
    await expectRuleClean(
      'src/ui/context/UiCallbacksContext.test.tsx',
      "import { render } from '@testing-library/react';\nexport const fn = render;\n",
      'no-restricted-imports',
    );
    await expectRuleClean(
      'src/audio/browserAudioAdapter.test.ts',
      'export const val = localStorage.getItem("k");\n',
      'no-restricted-globals',
    );
  });

  it('enforces relaxed max-lines-per-function (80) and max-params (4) thresholds', async () => {
    await expectRuleClean(
      'src/game/types.ts',
      buildSizedFunctionSource(/* bodyLines= */ 56),
      'max-lines-per-function',
    );
    await expectRuleError(
      'src/game/types.ts',
      buildSizedFunctionSource(/* bodyLines= */ 82),
      'max-lines-per-function',
    );
    await expectRuleClean(
      'src/game/types.test.ts',
      buildSizedFunctionSource(/* bodyLines= */ 82),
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
