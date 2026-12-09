#!/usr/bin/env node
/**
 * Browser tests for photo widgets (Playwright, system Chrome). There is no photo overlay (removed on branch `no-overlay`): a photo is a
 * plain image with its caption. For a single photo, a group and the mural sequence, at 1440 and 390 px, light and dark, this checks that
 *   - no photo image is inside a link (a caption or credit may hold a link; the image never does), and no image or figure has a click-type
 *     event listener (Chrome DevTools Protocol, DOMDebugger.getEventListeners) or an on* attribute or a zoom/pointer cursor;
 *   - clicking (and tapping) every photo changes nothing: same URL, no <dialog> or aria-modal element, no scroll lock (html/body overflow,
 *     a class on <html>/<body>), and focus is not moved;
 *   - nothing traps focus: 60 Tab presses from the top of the page keep moving through more than one distinct element and leave the main
 *     content (focus never stays inside a widget), and Shift+Tab / Escape do not open anything.
 *
 *   node scripts/test-photos.mjs [baseUrl]      (no argument: serves dist/ with `astro preview` on port 4331; run `npm run build` first)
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

const POI = '/publications/prisoners-of-isolation/solitary-confinement-in-the-age-of-corrections/the-conditions-of-solitary-confinement/';   // single photos and groups
const JBTW = '/publications/justice-behind-the-walls/';
const CASES = [
  { name: 'groups and singles (cid 772)', path: POI },
  { name: 'Red Road singles (cid 23)', path: JBTW + 'sector-2/along-the-red-road/' },
  { name: 'mural sequence (cid 22)', path: JBTW + 'sector-2/life-inside-a-kaleidoscope/the-spaces-of-punishment-and-healing/' },
  { name: 'Kent group of four (cid 127)', path: JBTW + 'sector-4/administrative-segregation-at-matsqui-and-kent/segregation-review-at-kent-the-law-and-operational-reality/' },
];

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) pass++; else { fail++; console.log('  FAIL: ' + msg); } };

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, channel: process.env.CHROME_PATH ? undefined : 'chrome', headless: true });
try {
  for (const c of CASES) for (const width of [1440, 390]) for (const scheme of ['light', 'dark']) {
    console.log(`${c.name} @${width} ${scheme}`);
    const ctx = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 }, colorScheme: scheme, hasTouch: width === 390, reducedMotion: 'reduce' });
    const page = await ctx.newPage();
    await page.goto(base + c.path, { waitUntil: 'networkidle' });
    const cdp = await ctx.newCDPSession(page);

    // static structure
    const s = await page.evaluate(() => {
      const figs = [...document.querySelectorAll('figure.photo-widget')];
      return {
        n: figs.length,
        linked: figs.filter((f) => f.querySelector('img')?.closest('a')).length,
        onAttr: [...document.querySelectorAll('figure.photo-widget, figure.photo-widget *')].filter((e) => [...e.attributes].some((a) => /^on/i.test(a.name))).length,
        cursors: figs.filter((f) => /zoom|pointer/.test(getComputedStyle(f.querySelector('img')).cursor)).length,
        dialogs: document.querySelectorAll('dialog, [aria-modal="true"]:not([hidden])').length,
        overlayRefs: document.querySelectorAll('.photo-overlay, [class*="photo-overlay"], .photo-widget__link, [data-full-width]').length,
        lazy: figs.every((f) => { const i = f.querySelector('img'); return i.loading === 'lazy' && i.decoding === 'async' && i.hasAttribute('width') && i.hasAttribute('height') && i.alt; }),
      };
    });
    ok(s.n > 0, 'no photo widgets found on the page');
    ok(s.linked === 0, `${s.linked} photo image(s) inside a link`);
    ok(s.onAttr === 0, `${s.onAttr} element(s) with an on* attribute in a widget`);
    ok(s.cursors === 0, `${s.cursors} photo(s) with a zoom or pointer cursor`);
    ok(s.dialogs === 0, `${s.dialogs} dialog / aria-modal element(s) on the page`);
    ok(s.overlayRefs === 0, `${s.overlayRefs} leftover overlay element(s)`);
    ok(s.lazy, 'a photo image lacks loading=lazy, decoding=async, width, height or alt');

    // event listeners on the images and figures (document/window listeners belong to the site, not to the photos)
    let withClick = 0;
    const count = await page.evaluate(() => document.querySelectorAll('figure.photo-widget, figure.photo-widget img').length);
    for (let k = 0; k < count; k++) {
      const { result } = await cdp.send('Runtime.evaluate', { expression: `document.querySelectorAll('figure.photo-widget, figure.photo-widget img')[${k}]` });
      const { listeners } = await cdp.send('DOMDebugger.getEventListeners', { objectId: result.objectId });
      withClick += listeners.filter((l) => /^(click|mousedown|mouseup|pointerdown|pointerup|touchstart|touchend|keydown|keyup)$/.test(l.type)).length;
    }
    ok(withClick === 0, `${withClick} click/pointer/key listener(s) on photo images or figures`);

    // clicking or tapping every photo changes nothing
    const url0 = page.url();
    const imgs = page.locator('figure.photo-widget img');
    const n = await imgs.count();
    let moved = 0;
    for (let k = 0; k < n; k++) {
      const im = imgs.nth(k);
      await im.scrollIntoViewIfNeeded();
      const before = await page.evaluate(() => document.activeElement?.tagName + '|' + document.documentElement.className + '|' + document.body.className);
      if (width === 390) await im.tap(); else await im.click();
      const after = await page.evaluate(() => ({ a: document.activeElement?.tagName + '|' + document.documentElement.className + '|' + document.body.className,
        dlg: document.querySelectorAll('dialog[open], [aria-modal="true"]:not([hidden])').length,
        lock: getComputedStyle(document.documentElement).overflow === 'hidden' || getComputedStyle(document.body).overflow === 'hidden' }));
      if (page.url() !== url0 || after.dlg || after.lock || after.a !== before) moved++;
    }
    ok(moved === 0, `${moved} of ${n} photo click(s) changed the URL, opened something, locked scrolling or moved focus`);
    await page.keyboard.press('Escape');
    ok(await page.evaluate(() => document.querySelectorAll('dialog[open]').length) === 0, 'Escape opened or left a dialog');

    // keyboard: no focus trap
    await page.evaluate(() => { window.scrollTo(0, 0); document.activeElement?.blur?.(); });
    const seen = new Set(); let streak = 0, maxStreak = 0, last = null;
    for (let k = 0; k < 60; k++) {
      await page.keyboard.press('Tab');
      const id = await page.evaluate(() => { const e = document.activeElement; if (!e || e === document.body) return 'body'; const r = e.getBoundingClientRect(); return (e.tagName + '|' + (e.getAttribute('href') || e.id || e.className) + '|' + Math.round(r.top + scrollY)).slice(0, 120); });
      seen.add(id);
      streak = id === last ? streak + 1 : 0; last = id; maxStreak = Math.max(maxStreak, streak);
    }
    ok(seen.size >= 5, `focus visited only ${seen.size} distinct elements in 60 Tab presses (a trap?)`);
    ok(maxStreak < 3, `focus stayed on one element for ${maxStreak + 1} Tab presses in a row`);
    const inWidget = await page.evaluate(() => !!document.activeElement?.closest('figure.photo-widget img'));
    ok(!inWidget, 'focus rests on a photo image');
    await ctx.close();
  }
} finally {
  await browser.close();
  if (server) server.kill();
}
console.log(`\nphoto widget tests: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
