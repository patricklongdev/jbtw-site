/**
 * Reads all MDX frontmatter in src/content/chapters/ and generates worker.js,
 * the Cloudflare Worker that serves 301 redirects from old-site URLs:
 *   /book.asp?cid=N[&pid=M]                   → new book/chapter/sub-section page
 *   /05_resources_pop.asp?filename=...        → case law / appendix page
 *   /resources/case_law/X.txt (direct)        → case law page
 *   /01_about_00.html, /news.asp, ...         → new equivalents (LEGACY_STATIC)
 *
 * Query-string matching is not supported by static redirect files, hence a
 * Worker. Anything not matched falls through to static assets (and the 404).
 *
 * Each routed CID maps to its specific sub-section URL, so ?cid=12 lands on
 * the right page rather than a TOC. `pid` is deliberately ignored: chapters
 * that were paginated on the old site are stitched into one page here, so
 * every pid for a CID resolves to that same page.
 *
 * Index-only CIDs (old TOC nodes with no body text) are resolved to the
 * nearest chapter page using the child links recorded in
 * output/content_map.json; see resolveIndexCid().
 */
import { readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const MDX_DIR = join(__dirname, '../src/content/chapters');
const WORKER_OUT = join(__dirname, '../worker.js');
const CASE_LAW_DIR = join(__dirname, '../src/content/case-law');
const CONTENT_MAP = join(__dirname, '../../output/content_map.json');

function extractField(fm, field) {
  const m = fm.match(new RegExp(`^${field}:\\s*(?:'([^']*)'|"([^"]*)"|(.+?)\\s*$)`, 'm'));
  return m ? (m[1] ?? m[2] ?? m[3] ?? '').trim() : '';
}

const files = await readdir(MDX_DIR).catch(() => []);

// First pass: collect all entries and count subsections per chapter
const entries = [];
const allCids = [];
for (const file of files.filter(f => f.endsWith('.mdx'))) {
  const content = await readFile(join(MDX_DIR, file), 'utf8');
  const fmMatch = content.match(/^---\n([\s\S]*?)\n---/);
  if (!fmMatch) continue;
  const fm = fmMatch[1];

  const cid            = fm.match(/^cid:\s*(\d+)/m)?.[1];
  if (cid) allCids.push(cid);
  const book           = extractField(fm, 'book');
  const sectorNum      = fm.match(/^sector_number:\s*(\d+)/m)?.[1];
  const chapterSlug    = extractField(fm, 'chapter_slug');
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
  } else {
    const base = '/publications/prisoners-of-isolation';
    if (e.chapterSlug === 'preface') return `${base}/preface/${e.subsectionSlug}/`;
    if (isSingle) return `${base}/chapter-${e.chapterSlug}/`;
    return `${base}/chapter-${e.chapterSlug}/${e.subsectionSlug}/`;
  }
}

// Build CID map: cid string → new URL
const cidMap = {};

// Navigation-only index pages (no body content — redirect to book index)
const navCids = {
  '1':   '/publications/justice-behind-the-walls/',
  '6':   '/publications/justice-behind-the-walls/',
  '16':  '/publications/justice-behind-the-walls/',
  '51':  '/publications/justice-behind-the-walls/',
  '111': '/publications/justice-behind-the-walls/',
  '184': '/publications/justice-behind-the-walls/',
  '253': '/publications/justice-behind-the-walls/',
  '760': '/publications/prisoners-of-isolation/',
};
Object.assign(cidMap, navCids);

for (const e of entries) {
  cidMap[e.cid] = buildUrl(e);
}

// Chapter-level URL for an entry (ignores single/multi sub-section distinction,
// because the chapter page itself is always a valid landing page).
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
const chapterByCid = new Map(entries.map(e => [e.cid, buildChapterUrl(e)]));

// Index-only CIDs: old TOC nodes with no body text, so no page of their own.
// The old page linked to its children; redirect to the chapter that most of
// its (routed) children belong to. Falls back to the book index.
// Special case: CID 263 is the old "Conclusion" index node (children: 1, 744);
// the Conclusion text itself is CID 744 and is already routed, so 263 resolves
// to /conclusion/ via this same rule.
let contentMap = { pages: {} };
try { contentMap = JSON.parse(await readFile(CONTENT_MAP, 'utf8')); } catch {}
// Structural children only: links WITHOUT a pid. Links carrying a pid are
// prev/next neighbours that can belong to a different chapter, so they are
// ignored when deciding where an index page belongs.
const childCidsByCid = new Map();
for (const p of Object.values(contentMap.pages)) {
  if (p.cid == null || p.pid != null) continue;
  childCidsByCid.set(String(p.cid), (p.book_links ?? []).filter(l => l[1] == null).map(l => String(l[0])));
}

