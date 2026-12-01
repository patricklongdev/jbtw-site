# Search architecture

Site search for Justice Behind the Walls: Pagefind's default UI in a dropdown panel under the header,
loaded lazily, styled to match the book design. The same approach as lifeoflawasart.ca (same author),
with that site's gaps closed (focus trap, shortcut hint, `:focus-visible`, translated placeholder) and the
build hardened so a stale index can never ship.

## Overview

- **Static, client-side search.** Pagefind indexes the finished HTML at build time; the browser downloads
  the index in small pieces only for the words searched. No server, no API.
- **One panel for every page.** `SearchPanel.astro` lives in `BaseLayout.astro`. Nothing is fetched until
  the first time someone opens search.
- **Opens** from the nav magnifier (`#search-toggle`) or Ctrl/Cmd+K. **Closes** from the icon, the backdrop,
  the shortcut, or Escape (also from inside the input or a filter). Focus returns to the icon.
- **One filter**, "Source": Justice Behind the Walls, Prisoners of Isolation, Case law, Appendices & reports,
  Site pages. Each result shows a context line (e.g. "Justice Behind the Walls · Sector 2 · Chapter 3").

## Diagram

```
 build (npm run build)
 ┌───────────────────────────────────────────────────────────────────────────────┐
 │ pre-build.mjs      fail if public/pagefind/ exists; rm -rf dist/                │
 │ sync-content.mjs   MDX → src/content (footnote back-links get data-pagefind-ignore) │
 │ generate-redirects → worker.js                                                  │
 │ astro build        pages with data-pagefind-body / -filter / -meta  → dist/     │
 │ pagefind --site dist   index → dist/pagefind/ ONLY                              │
 │ report-search.mjs  prints page_count + index size                               │
 └───────────────────────────────────────────────────────────────────────────────┘
                                     │ deploy (Cloudflare Workers + static assets)
                                     ▼
 browser ── click icon / ⌘K ──► SearchPanel.astro script
                                  │  first open only (loaded flag)
                                  ├─► /pagefind/pagefind-ui.css, /pagefind/pagefind-ui.js
                                  │      new PagefindUI({ element:'#search', showSubResults:true,
                                  │        resetStyles:false, translations, processResult })
                                  └─► /pagefind/* index pieces fetched per query
                         worker.js: /pagefind/* falls through to env.ASSETS.fetch (untouched)
```

## Dependencies

- `pagefind` **1.5.2, pinned exactly** in `package.json` (dev dependency; `npx pagefind` indexes, the UI
  files are copied to `dist/pagefind/` by the same command). Bump deliberately and re-test.
- No other runtime dependencies. The UI is Pagefind's stock UI (`pagefind-ui.js` / `.css`).
- `wrangler.jsonc` has `assets.run_worker_first: true` (for the noindex header, see
  `scripts/generate-redirects.mjs`); `/pagefind/*` requests pass through the Worker unchanged
  (no redirect key matches them; the original request goes to `env.ASSETS.fetch`).

## Indexing

Pagefind only indexes pages that contain `data-pagefind-body` once any page does. Indexed:

| Page type | Where the attribute is | Source filter | Context line |
|---|---|---|---|
| Book chapter and sub-section pages | `<main>` via `BaseLayout` `search` prop (set in `ChapterLayout`) | Justice Behind the Walls / Prisoners of Isolation | `<Book> · Sector n · Chapter n` (POI: `<Book> · Chapter n`; unnumbered: sector or label) |
| Case law | `<article>` in `resources/case-law/[slug]` | Case law | Case law |
| Appendices | `<article>` in `resources/appendices/[slug]` | Appendices & reports | Appendix A/B/C |
| Arbour Report sections | `<article>` in `resources/arbour-report/[slug]` | Appendices & reports | Arbour Report |
| About, Resources, newsletter, Gallery section pages | `<main>` via `search` prop | Site pages | About / Resources / Gallery (the `/gallery/` index is not indexed) |

**Not indexed (no attribute):** both books' contents pages, both subject indexes, the home page, contact,
the case-law and Arbour index pages. Subject indexes would swamp results with term lists.

**Ignored inside indexed pages** (`data-pagefind-ignore`): the sidebar, prev/next, the "In this chapter"
list, the CHAPTER label and linked chapter label, the breadcrumb on resource pages, the gallery jump nav,
footnote back-links (`↩`) and footnote reference markers (`[n]`, added in `sync-content.mjs`). A chapter page
with no intro text therefore indexes only its title.

**Metadata.** The result title is the page `<h1>`, so the display dash rules (– and —) carry into results.
The `<h1>` stays in the indexed content on purpose: marking it `data-pagefind-ignore` with
`data-pagefind-meta="title"` (tried 2026-12-01) cleaned the excerpts but made title-match queries rank worse
("Big Scoop" and "McCann" no longer put the chapter page first) and dropped the 6 chapter pages that have only
a title and a list, so it was reverted.
`data-pagefind-meta="context:…"` provides the context line. The gallery's first image is marked
`image[src], image_alt[alt]`, so gallery results are the only ones with a thumbnail; the UI's empty
thumbnail placeholder is hidden for everything else in CSS. Gallery section headings carry their ids so
results can link to a section.

