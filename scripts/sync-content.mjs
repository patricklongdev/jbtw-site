/**
 * Copies scraped MDX files from output/mdx/ into src/content/chapters/,
 * sanitizing bare `<` characters that aren't valid HTML/JSX tags so MDX
 * doesn't choke on OCR artifacts like `fO<xl`.
 *
 * The scraper's output/mdx/ is the CANONICAL book text; src/content/chapters/ is a generated copy that this script
 * overwrites on every build. To catch edits made in the copy, the sha256 of every file this script wrote is kept in
 * src/content/chapters/_sync-manifest.json (committed). Before doing anything, each file in the copy is checked
 * against it: a file that differs from what the last sync wrote (or is not in the manifest) was edited outside the sync,
 * and the build FAILS, naming the files (override with SYNC_ALLOW_DRIFT=1 to overwrite them). This check needs no scraper
 * folder, so it also runs on a plain git checkout / CI. `--check` additionally fails when the copy is stale relative to
 * output/mdx/ (nothing is written).
 */
import { readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildRedirectMaps, resolveOldUrl } from './lib/redirect-maps.mjs';
import { normTitle, similarity } from '../src/lib/book-structure.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const SOURCE = join(__dirname, '../../jbtw-scraper/output/mdx');
const DEST = join(__dirname, '../src/content/chapters');

await mkdir(DEST, { recursive: true });

const MANIFEST = join(DEST, '_sync-manifest.json');
const CHECK_ONLY = process.argv.includes('--check');
const ALLOW_DRIFT = process.env.SYNC_ALLOW_DRIFT === '1';
const sha = (text) => createHash('sha256').update(text).digest('hex');

// 1. Was anything in the generated copy edited by hand since the last sync?
{
  let manifest = null;
  try { manifest = JSON.parse(await readFile(MANIFEST, 'utf8')); } catch { /* none yet */ }
  const present = (await readdir(DEST)).filter((f) => f.endsWith('.mdx'));
  if (!manifest) {
    console.warn('sync-content: no _sync-manifest.json, so edits in src/content/chapters/ cannot be detected this run');
  } else {
    const drift = [];
    for (const f of present) {
      const h = sha(await readFile(join(DEST, f), 'utf8'));
      if (!(f in manifest)) drift.push(`${f}  (not produced by the sync)`);
      else if (manifest[f] !== h) drift.push(`${f}  (differs from what the sync wrote)`);
    }
    for (const f of Object.keys(manifest)) if (!present.includes(f)) drift.push(`${f}  (deleted from the copy)`);
    if (drift.length) {
      const msg = `\nsync-content: ${drift.length} file(s) in src/content/chapters/ were changed outside the sync:\n  ${drift.slice(0, 25).join('\n  ')}\n` +
        `src/content/chapters/ is a GENERATED copy of jbtw-scraper/output/mdx/ and is overwritten on every build. Make the edit in output/mdx/ ` +
        `(record it in corrections.csv or manual-edits.csv) and re-run the sync. SYNC_ALLOW_DRIFT=1 overwrites these files anyway.\n`;
      if (ALLOW_DRIFT) console.warn(msg + 'SYNC_ALLOW_DRIFT=1 set: continuing and overwriting.');
      else { console.error(msg); process.exit(1); }
    }
  }
}

const files = await readdir(SOURCE).catch(() => {
  console.warn('sync-content: jbtw-scraper/output/mdx/ not found — skipping');
  process.exit(0);
});

// Old-domain links in content are rewritten with the SAME maps the redirect
// Worker uses (scripts/lib/redirect-maps.mjs): one source of truth.
const redirectMaps = await buildRedirectMaps({
  mdxDir: SOURCE,
  caseLawDir: join(__dirname, '../../jbtw-scraper/output/case-law-data'),
});
const OLD_DOMAIN_RE = /https?:\/\/(?:www\.)?justicebehindthewalls\.net(\/[^\s)<>"'\]]*)?/gi;
const linkStats = { rewritten: 0, unmapped: [] };
let currentFile = '';

function rewriteOldDomainLinks(body) {
  return body.replace(OLD_DOMAIN_RE, (match, pathAndQuery) => {
    const dest = resolveOldUrl(pathAndQuery ?? '/', redirectMaps);
    if (dest) { linkStats.rewritten++; return dest; }
    linkStats.unmapped.push({ file: currentFile, url: match });
    return match;
  });
}

const HTML_TAGS = new Set([
  'a','abbr','address','area','article','aside','audio','b','base','bdi','bdo',
  'blockquote','body','br','button','canvas','caption','cite','code','col',
  'colgroup','data','datalist','dd','del','details','dfn','dialog','div','dl',
  'dt','em','embed','fieldset','figcaption','figure','footer','form','h1','h2',
  'h3','h4','h5','h6','head','header','hr','html','i','iframe','img','input',
  'ins','kbd','label','legend','li','link','main','map','mark','menu','meta',
  'meter','nav','noscript','object','ol','optgroup','option','output','p',
  'picture','pre','progress','q','rp','rt','ruby','s','samp','script','section',
  'select','small','source','span','strong','style','sub','summary','sup',
  'table','tbody','td','template','textarea','tfoot','th','thead','time',
  'title','tr','track','u','ul','var','video','wbr',
]);

function extractSubsectionSlug(frontmatter) {
  const m = frontmatter.match(/^subsection_slug:\s*(?:'([^']*)'|"([^"]*)"|(.+?)\s*$)/m);
  return m ? (m[1] ?? m[2] ?? m[3] ?? '').trim() : '';
}

function slugify(text) {
  return text.toLowerCase().replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, '-').replace(/-+/g, '-').trim();
}

