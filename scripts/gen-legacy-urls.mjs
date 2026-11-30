/**
 * One-shot: records every chapter and sub-section URL the site used BEFORE the
 * slug change (with the "chapter-" prefix and slugs derived from the full
 * chapter title), so the Worker can 301 each one to its new URL.
 *   node scripts/gen-legacy-urls.mjs   → scripts/data/legacy-urls.json
 * Run it only against content that still has the old chapter_slug values; the
 * committed JSON is the record and is read by scripts/lib/redirect-maps.mjs.
 */
import { writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readEntries } from './lib/redirect-maps.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const { entries } = await readEntries(join(__dirname, '../src/content/chapters'));
const J = '/publications/justice-behind-the-walls/', P = '/publications/prisoners-of-isolation/';

function oldChapterUrl(e) {
  if (e.book === 'justice-behind-the-walls') {
    if (e.chapter_slug === 'introduction') return `${J}introduction/`;
    if (e.chapter_slug === 'conclusion') return `${J}conclusion/`;
    return `${J}sector-${e.sector_number}/chapter-${e.chapter_slug}/`;
  }
  return e.chapter_slug === 'preface' ? `${P}preface/` : `${P}chapter-${e.chapter_slug}/`;
}

const chapters = {}, pages = {};
for (const e of entries.filter(e => e.book && e.chapter_slug && e.subsection_slug)) {
  const cu = oldChapterUrl(e);
  const cid = Number(e.cid);
  if (!chapters[cu] || cid < chapters[cu]) chapters[cu] = cid;       // any cid of the chapter identifies it
  pages[`${cu}${e.subsection_slug}/`] = cid;
}
const sort = (o) => Object.fromEntries(Object.entries(o).sort());
await writeFile(join(__dirname, 'data/legacy-urls.json'), JSON.stringify({ chapters: sort(chapters), pages: sort(pages) }, null, 1) + '\n');
console.log(`legacy-urls.json: ${Object.keys(chapters).length} chapter URLs, ${Object.keys(pages).length} page URLs`);
