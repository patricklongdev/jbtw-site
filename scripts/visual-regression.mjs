#!/usr/bin/env node
/**
 * Visual regression check: screenshot a set of representative pages at 1440 and 390 px, then compare two runs.
 *
 *   node scripts/visual-regression.mjs shoot <baseUrl> <outDir> [--baseline <dir>] [--concurrency N] [--only name,name]
 *   node scripts/visual-regression.mjs compare <baselineDir> <candidateDir> [--threshold 0.1] [--fail]
 *
 * `shoot` writes <outDir>/<page>-<width>.png (light) and <page>-<width>-dark.png (prefers-color-scheme: dark emulated),
 * full page, capped at MAX_HEIGHT so long chapters stay comparable.
 * `compare` lists every shot whose differing pixels exceed --threshold (percent of the image, default 0.1), writes diff
 * images to <candidateDir>/diff/ and a summary to <candidateDir>/diff/summary.md. A shot that exists in only one
 * run, or whose height changed, is always listed. With --fail the exit code is 1 when anything is listed.
 *
 * Browser: the system Chrome (playwright-core has no bundled browser). Set CHROME_PATH to use another one.
 * See CLAUDE.md "Visual regression" for the workflow (baseline = production).
 */
import { chromium } from 'playwright-core';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';
import { mkdirSync, readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';

const MAX_HEIGHT = 4500;
const WIDTHS = [1440, 390, 1024];
// 1024 (the two-column breakpoint) is shot only for pages whose layout changes there; the scrolled shots and the drawer stay at 1440 and 390.
const PAGES_1024 = ['home', 'publications'];
const SCHEMES = ['light', 'dark'];
const CHAPTER = '/publications/justice-behind-the-walls/sector-3/bringing-justice-to-the-disciplinary-process/';

// name → path. Chosen to cover each page template and every stylesheet area.
export const PAGES = [
  ['home', '/'],
  ['publications', '/publications/'],
  ['contents-jbtw', '/publications/justice-behind-the-walls/'],
  ['contents-poi', '/publications/prisoners-of-isolation/'],
  ['chapter-with-intro', '/publications/justice-behind-the-walls/sector-1/corrections-the-courts-and-the-constitution/'],
  ['chapter-list-only', CHAPTER],
  ['sub-footnotes', '/publications/justice-behind-the-walls/sector-1/corrections-the-courts-and-the-constitution/the-charter-of-rights-and-freedoms/'],
  ['sub-restored-note', CHAPTER + 'the-case-for-prisoner-representation/'],
  ['sub-photos', '/publications/justice-behind-the-walls/sector-4/administrative-segregation/mccann-v-the-queen-1975-the-cruel-and-unusual-punishment-case/'],   // (the two test photo widgets were removed on michael-photos; kept as a page with no widget)
  ['appendix', '/resources/appendices/appendix-a/'],
  ['case-law', '/resources/case-law/martineau/'],
  ['arbour', '/resources/arbour-report/'],
  ['resources', '/resources/'],
  ['gallery-landing', '/gallery/'],
  ['gallery-section', '/gallery/bc-penitentiary/'],
  ['sub-verse', '/publications/justice-behind-the-walls/sector-5/the-power-to-search-and-the-protection-of-privacy/the-values-of-a-barbarian-prince/'],   // verse blockquotes (cid 221)
  ['poi-footnotes', '/publications/prisoners-of-isolation/a-model-for-reform/the-criteria-for-segregation/'],   // PoI sub-section with footnotes: text, prev/next, then Notes
  ['poi-note-orphans', '/publications/prisoners-of-isolation/solitary-confinement-in-the-age-of-corrections/the-conditions-of-solitary-confinement/'],   // cid 772: footnotes incl. orphans (no back-link) and an author's note
  ['jbtw-april-20', '/publications/justice-behind-the-walls/sector-5/super-max-to-club-fed/april-20-the-wardens-response-to-the-rebuttal/'],   // cid 247: the April 20 text (was hidden by a slug clash with cid 248); long page with block quotations
  ['poi-hearing', '/publications/prisoners-of-isolation/a-model-for-reform/a-hearing-and-review-process-for-segregation/'],   // cid 792: long page with restored text, footnotes 34-40 and their back-links
  ['poi-winds', '/publications/prisoners-of-isolation/the-penitentiaries-response-to-the-mccann-case/the-winds-of-change-or-the-window-of-contempt/'],   // cid 785: restored text, the closing-ceremony photo widget, notes 25 and 26
  ['poi-report-cover', '/publications/prisoners-of-isolation/the-penitentiaries-response-to-the-mccann-case/the-parliamentary-subcommittee-and-the-justice-model-of-corrections/'],   // cid 786: the report cover photo straight after the heading (a heading anchor)
  ['poi-ch1-photos', '/publications/prisoners-of-isolation/solitary-confinement-and-the-rise-of-the-penitentiary/'],   // cid 765: the Mont Saint-Michel group (links in the credit lines), the Walnut Street and Jebb photos
  ['jbtw-murals', '/publications/justice-behind-the-walls/sector-2/life-inside-a-kaleidoscope/the-spaces-of-punishment-and-healing/'],   // cid 22: a mural sequence (one caption-less photo beside each describing paragraph, two groups) and the Matsqui segregation pair
  ['jbtw-red-road', '/publications/justice-behind-the-walls/sector-2/along-the-red-road/'],   // cid 23: Red Road photos, single widgets with captions
  ['jbtw-kent-group', '/publications/justice-behind-the-walls/sector-4/administrative-segregation-at-matsqui-and-kent/segregation-review-at-kent-the-law-and-operational-reality/'],   // cid 127: a group of four after a heading
  ['gallery-murals', '/gallery/aboriginal-murals/'],   // the Gallery section built from the Voices murals: intro line, caption-less entries
  ['gallery-video', '/gallery/video/'],
  ['about', '/about/'],
  ['contact', '/contact/'],
];
// viewport shots scrolled to an element (the full-page shots are capped at 4500px and miss these): name, path, selector
const SCROLLED = [
  ['scroll-verse', '/publications/justice-behind-the-walls/sector-5/the-power-to-search-and-the-protection-of-privacy/the-values-of-a-barbarian-prince/', 'blockquote.verse, blockquote:has(br)'],   // cid 221: verse
  ['scroll-nested', '/publications/justice-behind-the-walls/sector-6/the-arbour-proposal-for-a-new-judicial-remedy/', 'blockquote blockquote'],   // cid 257: a nested quotation
  ['scroll-note', '/publications/justice-behind-the-walls/sector-3/bringing-justice-to-the-disciplinary-process/the-case-for-prisoner-representation/', '.aside-note'],   // cid 103: an editorial note
  ['scroll-note-before-quote', '/publications/justice-behind-the-walls/sector-6/judicial-review-the-residual-role-of-the-courts/', '.aside-note'],   // cid 261: a note directly above a blockquote
  ['scroll-note-after-quote', '/publications/justice-behind-the-walls/sector-6/the-ccra-five-year-review/', 'blockquote:has(+ .aside-note)'],   // cid 260: a note directly below a blockquote
];
SCROLLED.push(
  // end of the text, prev/next, and the start of the notes (scrolled so the nav sits near the top)
  ['scroll-poi-nav-notes', '/publications/prisoners-of-isolation/a-model-for-reform/the-criteria-for-segregation/', 'nav[aria-label="Sub-section navigation"]'],
  ['scroll-poi-hearing-notes', '/publications/prisoners-of-isolation/a-model-for-reform/a-hearing-and-review-process-for-segregation/', 'nav[aria-label="Sub-section navigation"]'],   // cid 792: end of the page, prev/next, notes 34-40 with back-links
  ['scroll-poi-winds-photo', '/publications/prisoners-of-isolation/the-penitentiaries-response-to-the-mccann-case/the-winds-of-change-or-the-window-of-contempt/', '.photo-widget'],   // cid 785: the closing-ceremony photo widget (the full-page shot is capped before it)
  ['scroll-poi-photo-group', '/publications/prisoners-of-isolation/solitary-confinement-in-the-age-of-corrections/the-conditions-of-solitary-confinement/', '.photo-group'],   // cid 772: a photo group straight after a heading (1977 report photos)
  ['scroll-poi-kent-group', '/publications/prisoners-of-isolation/the-penitentiaries-response-to-the-mccann-case/segregation-at-kent-maximum-security-the-cadillac-of-canadian-penitentiaries/', '.photo-group'],   // cid 789: a group of four after a blockquote
  ['scroll-poi-orphans-notes', '/publications/prisoners-of-isolation/solitary-confinement-in-the-age-of-corrections/the-conditions-of-solitary-confinement/', 'nav[aria-label="Sub-section navigation"]'],
  ['scroll-jbtw-mural-group', '/publications/justice-behind-the-walls/sector-2/life-inside-a-kaleidoscope/the-spaces-of-punishment-and-healing/', '.photo-group:has(img[alt*="sea serpent"])'],   // cid 22: two caption-less mural photos in a group
);
// the single-photo overlay, open (1440 and 390): the portrait photo of this sub-section (a group of one, so no previous/next)
const OVERLAY = ['overlay-single', '/publications/prisoners-of-isolation/solitary-confinement-in-the-age-of-corrections/the-conditions-of-solitary-confinement/'];
// 390 only: the book sidebar drawer, open
const DRAWER = ['sub-drawer-open', CHAPTER + 'the-case-for-prisoner-representation/'];

async function settle(page) {
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important}' });
  await page.evaluate(async () => {
    for (const img of document.images) img.loading = 'eager';
    await Promise.all([...document.images].map((i) => (i.complete ? 1 : new Promise((r) => { i.onload = i.onerror = r; }))));
    if (document.fonts?.ready) await document.fonts.ready;
  });
  await page.waitForTimeout(250);
}

