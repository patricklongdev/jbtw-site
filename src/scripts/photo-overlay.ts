// Photo overlay (the full-size view of a photo widget's thumbnail). Loaded once by ChapterLayout, so every book page has it
// (it used to live in PhotoWidget.astro, and chapter pages such as Ch. 1 of Prisoners of Isolation never received it: their
// thumbnails opened the bare image file).
// One overlay per page, created on first use. Thumbnails stay plain links to the full-size image, so nothing here is needed without JavaScript.
// The overlay steps through the photos of the clicked photo's group; a single photo has no previous/next.
// The close button (x) sits outside the scrolling region and is fixed to the panel's top-right corner, so a tall image or a long caption can never push it away.

let scope: string | null = null;                                                     // the group id of the opened photo, or null
let lone: HTMLElement | null = null;                                                 // the opened photo when it is not in a group (it never steps to other photos)
const widgets = () => scope === null ? (lone ? [lone] : [])
  : Array.from(document.querySelectorAll<HTMLElement>('.photo-widget:has(.photo-widget__link)'))   // static figures have no overlay
    .filter((w) => w.dataset.group === scope);
let dialog: HTMLDialogElement | null = null;
let current = 0;
let opener: HTMLElement | null = null;

function build(): HTMLDialogElement {
  const d = document.createElement('dialog');
  d.className = 'photo-overlay';
  d.setAttribute('aria-label', 'Photo');
  d.setAttribute('data-pagefind-ignore', '');
  d.innerHTML = `
    <div class="photo-overlay__panel">
      <button type="button" class="photo-overlay__close" aria-label="Close">&times;</button>
      <div class="photo-overlay__scroll">
        <div class="photo-overlay__stage">
          <button type="button" class="photo-overlay__nav photo-overlay__prev" aria-label="Previous photo">&#8249;</button>
          <img class="photo-overlay__img" alt="" decoding="async" />
          <button type="button" class="photo-overlay__nav photo-overlay__next" aria-label="Next photo">&#8250;</button>
        </div>
        <div class="photo-overlay__caption"></div>
      </div>
    </div>`;
  document.body.appendChild(d);
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });              // backdrop (the dialog box itself, outside the panel)
  d.querySelector('.photo-overlay__close')!.addEventListener('click', () => d.close());
  d.querySelector('.photo-overlay__prev')!.addEventListener('click', () => show(current - 1));
  d.querySelector('.photo-overlay__next')!.addEventListener('click', () => show(current + 1));
  d.addEventListener('keydown', (e) => {
    if (e.key === 'Tab') {                                                             // keep focus inside the dialog
      const f = Array.from(d.querySelectorAll<HTMLElement>('button')).filter((b) => b.offsetParent !== null);
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1], at = document.activeElement;
      if (e.shiftKey && (at === first || !d.contains(at))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (at === last || !d.contains(at))) { e.preventDefault(); first.focus(); }
    }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); show(current - 1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); show(current + 1); }
  });
  d.addEventListener('close', () => { document.documentElement.classList.remove('photo-overlay-open'); opener?.focus(); });
  return d;
}

function show(i: number) {
  const list = widgets();
  if (!list.length || !dialog) return;
  current = (i + list.length) % list.length;
  const w = list[current];
  const link = w.querySelector<HTMLAnchorElement>('.photo-widget__link')!;
  const img = dialog.querySelector<HTMLImageElement>('.photo-overlay__img')!;
  img.src = link.getAttribute('href')!;
  img.width = Number(link.dataset.fullWidth);
  img.height = Number(link.dataset.fullHeight);
  img.alt = w.querySelector('img')!.alt;
  dialog.querySelector('.photo-overlay__caption')!.innerHTML = w.querySelector('figcaption')!.innerHTML;
  dialog.classList.toggle('photo-overlay--single', list.length < 2);
  opener = link;
}

document.addEventListener('click', (e) => {
  const link = (e.target as HTMLElement).closest?.('.photo-widget__link') as HTMLAnchorElement | null;
  if (!link || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  if (typeof HTMLDialogElement === 'undefined') return;                                // no <dialog>: follow the link
  e.preventDefault();
  dialog ??= build();
  const widget = link.closest('.photo-widget') as HTMLElement;
  scope = widget.dataset.group ?? null;
  lone = scope === null ? widget : null;
  show(widgets().indexOf(widget));
  opener = link;
  document.documentElement.classList.add('photo-overlay-open');
  dialog.showModal();                                                                  // modal: Escape closes, focus stays inside, page is inert
  dialog.querySelector<HTMLElement>('.photo-overlay__close')!.focus();
});
