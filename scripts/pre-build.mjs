/**
 * Runs first in `npm run build`.
 *  1. Fail if public/pagefind/ exists: astro copies public/ into dist/, so a stale index there
 *     would ship removed content. The index must only ever be written to dist/pagefind/.
 *  2. Start from a clean dist/ so nothing from a previous build can be deployed.
 */
import { existsSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const stray = join(root, 'public/pagefind');
if (existsSync(stray)) {
  console.error(`\nBuild stopped: ${stray} exists.\nA stale search index in public/ is copied into dist/ and deployed. Delete it (the index is built into dist/pagefind/ only).\n`);
  process.exit(1);
}
rmSync(join(root, 'dist'), { recursive: true, force: true });
console.log('pre-build: public/pagefind/ absent, dist/ cleaned');