// PNG height from the IHDR chunk (bytes 20-23), so a baseline shot need not be decoded
function pngHeight(file) { try { return readFileSync(file).readUInt32BE(20); } catch { return null; } }

// goto with up to 3 attempts when the host answers with an error status (the Workers preview host sometimes returns a 500 that would otherwise be photographed)
const stats0 = { httpRetries: 0 };
async function go(page, url) {
  let res = null;
  for (let k = 0; k < 3; k++) {
    res = await page.goto(url, { waitUntil: 'load' });
    if (res && res.status() < 400) break;
    stats0.httpRetries++;
    await page.waitForTimeout(1500 * (k + 1));
  }
  return res;
}

async function shoot(base, outDir, baselineDir, { concurrency = 5, only = null } = {}) {
  mkdirSync(outDir, { recursive: true });
  const started = Date.now();
  const root = base.replace(/\/$/, '');
  // A shot whose height differs from the baseline's by more than 20% is taken once more before it is reported (flaky loads gave 900px-high shots).
  const stats = { retried: 0, stillOff: [], shots: 0 };
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    channel: process.env.CHROME_PATH ? undefined : 'chrome',
    headless: true,
  });
  const want = (name) => !only || only.includes(name);

  // every shot is one job; a pool of `concurrency` pages takes jobs from the queue (each page keeps one browser context per colour scheme and width)
  const jobs = [];
  for (const scheme of SCHEMES) {
    const suffix = scheme === 'dark' ? '-dark' : '';
    for (const width of WIDTHS) {
      const list = width === 390 ? [...PAGES, DRAWER] : width === 1024 ? PAGES.filter(([n]) => PAGES_1024.includes(n)) : PAGES;
      for (const [name, path] of list) if (want(name)) jobs.push({ kind: name === 'sub-drawer-open' ? 'drawer' : 'page', name, path, scheme, suffix, width });
      if (width !== 1024 && want(OVERLAY[0])) jobs.push({ kind: 'overlay', name: OVERLAY[0], path: OVERLAY[1], scheme, suffix, width });
      for (const [name, path, sel] of (width === 1024 ? [] : SCROLLED)) if (sel && want(name)) jobs.push({ kind: 'scrolled', name, path, sel, scheme, suffix, width });
    }
  }
  if (only) {
    const known = new Set([...PAGES.map((p) => p[0]), DRAWER[0], OVERLAY[0], ...SCROLLED.map((s) => s[0])]);
    const bad = only.filter((n) => !known.has(n));
    if (bad.length) { await browser.close(); throw new Error(`--only: unknown shot name(s): ${bad.join(', ')}`); }
  }

  const runJob = async (page, j) => {
    const { name, path, scheme, suffix, width } = j;
    const url = root + path;
    const file = join(outDir, `${name}-${width}${suffix}.png`);
    const res = await go(page, url);
    if (!res || res.status() >= 400) console.warn(`  ! ${name} @${width} ${scheme}: HTTP ${res?.status()}`);
    await settle(page);
    if (j.kind === 'drawer') {
      await page.click('.book-sidebar__toggle');
      await page.waitForTimeout(300);
      await page.screenshot({ path: file });
    } else if (j.kind === 'page') {
      const baseH = baselineDir ? pngHeight(join(baselineDir, `${name}-${width}${suffix}.png`)) : null;
      const grab = async () => {
        const h = Math.min(await page.evaluate(() => document.documentElement.scrollHeight), MAX_HEIGHT);
        await page.screenshot({ path: file, fullPage: true, clip: { x: 0, y: 0, width, height: h } });
        return h;
      };
      let h = await grab();
      if (baseH && Math.abs(h - baseH) / baseH > 0.2) {
        stats.retried++;
        await go(page, url);
        await settle(page);
        h = await grab();
        if (Math.abs(h - baseH) / baseH > 0.2) stats.stillOff.push(`${name}-${width}${suffix} (${baseH} -> ${h})`);
      }
      stats.shots++;
    } else if (j.kind === 'overlay') {
      // overlay open: click the portrait photo's thumbnail, wait for the full image, shoot the viewport
      await page.evaluate(() => { const a = [...document.querySelectorAll('.photo-widget__link')].find((l) => Number(l.dataset.fullHeight) > Number(l.dataset.fullWidth)); a?.scrollIntoView({ block: 'center' }); });
      await page.evaluate(() => [...document.querySelectorAll('.photo-widget__link')].find((l) => Number(l.dataset.fullHeight) > Number(l.dataset.fullWidth))?.click());
      await page.waitForSelector('dialog.photo-overlay[open]');
      await page.waitForFunction(() => { const i = document.querySelector('.photo-overlay__img'); return i && i.complete && i.naturalWidth > 0; });
      await page.waitForTimeout(250);
      await page.screenshot({ path: file });
      stats.shots++;
    } else {
      await page.evaluate((q) => { const e = document.querySelector(q); if (e) { e.scrollIntoView({ block: 'start' }); window.scrollBy(0, -20); } }, j.sel);
      await page.waitForTimeout(150);
      await page.screenshot({ path: file });
    }
  };

  let next = 0, written = 0;
  const worker = async () => {
    const ctxs = new Map();
    for (;;) {
      const j = jobs[next++];
      if (!j) break;
      const key = `${j.scheme}-${j.width}`;
      if (!ctxs.has(key)) {
        const ctx = await browser.newContext({ viewport: { width: j.width, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce', colorScheme: j.scheme });
        ctxs.set(key, { ctx, page: await ctx.newPage() });
      }
      await runJob(ctxs.get(key).page, j);
      written++;
    }
    for (const { ctx } of ctxs.values()) await ctx.close();
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, jobs.length)) }, worker));
  await browser.close();
  const secs = ((Date.now() - started) / 1000).toFixed(0);
  console.log(`Wrote ${written} screenshots to ${resolve(outDir)} in ${secs}s (${concurrency} at a time)`);
  if (baselineDir) console.log(`Height retries (shot differed from the baseline's height by >20%): ${stats.retried} of ${stats.shots} shots; still off after the retry: ${stats.stillOff.length ? stats.stillOff.join(', ') : 'none'}; HTTP error responses retried: ${stats0.httpRetries}`);
}

