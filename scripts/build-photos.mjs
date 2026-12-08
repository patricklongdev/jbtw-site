/**
 * Makes the thumbnail and the full-size copy of every photo listed in ../jbtw-scraper/photos.csv, from the originals
 * in ../jbtw-scraper/photos/originals/, and writes src/data/photos.json (id -> file, file -> sizes). Run by sync-content.mjs
 * (so by every build that has the scraper folder); the outputs (public/photos/, src/data/photos.json) are committed, so a
 * plain git checkout builds without the scraper.
 *
 *   thumbnail  fits 260 x 240, never enlarged        -> public/photos/<name>-thumb.jpg
 *   full size  long edge up to 1600, never enlarged  -> public/photos/<name>-full.jpg  (an original that is already small
 *              enough is copied as it is, not re-encoded)
 * `zoomable` is true only when the full-size image is at least 1.5x the thumbnail's width (height for a portrait photo); otherwise
 * the widget is a static figure (no link, no overlay), since an overlay would show hardly more than the thumbnail.
 * Width and height of both are recorded for the <img> attributes. EXIF/metadata is dropped (the thumbnail and any
 * re-encoded full size). A file is rebuilt only when its original changed (sha256 recorded in photos.json).
 */
import { readFile, writeFile, mkdir, copyFile, readdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname, parse } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SCRAPER = join(root, '../jbtw-scraper');
const OUT = join(root, 'public/photos');
const MANIFEST = join(root, 'src/data/photos.json');
const THUMB = { w: 260, h: 240 };
const FULL = 1600;
const ZOOM_MIN = 1.5;   // full-size must be at least this many times the thumbnail (width; height for portraits) to be worth an overlay

function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...rest] = rows.filter((r) => r.some((x) => x !== ''));
  return rest.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}

export async function buildPhotos() {
  const csvPath = join(SCRAPER, 'photos.csv');
  if (!existsSync(csvPath)) { console.warn('build-photos: ../jbtw-scraper/photos.csv not found, skipping'); return; }
  const rows = parseCsv(await readFile(csvPath, 'utf8')).filter((r) => (r.rights || '').trim() !== 'pending');   // rights pending: no widget in the MDX, so no thumbnail either
  let old = { files: {}, photos: {} };
  try { old = JSON.parse(await readFile(MANIFEST, 'utf8')); } catch { /* first run */ }
  await mkdir(OUT, { recursive: true });
  await mkdir(dirname(MANIFEST), { recursive: true });

  const files = {}; const photos = {};
  let built = 0, kept = 0;
  for (const r of rows) {
    photos[r.photo_id] = r.file;
    if (files[r.file]) continue;
    const srcPath = join(SCRAPER, 'photos/originals', r.file);
    const buf = await readFile(srcPath);
    const sha = createHash('sha256').update(buf).digest('hex');
    const name = parse(r.file).name;
    const prev = old.files[r.file];
    if (prev && prev.sha === sha && 'zoomable' in prev && existsSync(join(OUT, `${name}-thumb.jpg`)) && existsSync(join(OUT, `${name}-full.jpg`))) {
      files[r.file] = prev; kept++; continue;
    }
    const img = sharp(buf).rotate();
    const meta = await img.metadata();
    const ow = meta.autoOrient ? meta.autoOrient.width : meta.width, oh = meta.autoOrient ? meta.autoOrient.height : meta.height;
    const scale = Math.min(1, THUMB.w / ow, THUMB.h / oh);
    const thumbBuf = await sharp(buf).rotate().resize({ width: Math.round(ow * scale), height: Math.round(oh * scale), fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 82, mozjpeg: true }).toBuffer({ resolveWithObject: true });
    await writeFile(join(OUT, `${name}-thumb.jpg`), thumbBuf.data);
    let full;
    if (Math.max(ow, oh) <= FULL && meta.format === 'jpeg' && !meta.orientation) {
      await copyFile(srcPath, join(OUT, `${name}-full.jpg`));
      full = { width: ow, height: oh };
    } else {
      const f = await sharp(buf).rotate().resize({ width: FULL, height: FULL, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 86, mozjpeg: true }).toBuffer({ resolveWithObject: true });
      await writeFile(join(OUT, `${name}-full.jpg`), f.data);
      full = { width: f.info.width, height: f.info.height };
    }
    const portrait = thumbBuf.info.height > thumbBuf.info.width;
    const ratio = portrait ? full.height / thumbBuf.info.height : full.width / thumbBuf.info.width;
    files[r.file] = {
      sha,
      zoomable: ratio >= ZOOM_MIN,
      zoomRatio: Math.round(ratio * 100) / 100,
      original: { width: ow, height: oh },
      thumb: { src: `/photos/${name}-thumb.jpg`, width: thumbBuf.info.width, height: thumbBuf.info.height },
      full: { src: `/photos/${name}-full.jpg`, ...full },
    };
    built++;
  }
  // remove generated files nothing refers to any more
  const keep = new Set(Object.keys(files).flatMap((f) => [`${parse(f).name}-thumb.jpg`, `${parse(f).name}-full.jpg`]));
  for (const f of await readdir(OUT)) if (f.endsWith('.jpg') && !keep.has(f)) await rm(join(OUT, f));
  const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));
  await writeFile(MANIFEST, JSON.stringify({ files: sorted(files), photos: sorted(photos) }, null, 1) + '\n', 'utf8');
  console.log(`build-photos: ${rows.length} photos, ${built} files built, ${kept} unchanged → public/photos/, src/data/photos.json`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await buildPhotos();
