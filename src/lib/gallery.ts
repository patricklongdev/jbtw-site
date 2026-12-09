import data from '../data/gallery-captions.json';

export interface GalleryImage { filename: string; caption: string; alt?: string; width: number; height: number }   // caption may be empty (the murals share one intro line); alt overrides the caption-derived alt text
export interface GallerySection {
  id: string; slug: string; title: string; url: string;
  /** optional line above the photos, for a set that shares one caption */
  intro?: string;
  images: GalleryImage[];
  /** one representative photo for the landing page (see REPRESENTATIVE) */
  cover: { src: string; width: number; height: number; alt: string };
  countLabel: string;
}

// First photo of each section, except Matsqui: its first photo (a note in a cell) is a weak opener, so the
// perimeter fence and main cell block is used instead.
const REPRESENTATIVE: Record<string, string> = { matsqui: 'matsqui_12.jpg' };

export const imageUrl = (sectionId: string, filename: string) => `/gallery/${sectionId}/${filename}`;

export const sections: GallerySection[] = (data.sections as any[]).map((s) => {
  const pick = s.images.find((i: GalleryImage) => i.filename === REPRESENTATIVE[s.id]) ?? s.images[0];
  return {
    id: s.id, slug: s.slug, title: s.title, url: `/gallery/${s.slug}/`, intro: s.intro,
    images: s.images,
    cover: { src: imageUrl(s.id, pick.filename), width: pick.width, height: pick.height, alt: pick.alt ?? pick.caption.split('\n')[0] },
    countLabel: `${s.images.length} photo${s.images.length === 1 ? '' : 's'}`,
  };
});

export const video = {
  title: 'Video', url: '/gallery/video/', countLabel: '4 clips',
  cover: { src: '/gallery/video/hanson_interview_01-poster.jpg', width: 320, height: 240, alt: 'Greg Hanson interview, Part 01' },
};

/** Order used by the section nav line and prev/next: the five photo sections, then Video. */
export const order = [
  ...sections.map((s) => ({ key: s.slug, title: s.title, url: s.url, label: s.title })),
  { key: 'video', title: 'Video', url: video.url, label: 'Video →' },
];

export function neighbours(key: string) {
  const i = order.findIndex((o) => o.key === key);
  return { prev: i > 0 ? order[i - 1] : null, next: i >= 0 && i < order.length - 1 ? order[i + 1] : null };
}
