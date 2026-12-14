/**
 * Single source of truth for old-site URL → new-site URL mappings.
 * Used by:
 *   scripts/generate-redirects.mjs  → worker.js (301s for incoming old URLs)
 *   scripts/sync-content.mjs        → rewrites old-domain links inside content
 *
 * Maps are derived from MDX frontmatter (cid, book, sector, chapter and
 * sub-section slugs), the case-law JSON files, and the hand-written
 * LEGACY_STATIC table below.
 *
 * `pid` is deliberately ignored everywhere: chapters that were paginated on
 * the old site are stitched into one page here, so every pid for a CID
 * resolves to that same page.
 */
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildBook, BOOKS } from '../../src/lib/book-structure.mjs';
import { readFileSync } from 'node:fs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CONTENT_MAP = join(__dirname, '../../../jbtw-scraper/output/content_map.json');
const CHILDREN_JSON = join(__dirname, '../data/cid-children.json');
export const PUBLIC_DIR = join(__dirname, '../../public');

// Legacy static pages → new equivalents (keys lower-cased, path only).
//
// Voices is a section of the Gallery (/gallery/voices/): the old 03_voices_* pages (incl. continuation pages) and /voices/ URLs are
// permanent redirects (LEGACY_STATIC, below). The Aboriginal murals are the Gallery's own section (/gallery/aboriginal-murals/).
// TEMPORARY_* (302) is kept for a section that is switched off for a while; none is at the moment.
export const TEMPORARY_STATIC = {};
export const TEMPORARY_PREFIXES = {};

export const LEGACY_STATIC = {
  '/01_about_00.html':          '/about/',
  '/02_publications_00.html':   '/publications/',
  '/02_publication_00_01.html': '/publications/justice-behind-the-walls/', // pop-up blurb
  '/02_publication_00_02.html': '/publications/prisoners-of-isolation/',   // pop-up blurb
  '/04_gallery_00.html':        '/gallery/',
  '/04_gallery_01_01.html':     '/gallery/bc-penitentiary/',   // BC Penitentiary
  '/04_gallery_01_02.html':     '/gallery/kent/',              // Kent Institution
  '/04_gallery_01_03.html':     '/gallery/matsqui/',           // Matsqui Institution
  '/04_gallery_01_04.html':     '/gallery/people/',            // People
  '/04_gallery_01_05.html':     '/gallery/red-road/',          // The Red Road
  '/03_voices_02_01.html':      '/gallery/aboriginal-murals/', // Voices > Art > Aboriginal Murals (moved to the Gallery)
  '/voices/art/aboriginal-murals/': '/gallery/aboriginal-murals/', // the same page on the rebuilt site while Voices was staged
  '/voices/art/aboriginal-murals':  '/gallery/aboriginal-murals/',
  '/voices/art/':               '/gallery/aboriginal-murals/', // the Art group held only the murals
  '/voices/art':                '/gallery/aboriginal-murals/',
  '/03_voices_00.html':         '/gallery/voices/',            // Voices index
  '/03_voices_01_01_00.html':   '/gallery/voices/churchill/',  // Words > Speech - Churchill (and its continuation pages)
  '/03_voices_01_01_01.html':   '/gallery/voices/churchill/',
  '/03_voices_01_01_02.html':   '/gallery/voices/churchill/',
  '/03_voices_01_02_00.html':   '/gallery/voices/harpine/',    // Words > Poem - Harpine
  '/03_voices_01_03_00.html':   '/gallery/voices/gallant/',    // Words > Poems - Gallant (and its continuation pages)
  '/03_voices_01_03_01.html':   '/gallery/voices/gallant/',
  '/03_voices_01_03_02.html':   '/gallery/voices/gallant/',
  '/voices/':                   '/gallery/voices/',
  '/voices':                    '/gallery/voices/',
  '/voices/words/churchill/':   '/gallery/voices/churchill/',
  '/voices/words/churchill':    '/gallery/voices/churchill/',
  '/voices/words/harpine/':     '/gallery/voices/harpine/',
  '/voices/words/harpine':      '/gallery/voices/harpine/',
  '/voices/words/gallant/':     '/gallery/voices/gallant/',
  '/voices/words/gallant':      '/gallery/voices/gallant/',
  '/04_gallery_video_01_01.html': '/gallery/video/',          // Hanson interview: index
  '/04_gallery_video_01_02.html': '/gallery/video/#part-1',   // Parts 01-04 were one page each
  '/04_gallery_video_01_03.html': '/gallery/video/#part-2',
  '/04_gallery_video_01_04.html': '/gallery/video/#part-3',
  '/04_gallery_video_01_05.html': '/gallery/video/#part-4',
  '/05_resources_00.html':      '/resources/',
  '/05_resources_01_01.html':   '/resources/', // link categories 1–8: one Links section now
  '/05_resources_01_02.html':   '/resources/',
  '/05_resources_01_03.html':   '/resources/',
  '/05_resources_01_04.html':   '/resources/',
  '/05_resources_01_05.html':   '/resources/',
  '/05_resources_01_06.html':   '/resources/',
  '/05_resources_01_07.html':   '/resources/',
  '/05_resources_01_08.html':   '/resources/',
  '/05_resources_02_01.html':   '/resources/case-law/',
  '/05_resources_02_02.html':   '/resources/', // appendices list; A–C are on the Resources page
  '/05_resources_02_03.html':   '/resources/west-coast-newsletter/',
  '/07_contact_00.asp':         '/contact/',
  '/news.asp':                  '/',           // News section dropped
  '/resources/arbour_report/arbour_rpt.htm': '/resources/arbour-report/',
};

