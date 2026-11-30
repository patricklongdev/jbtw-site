import { getCollection } from 'astro:content';
import { buildBook, BOOKS, neighbours } from './book-structure.mjs';

export { BOOKS, neighbours };
export type BookSlug = 'justice-behind-the-walls' | 'prisoners-of-isolation';

let cache: Promise<{ entries: any[]; byCid: Map<number, any>; books: Record<string, any> }> | null = null;

/** Structure of both books plus the collection entries by cid (memoised per build). */
export function getBooks() {
  cache ??= (async () => {
    const entries = await getCollection('chapters');
    const byCid = new Map<number, any>();
    const records = entries
      .filter(e => e.data.book && e.data.chapter_slug && e.data.subsection_slug)
      .map(e => {
        byCid.set(e.data.cid, e);
        return {
          cid: e.data.cid,
          book: e.data.book,
          sector_number: e.data.sector_number ?? null,
          chapter_number: e.data.chapter_number ?? null,
          chapter_title: e.data.chapter_title ?? e.data.chapter ?? e.data.title,
          chapter_slug: e.data.chapter_slug,
          subsection_slug: e.data.subsection_slug,
          subsection_title: e.data.subsection_title ?? e.data.title,
          subsection_number: e.data.subsection_number ?? 0,
        };
      });
    const books: Record<string, any> = {};
    for (const slug of Object.keys(BOOKS)) books[slug] = buildBook(slug, records);
    return { entries, byCid, books };
  })();
  return cache;
}

export async function getBook(slug: BookSlug) {
  const { books, byCid } = await getBooks();
  return { book: books[slug], byCid };
}
