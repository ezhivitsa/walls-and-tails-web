/**
 * Verifies that production JS, CSS, and HTML outputs under `dist/` exist and
 * contain none of the quarantined E2E markers (or, with `--expect-present`,
 * verifies every marker appears in an instrumented E2E build so dead or
 * minified markers are caught in CI).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const DIST_DIR = 'dist';
const EXPECT_PRESENT_FLAG = '--expect-present';
const FORBIDDEN_MARKERS = [
  'board:render',
  'app:test',
  'e2e=board',
  'seed_saved_game',
  'seed_leaderboard',
  'set_tutorial_dismissed',
  'board-only-stage',
];
const SCANNED_EXTENSIONS = ['.js', '.mjs', '.css', '.html'];

/** Recursively collects emitted JS/CSS/HTML file paths inside a directory. */
function collectOutputFiles(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectOutputFiles(fullPath));
    } else if (SCANNED_EXTENSIONS.some((ext) => entry.name.endsWith(ext))) {
      files.push(fullPath);
    }
  }
  return files;
}

/** Verifies no forbidden marker appears in any production output file. */
function assertMarkersAbsent(entries) {
  for (const { filePath, content } of entries) {
    for (const marker of FORBIDDEN_MARKERS) {
      if (content.includes(marker)) {
        console.error(
          `ERROR: ${marker} leaked into production output ${filePath}`,
        );
        process.exit(1);
      }
    }
  }
}

/** Verifies every marker appears in at least one instrumented output file. */
function assertMarkersPresent(entries) {
  for (const marker of FORBIDDEN_MARKERS) {
    const found = entries.some(({ content }) => content.includes(marker));
    if (!found) {
      console.error(
        `ERROR: expected E2E marker "${marker}" missing from ${DIST_DIR}/`,
      );
      process.exit(1);
    }
  }
}

const outputs = collectOutputFiles(DIST_DIR);
const hasJsBundle = outputs.some(
  (filePath) => filePath.endsWith('.js') || filePath.endsWith('.mjs'),
);
if (!hasJsBundle) {
  console.error('ERROR: no production JS bundles found in dist/');
  process.exit(1);
}

const fileContents = outputs.map((filePath) => ({
  filePath,
  content: readFileSync(filePath, 'utf8'),
}));

if (process.argv.includes(EXPECT_PRESENT_FLAG)) {
  assertMarkersPresent(fileContents);
} else {
  assertMarkersAbsent(fileContents);
}
