#!/usr/bin/env node
/**
 * Browser tests for the photo overlay (Playwright, system Chrome): a single photo, a single photo in a one-zoomable "group", and a group,
 * at 1440 and 390 px, light and dark. For each: open; the close button (x) is visible, in the viewport, at least 44x44px, in the panel's
 * top-right corner, the topmost element at its centre, readable (contrast >= 4.5:1), and stays put when a tall panel is scrolled; previous/next
 * appear only for groups; close by the x, by Escape and by a backdrop click/tap; after each close focus is back on the thumbnail and no scroll lock is left.
 *
 *   node scripts/test-overlay.mjs [baseUrl]      (no argument: serves dist/ with `astro preview` on port 4331; run `npm run build` first)
 *
 * Exit code 1 on any failure. Part of the standard checks (see CLAUDE.md).
 */
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';

const arg = process.argv[2];
const PORT = 4331;
let server = null;
let base = arg;
if (!base) {
  server = spawn('npx', ['astro', 'preview', '--port', String(PORT)], { stdio: 'ignore' });
  base = `http://localhost:${PORT}`;
  for (let i = 0; i < 60; i++) { try { if ((await fetch(base + '/')).ok) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }
}

const POI = '/publications/prisoners-of-isolation/';
const CASES = [
  { name: 'single photo (no group)', path: POI + 'solitary-confinement-and-the-rise-of-the-penitentiary/', pick: 'ungrouped', expectNav: false },
  { name: 'single photo (portrait, group of one)', path: POI + 'solitary-confinement-in-the-age-of-corrections/the-conditions-of-solitary-confinement/', pick: 'portrait', expectNav: false },
  { name: 'group', path: POI + 'solitary-confinement-in-the-age-of-corrections/the-conditions-of-solitary-confinement/', pick: 'first-in-group', expectNav: true },
];

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) pass++; else { fail++; console.log('  FAIL: ' + msg); } };

