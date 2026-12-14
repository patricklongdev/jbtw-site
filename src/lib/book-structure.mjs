/**
 * Single source of truth for book structure: Book → Sector (JBTW only) →
 * Chapter → Sub-sections. Pure functions, no Astro imports, so the same code
 * drives the pages, the sidebar, the contents pages, prev/next AND the
 * redirect Worker (scripts/lib/redirect-maps.mjs).
 *
 * Input: one record per content MDX file (see `normalizeEntry` in books.ts and
 * `readEntries` in redirect-maps.mjs):
 *   { cid, book, sector_number, chapter_number, chapter_title, chapter_slug,
 *     subsection_slug, subsection_title, subsection_number }
 *
 * Intro merging: if a chapter's first sub-section is the chapter's intro page
 * (same title once normalised, the part of the title before the subtitle, a
 * prefix of it, or a near-identical spelling) it is merged into the chapter
 * page, and a chapter with a single sub-section is just that page. Merged
 * sub-sections are listed in `merged` so their old URLs can redirect.
 */

export const BOOKS = {
  'justice-behind-the-walls': {
    slug: 'justice-behind-the-walls',
    title: 'Justice behind the Walls',
    url: '/publications/justice-behind-the-walls/',
    hasSectors: true,
  },
  'prisoners-of-isolation': {
    slug: 'prisoners-of-isolation',
    title: 'Prisoners of Isolation',
    url: '/publications/prisoners-of-isolation/',
    hasSectors: false,
  },
};