## UI

- Markup + script: `src/components/SearchPanel.astro`. Trigger: `SiteNav.astro`.
- **Lazy load:** `loadUI()` appends the stylesheet and script on the first open; a `loaded` flag prevents
  double loading.
- **Translations** (no timeout hacks): placeholder "Search the books and case law", no-results
  "No results for [SEARCH_TERM]", result counts, loading text, "Clear search", "Load more results".
- **Context line:** Pagefind's UI has no slot for custom meta, so `processResult` records each result's
  context by URL and a `MutationObserver` inserts a `.chapter-label.search-context` line above the title
  (the same class as the CHAPTER N label).
- **Shortcut hint:** `⌘K` on Mac, `Ctrl K` elsewhere (trigger tooltip, `aria-keyshortcuts`, and the hint at
  the right of the input: "⌘K / ESC TO CLOSE"; hidden on mobile).
- **Focus:** the input is focused on open (after the UI loads on first open); Tab is trapped inside the
  panel while open; focus returns to the trigger on close.

## Styling

All in `public/styles/global.css`, "Search panel" section. No new colours: the site's existing values are
named once as tokens at `:root` (`--ink`, `--paper`, `--bs-mute`, `--bs-navy`, `--bs-rule`, `--tint`) and
mapped to `--pagefind-ui-*` (text, background, border, primary, tag, font; scale 1).

- **Panel:** page background, 1px hairline bottom border (`--bs-rule`, the sidebar's border), no shadow or
  radius. Fixed under the header (`--search-top`, the visible bottom of the header, updated on scroll), max
  height viewport minus header, own scroll. Width = the reading column (`--book-measure` + padding); on book
  pages at ≥1024px it starts to the right of the sidebar so it lines up with the content column.
- **Backdrop:** a very light veil (6% ink) below the header. The hairline carries most of the separation.
- **Input:** no box; 1px underline, navy on focus; sans 1.1rem; mid-grey placeholder; magnifier flush left;
  mid-grey × for clear; hint at the right in small letter-spaced caps.
- **Results:** hairline-separated; context line in the CHAPTER N label style; title Georgia, navy, underline on
  hover; excerpt Georgia ink 0.9rem; sub-results under the sidebar's light guide line; `<mark>` is navy on
  `--tint`, never yellow.
- **Filter:** "SOURCE" in letter-spaced caps over a row of plain native checkboxes (14px sans).
- **Specificity:** Pagefind's rules carry a Svelte hash class and load after ours, so every override is
  prefixed `#search-panel` rather than using `!important`.
- **Dark mode:** the site has none, so none here.

## Behaviour

- Search and the mobile "Contents" drawer (and the mobile menu) never show together: each dispatches
  `jbtw:overlay-open` with its name when it opens, and the others close without taking focus.
- Mobile (<1024px): full-width panel under the header, hint hidden, input still focused.
- ARIA: trigger has `aria-label`, `aria-expanded`, `aria-controls`, `aria-haspopup="dialog"`,
  `aria-keyshortcuts`; panel has `role="dialog"`, `aria-modal="true"`, `aria-label`. Escape closes and
  returns focus to the trigger, including from inside the input or a filter (the input's own
  clear-on-Escape is suppressed). Trigger has a navy `:focus-visible` ring.
- Page scroll is locked (`body.search-open`) while the panel is open.

## Build and deploy

- `npm run build`: `pre-build.mjs` → `sync-content.mjs` → `generate-redirects.mjs` → `astro build` →
  `pagefind --site dist` → `report-search.mjs`.
- **Index only in `dist/pagefind/`.** `pre-build.mjs` **fails the build if `public/pagefind/` exists** (astro
  copies `public/` into `dist/`, so a stale index there would be deployed with removed content) and starts
  from an empty `dist/`.
- `report-search.mjs` prints the Pagefind version, `page_count` from `pagefind-entry.json` and the index size
  (currently ~326 pages, ~4.8 MB).
- Deploy: Cloudflare Workers Builds. Pushes to `main` deploy production; other branches get a preview URL.
  Everything off `www.justicebehindthewalls.net` is `noindex, nofollow` (so search engines skip previews), which
  does not affect on-site Pagefind search.
- To verify after a change: search a few terms on the preview; grep a distinctive excluded string out of the
  decompressed fragments (`dist/pagefind/fragment/*` are gzip) and expect no hit.

## Site-specific assumptions

- Book pages come from `ChapterLayout`; context lines depend on `book.title`, sector number and chapter label
  from `src/lib/book-structure.mjs`. Changing those changes the context text.
- Titles use `displayTitle()` (" - " → –, "--" → —); search results inherit it from the `<h1>`.
- Footnotes are raw HTML in the MDX (`<sup id="fnref-n">`, `<a href="#fnref-n">↩</a>`); `sync-content.mjs`
  adds the ignore attribute to them. If the footnote markup changes, update the two regexes there.
- Gallery images live in `public/gallery/…`; the page-level result image is the first image of the first
  section.
- One filter (`source`) only. Add values by changing the `source:` strings in the page templates.
- The site's `site` URL is `https://www.justicebehindthewalls.net` (used for JSON-LD, not search).
