/**
 * Verifies that production JS bundles under `dist/` exist and do not contain
 * the quarantined E2E `board:render` test hook marker.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const DIST_DIR = 'dist';
const FORBIDDEN_MARKER = 'board:render';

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
  if (readFileSync(filePath, 'utf8').includes(FORBIDDEN_MARKER)) {
    console.error(
      `ERROR: ${FORBIDDEN_MARKER} leaked into production bundle ${filePath}`,
    );
    process.exit(1);
  }
}