const bookRoot = (cid) => Number(cid) >= 760
  ? '/publications/prisoners-of-isolation/'
  : '/publications/justice-behind-the-walls/';

// Resolve in passes: a sub-section index (e.g. cid 25) lists its chapter index
// (cid 24) as a child, and that one may itself only resolve via its own routed
// children, so resolved indexes feed later passes.
const resolvedIndex = new Map();
const pending = allCids.filter(c => !cidMap[c]);
for (let changed = true; changed;) {
  changed = false;
  for (const cid of pending) {
    if (resolvedIndex.has(cid)) continue;
    const counts = new Map();
    for (const child of childCidsByCid.get(cid) ?? []) {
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
  if (!resolvedIndex.has(cid)) console.warn(`generate-redirects: cid ${cid} unresolved, using book index`);
}

// Old case-law / appendix file names → new page (for ?filename= pop-ups and
// direct .txt links). Keys are lower-cased base names without extension.
const fileMap = {};
for (const f of (await readdir(CASE_LAW_DIR).catch(() => [])).filter(f => f.endsWith('.json'))) {
  const d = JSON.parse(await readFile(join(CASE_LAW_DIR, f), 'utf8'));
  if (d.source_file && d.slug) {
    fileMap[d.source_file.replace(/\.txt$/i, '').toLowerCase()] = `/resources/case-law/${d.slug}/`;
  }
}
for (const x of ['a', 'b', 'c']) fileMap[`appendix_${x}`] = `/resources/appendices/appendix-${x}/`;

// Legacy static pages → new equivalents (keys lower-cased).
// NOT YET MAPPED (new pages don't exist; map when built — see CLAUDE.md):
//   /03_voices_*.html   Voices (Words and Art, pop-ups)
//   /04_gallery_*.html  gallery sub-pages (photo sections / videos); only
//                       /04_gallery_00.html is known and mapped
const legacyStatic = {
  '/01_about_00.html':        '/about/',
  '/02_publications_00.html': '/publications/',
  '/02_publication_00_01.html': '/publications/justice-behind-the-walls/', // pop-up blurb
  '/02_publication_00_02.html': '/publications/prisoners-of-isolation/',   // pop-up blurb
  '/04_gallery_00.html':      '/gallery/',
  '/05_resources_00.html':    '/resources/',
  '/05_resources_01_01.html': '/resources/', // link categories 1–8: one Links section now
  '/05_resources_01_02.html': '/resources/',
  '/05_resources_01_03.html': '/resources/',
  '/05_resources_01_04.html': '/resources/',
  '/05_resources_01_05.html': '/resources/',
  '/05_resources_01_06.html': '/resources/',
  '/05_resources_01_07.html': '/resources/',
  '/05_resources_01_08.html': '/resources/',
  '/05_resources_02_01.html': '/resources/case-law/',
  '/05_resources_02_02.html': '/resources/',  // appendices list; A–C are on the Resources page
  '/05_resources_02_03.html': '/resources/west-coast-newsletter/',
  '/07_contact_00.asp':       '/contact/',
  '/news.asp':                '/',            // News section dropped
  '/resources/arbour_report/arbour_rpt.htm': '/resources/arbour-report/',
};

const fn = `// Auto-generated by scripts/generate-redirects.mjs — do not edit by hand
const CID_MAP = ${JSON.stringify(cidMap, null, 2)};
const FILE_MAP = ${JSON.stringify(fileMap, null, 2)};
const LEGACY_STATIC = ${JSON.stringify(legacyStatic, null, 2)};

function redirect(url, dest) {
  return Response.redirect(new URL(dest, url).toString(), 301);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.toLowerCase();

    if (path === '/book.asp') {
      const dest = CID_MAP[url.searchParams.get('cid')];
      if (dest) return redirect(url, dest);
    } else if (path === '/05_resources_pop.asp') {
      const name = (url.searchParams.get('filename') || '').split('/').pop().replace(/\\.txt$/i, '').toLowerCase();
      if (FILE_MAP[name]) return redirect(url, FILE_MAP[name]);
    } else if (LEGACY_STATIC[path]) {
      return redirect(url, LEGACY_STATIC[path]);
    } else {
      const m = path.match(/^\\/resources\\/(?:case_law|appendices)\\/([^/]+)\\.txt$/);
      if (m && FILE_MAP[m[1]]) return redirect(url, FILE_MAP[m[1]]);
    }
    return env.ASSETS.fetch(request);
  },
};
`;

await writeFile(WORKER_OUT, fn);
console.log(`generate-redirects: ${Object.keys(cidMap).length} CID mappings (${indexOnly.length} index-only resolved to chapters), ${Object.keys(fileMap).length} file mappings, ${Object.keys(legacyStatic).length} legacy static → worker.js`);
