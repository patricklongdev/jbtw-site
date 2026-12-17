#!/usr/bin/env node
// Old-URL test: every static legacy URL in scripts/lib/redirect-maps.mjs (LEGACY_STATIC: the old 03_voices_* pages, /voices/..., the gallery
// pages, resources pages, ...) must answer with ONE permanent (301) redirect to its mapped page, and that page must return 200.
// It also tests the old /book.asp?cid=N&pid=P links in every form they reach us in (plain, HTML-escaped "&amp;",
// double-escaped "&amp;amp;", percent-encoded, upper-case parameter names): each must make one 301 hop to the same page as the plain form.
// Usage: node scripts/test-redirects.mjs <baseUrl>      (e.g. https://michael-answers-jbtw-site.patrickdavidlong.workers.dev)
import { readFile } from 'node:fs/promises';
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

// --- /book.asp?cid=N&pid=P in its escaped and encoded forms --------------------------------------------------------------------------
const worker = await readFile(new URL('../worker.js', import.meta.url), 'utf8');
const cidMap = JSON.parse(worker.match(/const CID_MAP = (\{[\s\S]*?\n\});/)[1]);
// Real (cid, pid) pairs come from the scraper's crawl map when it is present; otherwise each cid is tested with one pid.
const pidsByCid = new Map(Object.keys(cidMap).map((cid) => [cid, new Set()]));
try {
  const crawl = JSON.parse(await readFile(new URL('../../jbtw-scraper/output/content_map.json', import.meta.url), 'utf8'));
  for (const p of Object.values(crawl.pages ?? {})) if (p.cid != null && p.pid != null && pidsByCid.has(String(p.cid))) pidsByCid.get(String(p.cid)).add(String(p.pid));
} catch { /* no scraper checkout: fall back to one pid per cid */ }

const ampForms = (cid, pid) => [
  `/book.asp?cid=${cid}&amp;pid=${pid}`,
  `/book.asp?cid=${cid}&amp;amp;pid=${pid}`,
];
const otherForms = (cid, pid) => [
  `/book.asp?cid=${cid}%26pid=${pid}`,
  `/book.asp?cid=${cid}%26amp%3Bpid=${pid}`,
  `/Book.asp?CID=${cid}&PID=${pid}`,
  `/book.asp?cid=${cid}&pid=${pid}`,
];

const checks = [];   // [path, expected absolute Location]
for (const [cid, pids] of pidsByCid) {
  const want = new URL(cidMap[cid], base).toString();
  const list = [...pids].length ? [...pids] : ['1'];
  for (const pid of list) for (const path of ampForms(cid, pid)) checks.push([path, want]);
  for (const path of otherForms(cid, list[0])) checks.push([path, want]);
  checks.push([`/book.asp?cid=${cid}`, want]);
}

let bad2 = 0;
const queue = checks.slice();
async function worker1() {
  for (let c = queue.shift(); c; c = queue.shift()) {
    const [path, want] = c;
    const r = await fetch(base + path, { redirect: 'manual' });
    const loc = r.headers.get('location');
    if (r.status !== 301 || loc !== want) { bad2++; console.log(`FAIL ${path}: status ${r.status}, Location ${loc}, expected 301 to ${want}`); }
  }
}
await Promise.all(Array.from({ length: 12 }, worker1));

// Each distinct target must answer 200 (so the hop above is the only hop).
let bad3 = 0;
for (const dest of new Set(Object.values(cidMap))) {
  const r = await fetch(new URL(dest, base).toString(), { redirect: 'manual' });
  if (r.status !== 200) { bad3++; console.log(`FAIL target ${dest}: answers ${r.status}, expected 200`); }
}
console.log(`${checks.length - bad2}/${checks.length} /book.asp?cid&pid links (plain, &amp;, &amp;amp;, %26, upper-case): one 301 hop to the plain form's page${bad2 ? ` (${bad2} FAILED)` : ''}; ${new Set(Object.values(cidMap)).size - bad3} targets answer 200${bad3 ? ` (${bad3} FAILED)` : ''}`);
process.exit(bad || bad2 || bad3 ? 1 : 0);
