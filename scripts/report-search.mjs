/** Runs last in `npm run build`: prints the Pagefind index size and page count. */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = join(dirname(fileURLToPath(import.meta.url)), '../dist/pagefind');
const entry = JSON.parse(readFileSync(join(dir, 'pagefind-entry.json'), 'utf8'));
const size = (d) => readdirSync(d, { withFileTypes: true })
  .reduce((n, f) => n + (f.isDirectory() ? size(join(d, f.name)) : statSync(join(d, f.name)).size), 0);
const pages = Object.values(entry.languages).reduce((n, l) => n + l.page_count, 0);
console.log(`search: Pagefind ${entry.version}, ${pages} pages indexed, dist/pagefind ${(size(dir) / 1048576).toFixed(1)} MB`);
