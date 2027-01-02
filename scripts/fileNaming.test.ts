/**
 * Repository-wide `camelCase` filename and directory naming enforcement tests
 * (`scripts/fileNaming.test.ts`).
 *
 * Audits every code, test, CSS Module, and script path under
 * `packages/shared/src/`, `packages/frontend/{src,scripts,tests}/`,
 * `packages/backend/src/`, `e2e/` (excluding Playwright's `e2e/__snapshots__/`
 * directory), and `scripts/` so new files cannot drift away from the shared
 * `camelCase` naming convention.
 */
import {
  type Dirent,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'bun:test';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const GOVERNED_ROOTS = [
  'packages/shared/src',
  'packages/frontend/src',
  'packages/frontend/scripts',
  'packages/frontend/tests',
  'packages/backend/src',
  'e2e',
  'scripts',
] as const;
const EXCLUDED_DIRECTORIES = new Set(['e2e/__snapshots__']);
const IGNORED_FILENAMES = new Set(['.DS_Store']);
const GENERATED_FILE_SUFFIXES = [
  '.module.css.d.ts',
  '.module.d.css.ts',
] as const;

/**
 * Allowed file suffixes ordered longest-first so compound extensions such as
 * `.module.css` and `.test.tsx` are stripped cleanly before stem validation.
 */
const ALLOWED_FILE_SUFFIXES = [
  '.module.css',
  '.test.tsx',
  '.test.ts',
  '.test.mjs',
  '.spec.ts',
  '.d.ts',
  '.tsx',
  '.ts',
  '.mjs',
  '.js',
  '.css',
  '.sh',
] as const;

/** Strict `camelCase` identifier pattern (starts lowercase, alphanumeric only). */
const CAMEL_CASE_SEGMENT_RE = /^[a-z][a-zA-Z0-9]*$/;

interface NamingScanResult {
  readonly violations: string[];
  scannedFiles: number;
}

const tempRoots: string[] = [];

afterEach(() => {
  while (tempRoots.length > 0) {
    const dir = tempRoots.pop();
    if (dir) {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

/** Creates a temporary directory cleaned up automatically after each test. */
function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'file-naming-'));
  tempRoots.push(dir);
  return dir;
}

/** Validates a governed directory segment name, returning a reason on failure. */
function validateDirectoryName(dirName: string): string | null {
  if (!CAMEL_CASE_SEGMENT_RE.test(dirName)) {
    return 'directory name must be camelCase';
  }
  return null;
}

/** Validates a governed file basename, returning a reason on failure. */
function validateFileName(fileName: string): string | null {
  if (
    IGNORED_FILENAMES.has(fileName) ||
    GENERATED_FILE_SUFFIXES.some((suffix) => fileName.endsWith(suffix))
  ) {
    return null;
  }
  const matchedSuffix = ALLOWED_FILE_SUFFIXES.find((suffix) =>
    fileName.endsWith(suffix),
  );
  if (matchedSuffix === undefined) {
    return 'unrecognized file extension';
  }
  const stem = fileName.slice(0, -matchedSuffix.length);
  if (!CAMEL_CASE_SEGMENT_RE.test(stem)) {
    return 'file stem must be camelCase';
  }
  return null;
}

/** Audits one directory entry and recurses into non-excluded subdirectories. */
function scanDirectoryEntry(
  rootDir: string,
  relativeDir: string,
  entry: Dirent,
  result: NamingScanResult,
): void {
  const relativePath = `${relativeDir}/${entry.name}`;
  if (entry.isDirectory()) {
    if (EXCLUDED_DIRECTORIES.has(relativePath)) {
      return;
    }
    const reason = validateDirectoryName(entry.name);
    if (reason !== null) {
      result.violations.push(`${relativePath}: ${reason}`);
    }
    scanDirectoryTree(rootDir, relativePath, result);
    return;
  }

  result.scannedFiles += 1;
  const reason = validateFileName(entry.name);
  if (reason !== null) {
    result.violations.push(`${relativePath}: ${reason}`);
  }
}

/** Recursively scans `relativeDir` under `rootDir` in sorted name order. */
function scanDirectoryTree(
  rootDir: string,
  relativeDir: string,
  result: NamingScanResult,
): void {
  const entries = readdirSync(join(rootDir, relativeDir), {
    withFileTypes: true,
  }).sort((left, right) => {
    if (left.name === right.name) {
      return 0;
    }
    return left.name < right.name ? -1 : 1;
  });
  for (const entry of entries) {
    scanDirectoryEntry(rootDir, relativeDir, entry, result);
  }
}

/** Scans all `relativeDirs` under `rootDir` for `camelCase` naming violations. */
function scanNamingViolations(
  rootDir: string,
  relativeDirs: readonly string[],
): NamingScanResult {
  const result: NamingScanResult = { violations: [], scannedFiles: 0 };
  for (const relativeDir of relativeDirs) {
    scanDirectoryTree(rootDir, relativeDir, result);
  }
  return result;
}

describe('camelCase file and directory naming convention', () => {
  it('accepts valid camelCase files, compound suffixes, ignored artifacts, and directories', () => {
    const validFiles = [
      'index.ts',
      'mainMenu.tsx',
      'mainMenu.test.tsx',
      'mainMenu.module.css',
      'mainMenu.module.css.d.ts',
      'mainMenu.module.d.css.ts',
      'boardEntities.spec.ts',
      'verifyProdBundle.mjs',
      'verifyProdBundle.test.mjs',
      'generatePwaIcons.sh',
      'main.css',
      'i18n.ts',
      'types.d.ts',
      '.DS_Store',
    ];
    for (const fileName of validFiles) {
      expect(validateFileName(fileName)).toBeNull();
    }

    const validDirs = ['src', 'e2e', 'i18n', 'boardGuide', 'targetGlyphIcon'];
    for (const dirName of validDirs) {
      expect(validateDirectoryName(dirName)).toBeNull();
    }
  });

  it('rejects PascalCase, kebab-case, snake_case, dotted stems, and unknown extensions', () => {
    const invalidFiles = [
      'MainMenu.tsx',
      'Icons.module.css',
      'ui-screens.spec.ts',
      'verify-prod-bundle.mjs',
      'board_entities.ts',
      'foo.helper.ts',
      '123start.ts',
      '.ts',
      'notes.txt',
      'MainMenu.TSX',
    ];
    for (const fileName of invalidFiles) {
      expect(validateFileName(fileName)).not.toBeNull();
    }

    const invalidDirs = [
      'Components',
      'board-guide',
      'board_guide',
      '__snapshots__',
      '123dir',
    ];
    for (const dirName of invalidDirs) {
      expect(validateDirectoryName(dirName)).not.toBeNull();
    }
  });

  it('skips e2e/__snapshots__ and generated CSS Module types while flagging violations', () => {
    const root = makeTempDir();
    mkdirSync(join(root, 'e2e', '__snapshots__', 'laptop'), {
      recursive: true,
    });
    mkdirSync(join(root, 'src', 'BadDir'), { recursive: true });
    mkdirSync(join(root, 'src', '__snapshots__'), { recursive: true });
    writeFileSync(
      join(root, 'e2e', '__snapshots__', 'laptop', 'empty-field.png'),
      'png',
      'utf8',
    );
    writeFileSync(
      join(root, 'src', 'mainMenu.module.css.d.ts'),
      'export {};\n',
      'utf8',
    );
    writeFileSync(join(root, 'src', 'MainMenu.tsx'), 'export {};\n', 'utf8');
    writeFileSync(
      join(root, 'src', 'BadDir', 'bad-file.ts'),
      'export {};\n',
      'utf8',
    );

    const result = scanNamingViolations(root, ['e2e', 'src']);
    expect(result.violations).toEqual([
      'src/BadDir: directory name must be camelCase',
      'src/BadDir/bad-file.ts: file stem must be camelCase',
      'src/MainMenu.tsx: file stem must be camelCase',
      'src/__snapshots__: directory name must be camelCase',
    ]);
  });

  it('enforces camelCase across all governed repository directories', () => {
    const result = scanNamingViolations(REPO_ROOT, GOVERNED_ROOTS);
    expect(result.scannedFiles).toBeGreaterThan(0);
    expect(result.violations).toEqual([]);
  });
});
