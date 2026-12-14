// Voices (old site: 03_voices_*), now a section of the Gallery (/gallery/voices/). The Words pages' content on the old site was images (scans), with these captions (verbatim); the Art group (the murals) is the Gallery's Aboriginal Murals section.
export interface VoicePage {
  slug: string;
  title: string;          // as listed on the old Voices index
  heading: string;        // page heading
  caption: string;        // caption text from the old page, verbatim
  images: { src: string; alt: string }[];
}

export const voices: VoicePage[] = [
  {
    slug: 'churchill', title: 'Speech – Churchill', heading: 'Speech by Winston Churchill, 1910',
    caption: 'Speech by Winston Churchill, 1910',
    images: [
      { src: '/gallery/voices/words/win1.jpg', alt: 'Title page of The Parliamentary Debates (Official Report), House of Commons, sixth volume of session 1910' },
      { src: '/gallery/voices/words/win2.jpg', alt: 'Page from the same volume: “His Majesty’s Government — Principal Officers of State”, Right Hon. H. H. Asquith’s administration, listing the Cabinet (Home Department: Rt. Hon. Winston S. Churchill)' },
      { src: '/gallery/voices/words/win3.jpg', alt: 'Hansard, House of Commons, 20 July 1910, Supply (Report), Home Office, pages 1353–1354: the end of Churchill’s speech on the treatment of crime and criminals, followed by the division list' },
    ],
  },
  {
    slug: 'harpine', title: 'Poem – Harpine', heading: 'Poem by David “davi” Harpine',
    caption: 'Poem by David "davi" Harpine.',
    images: [{ src: '/gallery/voices/poetry/poem_harpine.jpg', alt: 'Handwritten poem “No Human Contact”, June 1996, Kent Maximum Security Prison, signed David “davi” Harpine' }],
  },
  {
    slug: 'gallant', title: 'Poems – Gallant', heading: 'Poems by Jason Gallant',
    caption: 'Poems by Jason Gallant',
    images: [
      { src: '/gallery/voices/poetry/poem_gallant_01.jpg', alt: 'Typed poem “Escape From the Demon’s Lair” by Jason Gallant' },
      { src: '/gallery/voices/poetry/poem_gallant_02.jpg', alt: 'Typed poem “One Way Track” by Jason Gallant' },
      { src: '/gallery/voices/poetry/poem_gallant_03.jpg', alt: 'Typed poem “To My Love From Prison” by Jason Gallant' },
    ],
  },
];
