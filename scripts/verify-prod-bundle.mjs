/**
 * Verifies that production JS, CSS, and HTML outputs under `dist/` exist and
 * do not contain any quarantined E2E test-hook or board-only markers.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const DIST_DIR = 'dist';
const FORBIDDEN_MARKERS = [
  'board:render',
  'app:test',
  'app:test:done',
  'e2e=board',
  'seed_saved_game',
  'seed_leaderboard',
  'mountBoardOnlyStage',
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

const outputs = collectOutputFiles(DIST_DIR);
const hasJsBundle = outputs.some(
  (filePath) => filePath.endsWith('.js') || filePath.endsWith('.mjs'),
);
if (!hasJsBundle) {
  console.error('ERROR: no production JS bundles found in dist/');
  process.exit(1);
}

for (const filePath of outputs) {
  const content = readFileSync(filePath, 'utf8');
  for (const marker of FORBIDDEN_MARKERS) {
    if (content.includes(marker)) {
      console.error(
        `ERROR: ${marker} leaked into production output ${filePath}`,
      );
      process.exit(1);
    }
  }
}
