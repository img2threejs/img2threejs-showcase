import { demoPath } from '../share';

// Metadata only. The gallery card, the router and the share pages read this file,
// so nothing here may import Three.js or the model.
const id = 'serpent-katana';

export const serpentKatana = {
  id,
  updatedAt: '2026-12-27',
  title: 'Serpent Katana',
  subjectClass: 'object',
  blurb:
    'A katana with an eye inside its blade and a small serpent that winds round the steel for ever. '
    + 'Play the 18-second performance, orbit the sword or look closely at its fittings. It is all procedural Three.js.',
  shareDescription:
    'Watch a small serpent wind round a katana, play the 18-second performance and look closely at the eye in the blade, built in Three.js.',
  referenceImage: import.meta.env.BASE_URL + 'references/' + id + '.webp',
  imageAlt:
    'Katana with a wrapped handle above its black and gold scabbard, a horned serpent coiling behind them against a dark background',
  imageLabel: 'Rendered scene',
  href: demoPath(id, import.meta.env.BASE_URL),
  status: 'final',
  generationLabel: 'Three.js study',
  generatedWith: 'Built in Three.js by Ling-3.3-flash · img2threejs showcase',
  referenceLabel: 'Rendered scene',
  linkLabel: 'Open Serpent Katana',
  viewLabel: 'Live 3D on open',
} as const;

export const serpentDocumentTitle = serpentKatana.title + ' · img2threejs';
