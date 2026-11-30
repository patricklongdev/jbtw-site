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

const __dirname = dirname(fileURLToPath(import.meta.url));
const CONTENT_MAP = join(__dirname, '../../../jbtw-scraper/output/content_map.json');
const CHILDREN_JSON = join(__dirname, '../data/cid-children.json');
export const PUBLIC_DIR = join(__dirname, '../../public');

// Legacy static pages → new equivalents (keys lower-cased, path only).
//
// HELD — no redirect yet, target pages don't exist (see CLAUDE.md):
//   /04_gallery_video_01_01.html   Hanson interview (video)
//   /04_gallery_video_01_02.html   second video page
//   /03_voices_00.html             Voices index
//   /03_voices_01_01_00.html       Churchill speech
//   /03_voices_01_02_00.html       Harpine poem
//   /03_voices_01_03_00.html       Gallant poems
//   /03_voices_02_01.html          Aboriginal murals
export const LEGACY_STATIC = {
  '/01_about_00.html':          '/about/',
  '/02_publications_00.html':   '/publications/',
  '/02_publication_00_01.html': '/publications/justice-behind-the-walls/', // pop-up blurb
  '/02_publication_00_02.html': '/publications/prisoners-of-isolation/',   // pop-up blurb
  '/04_gallery_00.html':        '/gallery/',
  '/04_gallery_01_01.html':     '/gallery/#bc_pen',    // BC Penitentiary
  '/04_gallery_01_02.html':     '/gallery/#kent',      // Kent Institution
  '/04_gallery_01_03.html':     '/gallery/#matsqui',   // Matsqui Institution
  '/04_gallery_01_04.html':     '/gallery/#people',    // People
  '/04_gallery_01_05.html':     '/gallery/#red_road',  // The Red Road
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

export async function buildRedirectMaps({ mdxDir, caseLawDir }) {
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
    const book = extractField(fm, 'book');
    const sectorNum = fm.match(/^sector_number:\s*(\d+)/m)?.[1];
    const chapterSlug = extractField(fm, 'chapter_slug');
    const subsectionSlug = extractField(fm, 'subsection_slug');
    if (!cid || !book || !chapterSlug || !subsectionSlug) continue;
    entries.push({ cid, book, sectorNum, chapterSlug, subsectionSlug });
  }

  // Count subsections per chapter to distinguish single vs. multi-subsection URLs
  const chapterSubcounts = new Map();
  for (const e of entries) {
    const key = `${e.book}::${e.chapterSlug}`;
    chapterSubcounts.set(key, (chapterSubcounts.get(key) ?? 0) + 1);
  }

  function buildUrl(e) {
    const isSingle = (chapterSubcounts.get(`${e.book}::${e.chapterSlug}`) ?? 1) === 1;
    if (e.book === 'justice-behind-the-walls') {
      const base = '/publications/justice-behind-the-walls';
      if (e.chapterSlug === 'introduction') return `${base}/introduction/${e.subsectionSlug}/`;
      if (e.chapterSlug === 'conclusion')   return `${base}/conclusion/`;
      if (isSingle) return `${base}/sector-${e.sectorNum}/chapter-${e.chapterSlug}/`;
      return `${base}/sector-${e.sectorNum}/chapter-${e.chapterSlug}/${e.subsectionSlug}/`;
    }
    const base = '/publications/prisoners-of-isolation';
    if (e.chapterSlug === 'preface') return `${base}/preface/${e.subsectionSlug}/`;
    if (isSingle) return `${base}/chapter-${e.chapterSlug}/`;
    return `${base}/chapter-${e.chapterSlug}/${e.subsectionSlug}/`;
  }

  // Chapter-level URL (the chapter page is always a valid landing page).
  function buildChapterUrl(e) {
    if (e.book === 'justice-behind-the-walls') {
      const base = '/publications/justice-behind-the-walls';
      if (e.chapterSlug === 'introduction') return `${base}/introduction/`;
      if (e.chapterSlug === 'conclusion')   return `${base}/conclusion/`;
      return `${base}/sector-${e.sectorNum}/chapter-${e.chapterSlug}/`;
    }
    const base = '/publications/prisoners-of-isolation';
    if (e.chapterSlug === 'preface') return `${base}/preface/`;
    return `${base}/chapter-${e.chapterSlug}/`;
  }

  const cidMap = { ...NAV_CIDS };
  for (const e of entries) cidMap[e.cid] = buildUrl(e);
  const chapterByCid = new Map(entries.map(e => [e.cid, buildChapterUrl(e)]));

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

  return { cidMap, fileMap, legacyStatic: LEGACY_STATIC, indexOnly };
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
