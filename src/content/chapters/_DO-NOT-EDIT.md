# Do not edit files in this folder

`src/content/chapters/` is a **generated copy**. `scripts/sync-content.mjs` overwrites every `.mdx` file here on each build
(it sanitises the text and rewrites old-domain links).

The canonical book text is **`jbtw-scraper/output/mdx/`**. Make text changes there, record them in
`jbtw-scraper/corrections.csv` (archive typos), `photos.csv` (photos) or `manual-edits.csv` (a described manual edit),
and see `text-change-report.md` there. Then run `node scripts/sync-content.mjs` (or any build).

`_sync-manifest.json` holds a hash of every file the sync wrote. If a file here is changed any other way, the next build
fails and names the file (`SYNC_ALLOW_DRIFT=1` overwrites it anyway). `node scripts/sync-content.mjs --check` also reports
a copy that is stale relative to `output/mdx/`.

This file starts with `_`, so Astro's content collection ignores it.