// ── title normalisation / matching (formatting only; never rewrites titles) ──
export function normTitle(s) {
  return String(s ?? '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\b(the|a|an)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function similarity(a, b) {
  if (a === b) return 1;
  if (!a || !b) return 0;
  const m = a.length, n = b.length;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return 1 - prev[n] / Math.max(m, n);
}

/** Why `subTitle` is the intro page of a chapter called `chapterTitle` (or null). */
export function introRule(subTitle, chapterTitle) {
  const a = normTitle(subTitle), b = normTitle(chapterTitle);
  if (!a || !b) return null;
  if (a === b) return 'same title';
  const head = normTitle(String(chapterTitle).split(/\s*(?::|--|—|–)\s*/)[0]);
  if (a === head) return 'title before the subtitle';
  const tail = normTitle(String(chapterTitle).split(/\s*(?::|--|—|–)\s*/).slice(1).join(' '));
  if (tail && a === tail) return 'the subtitle of the chapter title';
  if (a.length >= 12 && (b.startsWith(a) || a.startsWith(b))) return 'prefix of the chapter title';
  if (similarity(a, b) >= 0.85) return 'near-identical title (spelling variant)';
  return null;
}

/**
 * Display only (stored titles and slugs are never changed): " -- " or "--" becomes a spaced em dash
 * " — " (as in the body text), " - " becomes a spaced en dash " – ", and straight quotes and apostrophes
 * become typographic ones ("Good Corrections" → “Good Corrections”).
 */
export function smartQuotes(t) {
  const s = String(t ?? '');
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i], prev = i ? s[i - 1] : ' ', next = i + 1 < s.length ? s[i + 1] : ' ';
    if (c === '"') out += (/\s|[(\[\u2014\u2013-]/.test(prev) ? '\u201c' : '\u201d');
    else if (c === "'") {
      const opening = /\s|[(\[\u201c]/.test(prev) && /[A-Za-z0-9]/.test(next) && /\S'/.test(s.slice(i + 1));
      out += opening ? '\u2018' : '\u2019';
    } else out += c;
  }
  return out;
}

export function displayTitle(t) {
  // Display only (stored titles and slugs are untouched): ' -- ' → em dash, ' - ' → en dash, and a hyphen between digits
  // (a range: 1972-92, April 22-26) → en dash.
  // "v" between two party names is always "v." ("McCann v The Queen" → "McCann v. The Queen")
  return smartQuotes(String(t ?? '').replace(/\s*--\s*/g, ' \u2014 ').replace(/ - /g, ' \u2013 ').replace(/(\d)-(?=\d)/g, '$1\u2013').replace(/(\S) v (?=[A-Z])/g, '$1 v. '));
}

/** Title as HTML for `set:html` (display only): displayTitle plus the book's own name in italics where it occurs inside a title
 *  ("Locating Justice behind the Walls on the Correctional Map"). Text is HTML-escaped first. */
export const BOOK_NAME_RX = /(Justice\s+behind\s+the\s+Walls|Prisoners\s+of\s+Isolation)/gi;
export function titleHtml(t) {
  const esc = displayTitle(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return esc.replace(BOOK_NAME_RX, '<em>$1</em>').replace(CASE_NAME_RX, '<em>$&</em>').replace(STATUTE_NAME_RX, '<em>$&</em>');
}

/** Statute names in a displayed title are italic (display only): "The Charter of Rights and Freedoms" (cid 13). */
export const STATUTE_NAME_RX = /(?:Canadian )?(?:Charter of Rights and Freedoms|Charter of Rights|Bill of Rights|Federal Court Act)/g;

/** Case names in a displayed title are italic (display only): the full name "McCann v. The Queen", the short forms the book's titles use
 *  ("Twenty Years after McCann", "McCann to Martineau", "The Clark Case", "The Fitzgerald Case"). The list is the case names that occur in titles. */
export const CASE_NAME_RX = /(McCann v\. The Queen)|\b(McCann|Martineau)\b|\b(Clark|Fitzgerald)(?= Case\b)/g;

/** A case-law page's name as HTML: the case name italic, a trailing court or date in parentheses ("(T.D.)", "(C.A.)", "(04/17/1986)") not. */
export function caseNameHtml(name) {
  const s = String(name ?? '').replace(/(\S) v (?=[A-Z])/g, '$1 v. ');
  const m = s.match(/^(.*?)(,?\s+\((?:T\.D\.|C\.A\.|B\.C\.C\.A\.|S\.C\.C\.|\d[^)]*)\))$/);
  const [core, tail] = m ? [m[1], m[2]] : [s, ''];
  const esc = x => x.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<em>${esc(core)}</em>${esc(tail)}`;
}

/** Short form for the sidebar: the part before the first colon (same rule as chapter slugs). */
export function shortTitle(t) {
  return String(t ?? '').split(':')[0].trim();
}

// ── URLs ─────────────────────────────────────────────────────────────────────
function chapterUrlFor(book, c) {
  const base = BOOKS[book].url;
  if (book === 'justice-behind-the-walls') {
    if (c.chapter_slug === 'introduction') return `${base}introduction/`;
    if (c.chapter_slug === 'conclusion') return `${base}conclusion/`;
    return `${base}sector-${c.sector_number}/${c.chapter_slug}/`;
  }
  return `${base}${c.chapter_slug}/`;
}

/**
 * Build the structure of one book.
 * @param {string} book  slug
 * @param {Array<object>} entries  normalised records for ALL books (filtered here)
 */
export function buildBook(book, entries) {
  const meta = BOOKS[book];
  const recs = entries
    .filter(e => e.book === book && e.chapter_slug && e.subsection_slug)
    .map(e => ({ ...e, cid: Number(e.cid), subsection_number: Number(e.subsection_number) || 0 }));

  // group by chapter
  const groups = new Map();
  for (const r of recs) {
    const key = `${r.sector_number ?? ''}|${r.chapter_slug}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }

  const merged = [];            // sub-sections folded into their chapter page
  const urlByCid = new Map();   // every cid → final URL (no redirect chains)
  const chapters = [];

  for (const list of groups.values()) {
    list.sort((a, b) => a.subsection_number - b.subsection_number || a.cid - b.cid);
    const f = list[0];
    const slug = f.chapter_slug;
    const number = f.chapter_number == null || f.chapter_number === '' || Number.isNaN(Number(f.chapter_number))
      ? null : Number(f.chapter_number);
    const isFront = (book === 'justice-behind-the-walls' && slug === 'introduction') || (book === 'prisoners-of-isolation' && slug === 'preface');
    const isBack = book === 'justice-behind-the-walls' && slug === 'conclusion';
    const ch = {
      book, slug, number,
      kind: isFront ? 'front' : isBack ? 'back' : 'chapter',
      sectorNumber: f.sector_number == null ? null : Number(f.sector_number),
      title: f.chapter_title,
      shortTitle: shortTitle(f.chapter_title),
      label: number != null ? `Chapter ${number}` : isBack ? 'Conclusion' : null,
      url: chapterUrlFor(book, f),
      bodyCid: null,
      subs: [],
      firstCid: Math.min(...list.map(r => r.cid)),
    };

    // POI front matter: there is no Preface text (only a nav label in the old site), so
    // Acknowledgments and Introduction are pages of their own at /<slug>/.
    if (book === 'prisoners-of-isolation' && slug === 'preface') {
      for (const r of list) {
        const page = {
          book, slug: r.subsection_slug, number: null, kind: 'front', sectorNumber: null,
          title: r.subsection_title, shortTitle: r.subsection_title, label: null,
          url: `${meta.url}${r.subsection_slug}/`,
          bodyCid: r.cid, subs: [], firstCid: r.cid,
        };
        urlByCid.set(r.cid, page.url);
        chapters.push(page);
      }
      continue;
    }

    let subs = list;
    let intro = null;
    let rule = null;
    if (list.length === 1) {
      intro = list[0]; rule = 'only page of the chapter';
    } else if (!isFront) {
      // Normally the first page; a few POI intro pages (cids 807-809) were
      // scraped late and so sort last by cid, hence the whole list is searched.
      for (const r of list) {
        const rl = introRule(r.subsection_title, ch.title);
        if (rl) { intro = r; rule = r === list[0] ? rl : `${rl}; filed last on the old site`; break; }
      }
    }
    if (intro) {
      ch.bodyCid = intro.cid;
      subs = list.filter(r => r !== intro);
      urlByCid.set(intro.cid, ch.url);
      merged.push({
        cid: intro.cid, rule, book, sectorNumber: ch.sectorNumber,
        chapterLabel: ch.label, chapterTitle: ch.title,
        subTitle: intro.subsection_title, chapterUrl: ch.url,
        oldUrl: list.length === 1 ? null : `${ch.url}${intro.subsection_slug}/`,
      });
    }
    ch.subs = subs.map(r => {
      const url = `${ch.url}${r.subsection_slug}/`;
      urlByCid.set(r.cid, url);
      return { cid: r.cid, slug: r.subsection_slug, title: r.subsection_title, url, number: r.subsection_number };
    });
    chapters.push(ch);
  }

  const byOrder = (a, b) => (a.number ?? Infinity) - (b.number ?? Infinity) || a.firstCid - b.firstCid;
  const front = chapters.filter(c => c.kind === 'front').sort(byOrder);   // by first cid: Acknowledgments, Introduction
  const back = chapters.filter(c => c.kind === 'back').sort(byOrder);
  const main = chapters.filter(c => c.kind === 'chapter');

  let sectors = [];
  if (meta.hasSectors) {
    const nums = [...new Set(main.map(c => c.sectorNumber))].filter(n => n != null).sort((a, b) => a - b);
    sectors = nums.map(n => ({
      number: n, label: `Sector ${n}`, anchor: `sector-${n}`,
      chapters: main.filter(c => c.sectorNumber === n).sort(byOrder),
    }));
  } else {
    sectors = [{ number: null, label: null, anchor: null, chapters: main.sort(byOrder) }];
  }

  const subjectIndex = { kind: 'link', title: 'Subject index', url: `${meta.url}subject-index/` };

  // reading order: every page, chapter page first, then its sub-sections
  const sequence = [];
  const pushChapter = (c) => {
    sequence.push({ url: c.url, title: c.title, label: c.label });
    for (const s of c.subs) sequence.push({ url: s.url, title: s.title, label: null });
  };
  front.forEach(pushChapter);
  sectors.forEach(s => s.chapters.forEach(pushChapter));
  back.forEach(pushChapter);

  const all = [...front, ...sectors.flatMap(s => s.chapters), ...back];

  assertUniqueUrls(book, all, `${meta.url}subject-index/`);

  // cid → { url, title } for index/contents-style links (merged intros link to their chapter)
  const infoByCid = new Map();
  for (const c of all) {
    if (c.bodyCid != null) infoByCid.set(c.bodyCid, { url: c.url, title: c.title });
    for (const s of c.subs) infoByCid.set(s.cid, { url: s.url, title: s.title });
  }
  return { ...meta, front, sectors, back, subjectIndex, chapters: all, sequence, urlByCid, infoByCid, merged };
}

/**
 * Fail the build if two pages of a book resolve to the same URL (the second would silently replace the first:
 * cid 247 was dropped for months because it and cid 248 both had the slug april-28-release-from-segregation-2).
 * Names both pages. Chapter pages count under their body cid (the merged intro), or their title when they have none.
 */
export function assertUniqueUrls(book, chapters, ...reserved) {
  const seen = new Map();
  const errors = [];
  const claim = (url, who) => {
    const key = url.toLowerCase();   // the Worker's lookups are case-insensitive
    if (seen.has(key)) errors.push(`${url}\n    ${seen.get(key)}\n    ${who}`);
    else seen.set(key, who);
  };
  for (const r of reserved) claim(r, 'reserved page');
  for (const c of chapters) {
    claim(c.url, c.bodyCid != null ? `cid ${c.bodyCid} "${c.title}" (chapter page)` : `chapter "${c.title}" (chapter page, no body text)`);
    for (const s of c.subs) claim(s.url, `cid ${s.cid} "${s.title}" (slug ${s.slug}, chapter "${c.title}")`);
  }
  if (errors.length) {
    throw new Error(`${book}: ${errors.length} URL${errors.length > 1 ? 's resolve' : ' resolves'} to more than one page; give one of each pair its own subsection_slug (manual edit + slugs.json + a redirect):\n  ${errors.join('\n  ')}`);
  }
}

/** Prev/next links around a URL in the book's reading order. */
export function neighbours(bookStruct, url) {
  const i = bookStruct.sequence.findIndex(p => p.url === url);
  const link = (p) => p && { title: displayTitle(p.label ? `${p.label} · ${p.title}` : p.title), html: titleHtml(p.label ? `${p.label} · ${p.title}` : p.title), href: p.url };
  return { prev: i > 0 ? link(bookStruct.sequence[i - 1]) : null, next: i >= 0 ? link(bookStruct.sequence[i + 1]) : null };
}