const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const rgb = (s) => (s.match(/[\d.]+/g) || []).slice(0, 3).map(Number);

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, channel: process.env.CHROME_PATH ? undefined : 'chrome', headless: true });
try {
  for (const c of CASES) for (const width of [1440, 390]) for (const scheme of ['light', 'dark']) {
    const label = `${c.name} @${width} ${scheme}`;
    console.log(label);
    const ctx = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 }, colorScheme: scheme, hasTouch: width === 390, reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    await page.goto(base + c.path, { waitUntil: 'networkidle' });
    const links = page.locator('.photo-widget__link');
    const n = await links.count();
    let idx = -1;
    for (let k = 0; k < n && idx < 0; k++) {
      const info = await links.nth(k).evaluate((a) => { const w = a.closest('.photo-widget'); return { grouped: !!w.dataset.group, portrait: Number(a.dataset.fullHeight) > Number(a.dataset.fullWidth), groupSize: w.dataset.group ? document.querySelectorAll(`.photo-widget[data-group="${w.dataset.group}"]:has(.photo-widget__link)`).length : 1 }; });
      if (c.pick === 'ungrouped' && !info.grouped) idx = k;
      if (c.pick === 'portrait' && info.portrait) idx = k;
      if (c.pick === 'first-in-group' && info.grouped && info.groupSize > 1) idx = k;
    }
    ok(idx >= 0, 'a photo of the wanted kind exists on the page');
    if (idx < 0) { await ctx.close(); continue; }
    const thumb = links.nth(idx);
    const href = await thumb.getAttribute('href');

    for (const how of ['button', 'escape', 'backdrop']) {
      await thumb.scrollIntoViewIfNeeded();
      await thumb.click();
      await page.waitForSelector('dialog.photo-overlay[open]', { timeout: 3000 }).catch(() => {});
      await page.waitForFunction(() => { const i = document.querySelector('.photo-overlay__img'); return !i || (i.complete && i.naturalWidth > 0); }, null, { timeout: 5000 }).catch(() => {});
      const st = await page.evaluate(() => {
        const d = document.querySelector('dialog.photo-overlay'); if (!d || !d.open) return null;
        const q = (s) => d.querySelector(s), vis = (e) => e && e.offsetParent !== null && getComputedStyle(e).visibility !== 'hidden';
        const x = q('.photo-overlay__close'), r = x.getBoundingClientRect(), p = q('.photo-overlay__panel').getBoundingClientRect();
        const cs = getComputedStyle(x); const centre = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return { rect: [r.left, r.top, r.right, r.bottom, r.width, r.height], panel: [p.left, p.top, p.right, p.bottom], vw: innerWidth, vh: innerHeight, topmost: centre === x || x.contains(centre),
          color: cs.color, bg: cs.backgroundColor, label: x.getAttribute('aria-label'), nav: vis(q('.photo-overlay__prev')) || vis(q('.photo-overlay__next')), focusOnX: document.activeElement === x,
          scrollRegionScrolls: q('.photo-overlay__scroll').scrollHeight > q('.photo-overlay__scroll').clientHeight };
      });
      ok(!!st, `${how}: overlay opens`);
      if (!st) continue;
      if (how === 'button') {
        const [l, t, rr, b, w, h] = st.rect;
        ok(st.label === 'Close', 'close button has aria-label "Close"');
        ok(w >= 44 && h >= 44, `close button is at least 44x44 (is ${w.toFixed(0)}x${h.toFixed(0)})`);
        ok(l >= 0 && t >= 0 && rr <= st.vw && b <= st.vh, 'close button is inside the viewport');
        ok(st.panel[2] - rr < 24 && t - st.panel[1] < 24, 'close button is in the panel\'s top-right corner');
        ok(st.topmost, 'close button is the topmost element at its centre (not covered by the image)');
        ok(contrast(rgb(st.color), rgb(st.bg)) >= 4.5, `close button is readable (contrast ${contrast(rgb(st.color), rgb(st.bg)).toFixed(1)}:1)`);
        ok(st.focusOnX, 'focus starts on the close button');
        ok(st.nav === c.expectNav, `previous/next ${c.expectNav ? 'shown' : 'hidden'} (are ${st.nav ? 'shown' : 'hidden'})`);
        // a tall panel scrolls inside; the button must not move
        await page.evaluate(() => { const s = document.querySelector('.photo-overlay__scroll'); s.scrollTop = s.scrollHeight; });
        const after = await page.evaluate(() => { const r = document.querySelector('.photo-overlay__close').getBoundingClientRect(); return [r.left, r.top]; });
        ok(Math.abs(after[0] - st.rect[0]) < 1 && Math.abs(after[1] - st.rect[1]) < 1, 'close button does not move when the panel scrolls');
        await page.click('.photo-overlay__close');
      } else if (how === 'escape') {
        await page.keyboard.press('Escape');
      } else if (width === 390) await page.touchscreen.tap(4, 4);
      else await page.mouse.click(4, 4);
      await page.waitForTimeout(150);
      const after = await page.evaluate((h) => ({ open: !!document.querySelector('dialog.photo-overlay')?.open, focusHref: document.activeElement?.getAttribute?.('href'), want: h, cls: document.documentElement.classList.contains('photo-overlay-open'),
        overflow: getComputedStyle(document.documentElement).overflow + '/' + getComputedStyle(document.body).overflow }), href);
      ok(!after.open, `${how}: closes the overlay`);
      ok(after.focusHref === href, `${how}: focus returns to the thumbnail`);
      ok(!after.cls && !after.overflow.includes('hidden'), `${how}: no scroll lock left (${after.overflow})`);
      const sc = await page.evaluate(() => { const a = scrollY; scrollTo({ top: a >= 150 ? a - 150 : a + 150, behavior: 'instant' }); return [a, scrollY]; });
      ok(sc[1] !== sc[0], 'page scrolls after closing');
    }
    await ctx.close();
  }
} finally {
  await browser.close();
  server?.kill();
}
console.log(`\noverlay tests: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