function readPng(file) { return PNG.sync.read(readFileSync(file)); }

function compare(baseDir, candDir, threshold, fail) {
  const diffDir = join(candDir, 'diff');
  mkdirSync(diffDir, { recursive: true });
  const names = (d) => new Set(readdirSync(d).filter((f) => f.endsWith('.png')));
  const A = names(baseDir), B = names(candDir);
  const all = [...new Set([...A, ...B])].sort();
  const rows = [];
  for (const f of all) {
    if (!A.has(f) || !B.has(f)) { rows.push({ f, note: A.has(f) ? 'missing in candidate' : 'new in candidate', pct: 100 }); continue; }
    const a = readPng(join(baseDir, f)), b = readPng(join(candDir, f));
    const w = Math.max(a.width, b.width), h = Math.max(a.height, b.height);
    const pad = (img) => { const o = new PNG({ width: w, height: h }); o.data.fill(255); PNG.bitblt(img, o, 0, 0, img.width, img.height, 0, 0); return o; };
    const pa = pad(a), pb = pad(b), diff = new PNG({ width: w, height: h });
    const bad = pixelmatch(pa.data, pb.data, diff.data, w, h, { threshold: 0.1 });
    const pct = (bad / (w * h)) * 100;
    const sizeNote = a.height !== b.height ? ` (height ${a.height} → ${b.height})` : '';
    if (pct > threshold || sizeNote) {
      writeFileSync(join(diffDir, f), PNG.sync.write(diff));
      rows.push({ f, pct, note: `${bad} px differ${sizeNote}` });
    }
  }
  rows.sort((x, y) => y.pct - x.pct);
  const lines = rows.length
    ? rows.map((r) => `- ${r.f.replace('.png', '')}: ${r.pct.toFixed(2)}% — ${r.note}  (diff/${r.f})`)
    : ['No page differs by more than the threshold.'];
  const head = `Visual comparison: ${all.length} shots, threshold ${threshold}% — ${rows.length} changed`;
  console.log(head + '\n' + lines.join('\n'));
  writeFileSync(join(diffDir, 'summary.md'), `# ${head}\n\n${lines.join('\n')}\n`);
  if (fail && rows.length) process.exit(1);
}