// Navigation-only index pages (sector indexes, book roots).
const NAV_CIDS = {
  '1':   '/publications/justice-behind-the-walls/',
  '6':   '/publications/justice-behind-the-walls/',
  '16':  '/publications/justice-behind-the-walls/',
  '51':  '/publications/justice-behind-the-walls/',
  '111': '/publications/justice-behind-the-walls/',
  '184': '/publications/justice-behind-the-walls/',
  '253': '/publications/justice-behind-the-walls/',
  '760': '/publications/prisoners-of-isolation/',
  '761': '/publications/prisoners-of-isolation/', // old "Preface" index: no Preface text exists
};

function extractField(fm, field) {
  const m = fm.match(new RegExp(`^${field}:\\s*(?:'([^']*)'|"([^"]*)"|(.+?)\\s*$)`, 'm'));
  return m ? (m[1] ?? m[2] ?? m[3] ?? '').trim() : '';
}

/**
 * Structural child links of each old index page (links WITHOUT a pid; pid-bearing
 * links are prev/next neighbours that can belong to other chapters). Derived from
 * output/content_map.json when the scraper folder is present and cached in
 * scripts/data/cid-children.json so builds from a plain git checkout (no scraper
 * output) produce identical redirects.
 */
async function loadChildren() {
  try {
    const cm = JSON.parse(await readFile(CONTENT_MAP, 'utf8'));
    const out = {};
    for (const p of Object.values(cm.pages)) {
      if (p.cid == null || p.pid != null) continue;
      out[String(p.cid)] = (p.book_links ?? []).filter(l => l[1] == null).map(l => String(l[0]));
    }
    const sorted = Object.fromEntries(Object.entries(out).sort((a, b) => Number(a[0]) - Number(b[0])));
    const json = JSON.stringify(sorted, null, 1) + '\n';
    const prev = await readFile(CHILDREN_JSON, 'utf8').catch(() => '');
    if (prev !== json) await writeFile(CHILDREN_JSON, json);
    return sorted;
  } catch {
    return JSON.parse(await readFile(CHILDREN_JSON, 'utf8'));
  }
}

