/**
 * Verifies that production JS bundles under `dist/` exist and do not contain
 * any quarantined E2E test-hook markers (`board:render`, `app:test`,
 * `e2e=board`).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const DIST_DIR = 'dist';
const FORBIDDEN_MARKERS = ['board:render', 'app:test', 'e2e=board'];

/** Recursively collects emitted JS/MJS bundle paths inside a directory. */
function collectBundleFiles(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectBundleFiles(fullPath));
    } else if (entry.name.endsWith('.js') || entry.name.endsWith('.mjs')) {
      files.push(fullPath);
    }
  }
  return files;
}

const bundles = collectBundleFiles(DIST_DIR);
if (bundles.length === 0) {
  console.error('ERROR: no production JS bundles found in dist/');
  process.exit(1);
}

for (const filePath of bundles) {
  const content = readFileSync(filePath, 'utf8');
  for (const marker of FORBIDDEN_MARKERS) {
    if (content.includes(marker)) {
      console.error(
        `ERROR: ${marker} leaked into production bundle ${filePath}`,
      );
      process.exit(1);
    }
  }
}
