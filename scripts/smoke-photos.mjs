// Smoke check: node scripts/smoke-photos.mjs <baseUrl>
import { chromium } from 'playwright-core';
const base = process.argv[2];
const J = '/publications/justice-behind-the-walls/';
const pages = [
  ['cid 772', '/publications/prisoners-of-isolation/solitary-confinement-in-the-age-of-corrections/the-conditions-of-solitary-confinement/'],
  ['Red Road', J + 'sector-2/along-the-red-road/'],
  ['murals', J + 'sector-2/life-inside-a-kaleidoscope/the-spaces-of-punishment-and-healing/'],
  ['Kent group', J + 'sector-4/administrative-segregation-at-matsqui-and-kent/segregation-review-at-kent-the-law-and-operational-reality/'],
  ['POI ch. 1 (cid 765)', '/publications/prisoners-of-isolation/solitary-confinement-and-the-rise-of-the-penitentiary/'],
  ['POI Kingston (cid 767)', '/publications/prisoners-of-isolation/the-evolution-of-penitentiary-discipline-in-canada/canadas-first-penitentiary-cruel-and-unusual-punishment-in-the-nineteenth-centur/'],
  ['POI Moylan (cid 768)', '/publications/prisoners-of-isolation/the-evolution-of-penitentiary-discipline-in-canada/solitary-confinement-after-1850-the-prison-of-isoolation-canadas-radical-reform/'],
  ['JBTW Kingston (cid 7)', J + 'sector-1/change-and-continuity-in-the-canadian-prison/'],
];
const b = await chromium.launch({ channel: 'chrome', headless: true });
let bad = 0;
for (const [n, u] of pages) {
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  const fails = []; let status = 0;
  p.on('response', (r) => { if (r.status() >= 400) fails.push(r.status() + ' ' + r.url()); });
  p.on('requestfailed', (r) => fails.push('FAILED ' + r.url()));
  const r = await p.goto(base + u, { waitUntil: 'networkidle' }); status = r.status();
  await p.evaluate(async () => { for (const i of document.querySelectorAll('img')) i.loading = 'eager'; window.scrollTo(0, document.body.scrollHeight); });
  await p.waitForTimeout(1500);
  const s = await p.evaluate(() => {
    const imgs = [...document.querySelectorAll('figure.photo-widget img')];
    return { n: imgs.length, linked: imgs.filter((i) => i.closest('a')).length, full: imgs.filter((i) => /-full|-thumb/.test(i.src)).length,
      maxW: Math.max(...imgs.map((i) => i.naturalWidth)), over: imgs.filter((i) => i.naturalWidth > 320 || i.naturalHeight > 240).length, broken: imgs.filter((i) => !i.complete || !i.naturalWidth).length };
  });
  const ok = status === 200 && s.n > 0 && !s.linked && !s.full && !s.over && !s.broken && !fails.length;
  if (!ok) bad++;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${n}: HTTP ${status}, ${s.n} photos, max natural width ${s.maxW}px, linked ${s.linked}, old-name files ${s.full}, over 320x240 ${s.over}, broken ${s.broken}, 4xx/failed ${fails.length}${fails.length ? ' ' + fails.slice(0, 3).join(' ') : ''}`);
  await p.close();
}
await b.close(); process.exit(bad ? 1 : 0);