function stripLeadingArticle(slug) {
  return slug.replace(/^(?:a|an|the)-/, '');
}

function stripMatchingHeadings(body, subsectionSlug) {
  if (!subsectionSlug) return body;
  // Strip section-title headings repeated at the top of each scraped page.
  // Also strips an immediately-following ALL-CAPS line (orphaned second line of
  // a wrapped heading, e.g. "CANADA'S 'RADICAL' REFORM" after the ## line).
  // Comparison uses the first 30 slug chars to tolerate OCR variants like
  // "isoolation" vs "isolation". Leading articles (a/an/the) are stripped
  // before comparing to handle cases like slug "a-tuesday-..." vs heading "Tuesday...".
  const normalizedSubSlug = stripLeadingArticle(subsectionSlug);
  // Strip ALL occurrences of the subsection heading throughout the body.
  // Multi-page chapters stitched by the scraper repeat the heading at each
  // page boundary — every instance is redundant because the layout renders
  // the title as h1. The continuation group catches wrapped tails like
  // "v. THE QUEEN" (lowercase abbreviation) or ALL-CAPS second lines.
  let result = body.replace(
    /^([ \t]*#{1,3}[ \t]+.+\r?\n?)([A-Z][^a-z\n]*\r?\n|[a-z]\.[^a-z\n]*\r?\n)?/gm,
    (match, headingLine, continuationLine) => {
      const headingText = headingLine.replace(/^[ \t]*#{1,3}[ \t]+/, '').replace(/\r?\n$/, '').trim();
      const headingSlug = stripLeadingArticle(slugify(headingText));
      const compareLen = Math.min(headingSlug.length, normalizedSubSlug.length, 30);
      if (compareLen < 15) return match;
      if (headingSlug.slice(0, compareLen) !== normalizedSubSlug.slice(0, compareLen)) return match;
      return ''; // strip heading + optional ALL-CAPS continuation line
    }
  );

  return result;
}


// The page template renders "Chapter N" + the title as a label and an <h1>, so any
// heading at the very top of a body that just repeats the chapter / page title is
// redundant. Strips leading lines that are a markdown heading, an ALL-CAPS line, or
// an ordered-list item (e.g. "7. The Case for ..." was a heading parsed as a list)
// AND match the chapter title, "Chapter N", "N. title" or the page title (exactly,
// as a truncation, or near-identically). Stops at the first line that isn't one.
function frontmatterField(fm, key) {
  const m = fm.match(new RegExp(`^${key}:\\s*(?:'((?:[^']|'')*)'|"((?:[^"\\\\]|\\\\.)*)"|(.+?))\\s*$`, 'm'));
  if (!m) return '';
  const v = m[1] !== undefined ? m[1].replace(/''/g, "'") : m[2] !== undefined ? m[2].replace(/\\"/g, '"') : m[3];
  return v === 'null' ? '' : v;
}

function stripLeadingTitleBlock(body, frontmatter) {
  const chTitle = frontmatterField(frontmatter, 'chapter_title');
  const num = frontmatterField(frontmatter, 'chapter_number');
  const subTitle = frontmatterField(frontmatter, 'subsection_title');
  const cands = [
    chTitle, subTitle,
    num && `Chapter ${num} ${chTitle}`, num && `${num} ${chTitle}`, num && `Chapter ${num}`,
    num && `Chapter ${num} ${subTitle}`,
  ].filter(Boolean).map(normTitle).filter(Boolean);
  if (!cands.length) return body;

  const matches = (t) => {
    const n = normTitle(t);
    if (!n) return false;
    const toks = n.split(' ');
    return cands.some(c => {
      if (c === n || (n.length >= 5 && c.startsWith(n)) || similarity(c, n) >= 0.85) return true;
      // a wrapped heading whose words all appear in the title (tolerates typos elsewhere in it)
      const ct = new Set(c.split(' '));
      return toks.length >= 3 && toks.filter(w => ct.has(w)).length / toks.length >= 0.85;
    });
  };

  const lines = body.split('\n');
  let i = 0;
  let acc = '';          // text of the title lines removed so far (a wrapped title spans lines)
  let adjacent = false;  // no blank line since the last removed line
  while (i < lines.length) {
    const t = lines[i].trim();
    if (!t) { adjacent = false; i++; continue; }
    const heading = /^#{1,6}\s+\S/.test(t);
    const ordered = /^\d+\.\s+\S/.test(t);
    const caps = /[A-Z]/.test(t) && !/[a-z]/.test(t) && t.length >= 3;
    const text = t.replace(/^#{1,6}\s+/, '').replace(/^\d+\.\s+/, '');
    if (heading || ordered || caps) {
      if (!(matches(text) || matches(t.replace(/^#{1,6}\s+/, '')))) break;
    } else if (acc && adjacent && text.split(/\s+/).length <= 12 && matches(`${acc} ${text}`)) {
      // plain continuation of a wrapped title ("...Entrenchment" / "of Prisoner's Rights")
    } else break;
    acc = `${acc} ${text}`.trim();
    adjacent = true;
    lines.splice(i, 1);
  }
  return lines.join('\n').replace(/^\s*\n/, '');
}

function stripTopCapsFragments(body) {
  // Some scraped pages have bare ALL-CAPS title/navigation lines at the very
  // top of the body (chapter titles, breadcrumb echoes) that aren't wrapped in
  // a markdown heading. Strip any run of ALL-CAPS-only lines (no lowercase) that
  // appear before the first prose paragraph or markdown heading.
  const lines = body.split('\n');
  let i = 0;
  while (i < lines.length) {
    const line = lines[i].trim();
    if (!line) { i++; continue; }                        // skip blank lines
    if (!/[a-z]/.test(line) && line.length >= 10 && !line.startsWith('#')) {
      lines.splice(i, 1);                                // remove ALL-CAPS line
      while (i < lines.length && !lines[i].trim()) lines.splice(i, 1); // and following blanks
    } else {
      break;                                             // first prose/heading — stop
    }
  }
  return lines.join('\n');
}

function deduplicateParagraphs(body) {
  // Multi-page chapters were stitched by the scraper, sometimes duplicating
  // paragraphs that appeared at a page boundary. Remove any paragraph whose
  // first 120 characters match one already seen earlier in the same file.
  // Only considers substantive paragraphs (> 80 chars) to avoid false positives
  // on short headings or single-line fragments.
  const blocks = body.split(/(\n{2,})/); // split preserving separators
  const seen = new Set();
  const result = [];

  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    // Odd-indexed entries are the separators (\n\n etc.) — always keep them
    if (i % 2 === 1) {
      result.push(block);
      continue;
    }
    const text = block.trim();
    if (text.length > 80) {
      const key = text.slice(0, 120);
      if (seen.has(key)) continue; // skip duplicate
      seen.add(key);
    }
    result.push(block);
  }

  return result.join('');
}

function sanitizeMdx(content) {
  const fmMatch = content.match(/^(---\n[\s\S]*?\n---\n)([\s\S]*)$/);
  if (!fmMatch) return content;
  const [, frontmatter, body] = fmMatch;

  const subsectionSlug = extractSubsectionSlug(frontmatter);
  // Body only: frontmatter `source_url` keeps pointing at the original page.
  const bodyStripped = stripMatchingHeadings(stripLeadingTitleBlock(rewriteOldDomainLinks(body), frontmatter), subsectionSlug);
  const bodyCleaned = stripTopCapsFragments(bodyStripped);
  const bodyDeduped = deduplicateParagraphs(bodyCleaned);

  // Escape `<` that appear mid-word only when NOT followed by a known HTML tag.
  // This catches OCR artifacts (fO<xl) but preserves real tags (behaviour<sup>).
  let sanitized = bodyDeduped.replace(/([A-Za-z0-9])<([A-Za-z][A-Za-z0-9]*)/g, (match, pre, tagName) => {
    if (HTML_TAGS.has(tagName.toLowerCase())) return match;
    return `${pre}&lt;${tagName}`;
  });

  // Search: footnote back-links ("↩") and the [n] reference markers are not content.
  sanitized = sanitized
    .replace(/<a href="#fnref-(\d+)"/g, '<a href="#fnref-$1" data-pagefind-ignore')
    .replace(/<sup id="fnref-(\d+)">/g, '<sup id="fnref-$1" data-pagefind-ignore>');

  // Editorial notes: MDX does not remap literal lowercase JSX tags, so the scraper's
  // <aside data-note="ID" data-date="March 2027"> becomes <AsideNote note="ID" date="March 2027">
  // (mapped to Aside.astro via Content components; the date attribute is optional).
  sanitized = sanitized
    .replace(/<aside data-note="([^"]*)"(?: data-date="([^"]*)")?>/g, (_, id, date) => `<AsideNote note="${id}"${date ? ` date="${date}"` : ''}>`)
    .replace(/<\/aside>/g, '</AsideNote>');

  // Escape bare { and } — MDX treats these as JS expression delimiters.
  // This content never uses JS expressions so all braces are OCR artifacts.
  sanitized = sanitized.replace(/\{/g, '&#123;').replace(/\}/g, '&#125;');

  return frontmatter + sanitized;
}

let copied = 0;
const newManifest = {};
const stale = [];
for (const file of files) {
  if (!file.endsWith('.mdx')) continue;
  const raw = await readFile(join(SOURCE, file), 'utf8');
  currentFile = file;
  const out = sanitizeMdx(raw);
  newManifest[file] = sha(out);
  if (CHECK_ONLY) {
    const have = await readFile(join(DEST, file), 'utf8').catch(() => null);
    if (have !== out) stale.push(file);
  } else {
    await writeFile(join(DEST, file), out, 'utf8');
  }
  copied++;
}
for (const f of (await readdir(DEST)).filter((x) => x.endsWith('.mdx') && !(x in newManifest))) {
  console.warn(`sync-content: ${f} in src/content/chapters/ has no source in output/mdx/ (stale; delete it)`);
  stale.push(f);
}
if (CHECK_ONLY) {
  if (stale.length) { console.error(`sync-content --check: ${stale.length} file(s) differ from a fresh sync of output/mdx/:\n  ${stale.slice(0, 25).join('\n  ')}`); process.exit(1); }
  console.log(`sync-content --check: ${copied} files identical to a fresh sync of output/mdx/`);
  process.exit(0);
}
await writeFile(MANIFEST, JSON.stringify(Object.fromEntries(Object.entries(newManifest).sort()), null, 1) + '\n', 'utf8');

console.log(`sync-content: ${copied} MDX files → src/content/chapters/`);
console.log(`sync-content: ${linkStats.rewritten} old-domain links rewritten, ${linkStats.unmapped.length} unmapped`);
for (const u of linkStats.unmapped) console.warn(`  unmapped: ${u.file}  ${u.url}`);

// Sync case-law JSON data files (lightweight data collection, avoids MDX compile overhead)
const CASE_LAW_SOURCE = join(__dirname, '../../jbtw-scraper/output/case-law-data');
const CASE_LAW_DEST = join(__dirname, '../src/content/case-law');
await mkdir(CASE_LAW_DEST, { recursive: true });

const caseFiles = await readdir(CASE_LAW_SOURCE).catch(() => []);
let caseCopied = 0;
for (const file of caseFiles) {
  if (!file.endsWith('.json')) continue;
  const raw = await readFile(join(CASE_LAW_SOURCE, file), 'utf8');
  await writeFile(join(CASE_LAW_DEST, file), raw, 'utf8');
  caseCopied++;
}
console.log(`sync-content: ${caseCopied} case-law JSON files → src/content/case-law/`);

// Sync appendix JSON data files
const APPENDIX_SOURCE = join(__dirname, '../../jbtw-scraper/output/appendix-data');
const APPENDIX_DEST = join(__dirname, '../src/content/appendices');
await mkdir(APPENDIX_DEST, { recursive: true });

const appendixFiles = await readdir(APPENDIX_SOURCE).catch(() => []);
let appendixCopied = 0;
for (const file of appendixFiles) {
  if (!file.endsWith('.json')) continue;
  const raw = await readFile(join(APPENDIX_SOURCE, file), 'utf8');
  await writeFile(join(APPENDIX_DEST, file), raw, 'utf8');
  appendixCopied++;
}
console.log(`sync-content: ${appendixCopied} appendix JSON files → src/content/appendices/`);

// Sync Arbour Report JSON data files
const ARBOUR_SOURCE = join(__dirname, '../../jbtw-scraper/output/arbour-data');
const ARBOUR_DEST = join(__dirname, '../src/content/arbour-report');
await mkdir(ARBOUR_DEST, { recursive: true });

const arbourFiles = await readdir(ARBOUR_SOURCE).catch(() => []);
let arbourCopied = 0;
for (const file of arbourFiles) {
  if (!file.endsWith('.json')) continue;
  const raw = await readFile(join(ARBOUR_SOURCE, file), 'utf8');
  await writeFile(join(ARBOUR_DEST, file), raw, 'utf8');
  arbourCopied++;
}
console.log(`sync-content: ${arbourCopied} Arbour Report JSON files → src/content/arbour-report/`);

// Photo widgets: thumbnails and full-size copies from jbtw-scraper/photos/originals (see build-photos.mjs)
const { buildPhotos } = await import('./build-photos.mjs');
await buildPhotos();
