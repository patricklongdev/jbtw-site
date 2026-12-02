/**
 * Standard link check (run after every build, on every branch): every internal href/src in dist/ must resolve to a file in dist/.
 * It resolves RELATIVE links against the page they are on (a link such as "resources/x.htm" inside /publications/a/b/ points at
 * /publications/a/b/resources/x.htm) and checks #fragments against the ids on the target page. Exit status 1 if anything is broken.
 *   node scripts/check-links.mjs
 */
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs'; import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(fileURLToPath(new URL('..', import.meta.url)), 'dist');
const walk = (d) => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const htmls = walk(root).filter((f) => f.endsWith('.html'));
const cache = new Map();
const ids = (p) => { if (!cache.has(p)) cache.set(p, new Set([...readFileSync(p, 'utf8').matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]))); return cache.get(p); };
let refs = 0; const bad = [];
for (const f of htmls) {
  const t = readFileSync(f, 'utf8'); const here = '/' + f.slice(root.length + 1).replace(/index\.html$/, '');
  for (const m of t.matchAll(/\s(?:href|src)="([^"]+)"/g)) {
    let u = m[1]; if (/^(https?:|mailto:|tel:|data:|javascript:|\/\/)/.test(u)) continue;
    refs++; let [path, hash] = u.split('#'); path = path.split('?')[0] || here;
    if (!path.startsWith('/')) path = new URL(path, 'https://x' + here).pathname;
    const cands = [join(root, path), join(root, path, 'index.html')];
    const target = cands.find((c) => existsSync(c) && statSync(c).isFile());
    if (!target) { bad.push([here, u]); continue; }
    if (hash && target.endsWith('.html') && !ids(target).has(decodeURIComponent(hash))) bad.push([here, u + ' (fragment)']);
  }
}
console.log(`check-links: ${htmls.length} pages, ${refs} internal refs, ${bad.length} broken`);
for (const [page, ref] of bad.slice(0, 40)) console.log(`  ${page}  ->  ${ref}`);
process.exit(bad.length ? 1 : 0);