/** One normalised record per content MDX file (same shape src/lib/books.ts builds). */
export async function readEntries(mdxDir) {
  const files = await readdir(mdxDir).catch(() => []);
  const entries = [];
  const allCids = [];
  for (const file of files.filter(f => f.endsWith('.mdx'))) {
    const content = await readFile(join(mdxDir, file), 'utf8');
    const fmMatch = content.match(/^---\n([\s\S]*?)\n---/);
    if (!fmMatch) continue;
    const fm = fmMatch[1];
    const cid = fm.match(/^cid:\s*(\d+)/m)?.[1];
    if (cid) allCids.push(cid);
    const chapter = extractField(fm, 'chapter');
    entries.push({
      cid,
      book: extractField(fm, 'book'),
      sector_number: fm.match(/^sector_number:\s*(\d+)/m)?.[1] ?? null,
      chapter_number: fm.match(/^chapter_number:\s*(\d+)/m)?.[1] ?? null,
      chapter_title: extractField(fm, 'chapter_title') || chapter.replace(/^Chapter\s+\d+\s*[:.\-]?\s*/, ''),
      chapter_slug: extractField(fm, 'chapter_slug'),
      subsection_slug: extractField(fm, 'subsection_slug'),
      subsection_title: extractField(fm, 'subsection_title'),
      subsection_number: fm.match(/^subsection_number:\s*(\d+)/m)?.[1] ?? 0,
    });
  }
  return { entries, allCids };
}

export async function buildRedirectMaps({ mdxDir, caseLawDir }) {
  const { entries, allCids } = await readEntries(mdxDir);

  // URLs come from the same structure module the pages use (src/lib/book-structure.mjs)
  const cidMap = { ...NAV_CIDS };
  const chapterByCid = new Map();   // cid → chapter-page URL
  const mergedPaths = {};           // every previous chapter / sub-section URL → current URL
  const merged = [];
  for (const slug of Object.keys(BOOKS)) {
    const book = buildBook(slug, entries);
    for (const [cid, url] of book.urlByCid) cidMap[cid] = url;
    for (const c of book.chapters) {
      for (const cid of [c.bodyCid, ...c.subs.map(x => x.cid), ...(c.pages ?? []).map(x => x.cid)]) {
        if (cid != null) chapterByCid.set(String(cid), c.url);
      }
    }
    for (const m of book.merged) merged.push(m);
  }

  // Every URL a chapter or sub-section had before the slug change (recorded in
  // scripts/data/legacy-urls.json) → its current URL, in one hop. The old
  // "Preface" index page now goes to the book's contents page.
  const legacy = JSON.parse(readFileSync(join(__dirname, '../data/legacy-urls.json'), 'utf8'));
  const POI = BOOKS['prisoners-of-isolation'].url;
  for (const [oldUrl, cid] of Object.entries(legacy.chapters)) {
    const target = oldUrl === `${POI}preface/` ? POI : chapterByCid.get(String(cid));
    if (target && target !== oldUrl) mergedPaths[oldUrl.toLowerCase()] = target;
  }
  for (const [oldUrl, cid] of Object.entries(legacy.pages)) {
    const target = cidMap[cid];
    if (target && target !== oldUrl) mergedPaths[oldUrl.toLowerCase()] = target;
  }

  // Chapter slugs renamed after URLs were published (scripts/data/slug-renames.json): the old
  // chapter URL and each of its sub-section URLs → the new one, in one hop.
  const renames = JSON.parse(readFileSync(join(__dirname, '../data/slug-renames.json'), 'utf8'));
  for (const { from, to } of renames) {
    for (const url of new Set([...chapterByCid.values(), ...Object.values(cidMap)])) {
      if (url.startsWith(to)) mergedPaths[(from + url.slice(to.length)).toLowerCase()] = url;
    }
  }

  // Index-only CIDs: old TOC nodes with no body text. Redirect to the chapter
  // that most of the page's structural children belong to, resolved in passes
  // (a sub-section index lists its chapter index as a child, which may itself
  // only resolve via its own routed children). CID 263 is the old "Conclusion"
  // index node (children 1 and 744); 744 is the Conclusion text, so 263 →
  // /conclusion/. Falls back to the book index.
  const children = await loadChildren();
  const bookRoot = (cid) => Number(cid) >= 760
    ? '/publications/prisoners-of-isolation/'
    : '/publications/justice-behind-the-walls/';
  const resolvedIndex = new Map();
  // Also cover index pages that exist in the old site graph but were never
  // written to MDX (e.g. 761, 764, 795: POI Preface / Chapter 1 / Chapter 7 indexes).
  const knownCids = new Set([...allCids, ...Object.keys(children)]);
  const pending = [...knownCids].filter(c => !cidMap[c]).sort((a, b) => Number(a) - Number(b));
  for (let changed = true; changed;) {
    changed = false;
    for (const cid of pending) {
      if (resolvedIndex.has(cid)) continue;
      const counts = new Map();
      for (const child of children[cid] ?? []) {
        if (child === cid) continue;
        const ch = chapterByCid.get(child) ?? resolvedIndex.get(child);
        if (ch) counts.set(ch, (counts.get(ch) ?? 0) + 1);
      }
      const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      if (best) { resolvedIndex.set(cid, best); changed = true; }
    }
  }
  const indexOnly = [];
  for (const cid of pending) {
    cidMap[cid] = resolvedIndex.get(cid) ?? bookRoot(cid);
    indexOnly.push(cid);
    if (!resolvedIndex.has(cid)) console.warn(`redirect-maps: cid ${cid} unresolved, using book index`);
  }

  // Old case-law / appendix file names → new page. Keys: lower-cased base name
  // without extension.
  const fileMap = {};
  for (const f of (await readdir(caseLawDir).catch(() => [])).filter(f => f.endsWith('.json'))) {
    const d = JSON.parse(await readFile(join(caseLawDir, f), 'utf8'));
    if (d.source_file && d.slug) {
      fileMap[d.source_file.replace(/\.txt$/i, '').toLowerCase()] = `/resources/case-law/${d.slug}/`;
    }
  }
  for (const x of ['a', 'b', 'c']) fileMap[`appendix_${x}`] = `/resources/appendices/appendix-${x}/`;

  return { cidMap, fileMap, legacyStatic: LEGACY_STATIC, temporaryStatic: TEMPORARY_STATIC, temporaryPrefixes: TEMPORARY_PREFIXES, indexOnly, mergedPaths, merged };
}

