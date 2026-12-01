// Voices (old site: 03_voices_*). Content on the old pages was images (scans), with these captions.
export interface VoicePage {
  group: 'words' | 'art';
  slug: string;
  title: string;          // as listed on the old Voices index
  heading: string;        // page heading
  caption: string;        // caption text from the old page, verbatim
  images: { src: string; alt: string }[];
  grid?: boolean;
}

export const voices: VoicePage[] = [
  {
    group: 'words', slug: 'churchill', title: 'Speech – Churchill', heading: 'Speech by Winston Churchill, 1910',
    caption: 'Speech by Winston Churchill, 1910',
    images: [
      { src: '/voices/words/win1.jpg', alt: 'Title page of The Parliamentary Debates (Official Report), House of Commons, sixth volume of session 1910' },
      { src: '/voices/words/win2.jpg', alt: 'Page from the same volume: “His Majesty’s Government — Principal Officers of State”, Right Hon. H. H. Asquith’s administration, listing the Cabinet (Home Department: Rt. Hon. Winston S. Churchill)' },
      { src: '/voices/words/win3.jpg', alt: 'Hansard, House of Commons, 20 July 1910, Supply (Report), Home Office, pages 1353–1354: the end of Churchill’s speech on the treatment of crime and criminals, followed by the division list' },
    ],
  },
  {
    group: 'words', slug: 'harpine', title: 'Poem – Harpine', heading: 'Poem by David “davi” Harpine',
    caption: 'Poem by David "davi" Harpine.',
    images: [{ src: '/voices/poetry/poem_harpine.jpg', alt: 'Handwritten poem “No Human Contact”, June 1996, Kent Maximum Security Prison, signed David “davi” Harpine' }],
  },
  {
    group: 'words', slug: 'gallant', title: 'Poems – Gallant', heading: 'Poems by Jason Gallant',
    caption: 'Poems by Jason Gallant',
    images: [
      { src: '/voices/poetry/poem_gallant_01.jpg', alt: 'Typed poem “Escape From the Demon’s Lair” by Jason Gallant' },
      { src: '/voices/poetry/poem_gallant_02.jpg', alt: 'Typed poem “One Way Track” by Jason Gallant' },
      { src: '/voices/poetry/poem_gallant_03.jpg', alt: 'Typed poem “To My Love From Prison” by Jason Gallant' },
    ],
  },
  {
    group: 'art', slug: 'aboriginal-murals', title: 'Aboriginal Murals', heading: 'Aboriginal Murals',
    caption: 'Aboriginal murals at Matsqui Institution. Their cultural and symbolic meaning is explained in Sector 2, Chapter 1 of Justice behind the Walls.',
    grid: true,
    images: Array.from({ length: 9 }, (_, i) => ({ src: `/voices/art/ab_art_0${i + 1}.jpg`, alt: `Aboriginal mural at Matsqui Institution (${i + 1} of 9)` })),
  },
];
