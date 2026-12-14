#!/usr/bin/env node
// Old-URL test: every static legacy URL in scripts/lib/redirect-maps.mjs (LEGACY_STATIC: the old 03_voices_* pages, /voices/..., the gallery
// pages, resources pages, ...) must answer with ONE permanent (301) redirect to its mapped page, and that page must return 200.
// Usage: node scripts/test-redirects.mjs <baseUrl>      (e.g. https://michael-answers-jbtw-site.patrickdavidlong.workers.dev)
import { LEGACY_STATIC } from './lib/redirect-maps.mjs';

const base = (process.argv[2] || '').replace(/\/$/, '');
if (!base) { console.error('usage: node scripts/test-redirects.mjs <baseUrl>'); process.exit(2); }

const cases = Object.entries(LEGACY_STATIC);
let bad = 0;
for (const [from, to] of cases) {
  const r1 = await fetch(base + from, { redirect: 'manual' });
  const loc = r1.headers.get('location');
  const want = new URL(to, base).toString();
  let msg = '';
  if (r1.status !== 301) msg = `status ${r1.status}, expected 301`;
  else if (loc !== want) msg = `Location ${loc}, expected ${want}`;
  else {
    const r2 = await fetch(loc.split('#')[0], { redirect: 'manual' });
    if (r2.status !== 200) msg = `target answers ${r2.status}, expected 200 (one hop)`;
  }
  if (msg) { bad++; console.log(`FAIL ${from}: ${msg}`); }
}
console.log(`${cases.length - bad}/${cases.length} legacy static URLs: one 301 hop to a 200 page${bad ? ` (${bad} FAILED)` : ''}`);
process.exit(bad ? 1 : 0);