/**
 * Resolve one old-site URL (path + optional query/hash; the host is already
 * stripped) to a new-site URL, or null if there is no mapping.
 */
export function resolveOldUrl(pathAndQuery, { cidMap, fileMap, legacyStatic }) {
  let u;
  try { u = new URL(pathAndQuery || '/', 'http://old.invalid'); } catch { return null; }
  const path = u.pathname.toLowerCase();
  const withHash = (dest) => (u.hash && !dest.includes('#') ? dest + u.hash : dest);

  if (path === '/' || path === '/index.html') return withHash('/');
  if (path === '/book.asp') {
    const dest = cidMap[u.searchParams.get('cid')];
    return dest ? withHash(dest) : null;
  }
  if (path === '/05_resources_pop.asp') {
    const name = (u.searchParams.get('filename') || '').split('/').pop().replace(/\.txt$/i, '').toLowerCase();
    return fileMap[name] ? withHash(fileMap[name]) : null;
  }
  if (legacyStatic[path]) return withHash(legacyStatic[path]);
  const m = path.match(/^\/resources\/(?:case_law|appendices)\/([^/]+)\.txt$/);
  if (m && fileMap[m[1]]) return withHash(fileMap[m[1]]);
  // Hosted files that keep their old path (PDFs under public/resources/…).
  if (u.pathname.startsWith('/resources/') && existsSync(join(PUBLIC_DIR, u.pathname))) return u.pathname + u.hash;
  return null;
}