const [cmd, ...rest] = process.argv.slice(2);
if (cmd === 'shoot' && rest.length >= 2) {
  const bi = rest.indexOf('--baseline');
  const dflt = join('vr', 'production');
  const baselineDir = bi >= 0 ? rest[bi + 1] : (existsSync(dflt) && resolve(rest[1]) !== resolve(dflt) ? dflt : null);
  const ci = rest.indexOf('--concurrency');
  const oi = rest.indexOf('--only');
  await shoot(rest[0], rest[1], baselineDir, { concurrency: ci >= 0 ? Math.max(1, parseInt(rest[ci + 1], 10) || 5) : 5, only: oi >= 0 ? rest[oi + 1].split(',').map((s) => s.trim()).filter(Boolean) : null });
}
else if (cmd === 'compare' && rest.length >= 2) {
  const t = rest.indexOf('--threshold');
  compare(rest[0], rest[1], t >= 0 ? parseFloat(rest[t + 1]) : 0.1, rest.includes('--fail'));
} else {
  console.log('Usage:\n  node scripts/visual-regression.mjs shoot <baseUrl> <outDir> [--baseline <dir>] [--concurrency N] [--only name,name]   (default baseline vr/production; 5 pages at a time)\n  node scripts/visual-regression.mjs compare <baselineDir> <candidateDir> [--threshold 0.1] [--fail]');
  process.exit(cmd ? 1 : 0);
}
