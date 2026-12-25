import { demoPath } from '../share';

// Metadata only. The gallery card, the router and the share pages read this file,
// so nothing here may import Three.js or the model.
const id = 'dragon-revolver';

export const dragonRevolver = {
  id,
  updatedAt: '2026-12-25',
  title: 'Dragon Revolver',
  subjectClass: 'object',
  blurb:
    'An invented fantasy prop with a dragon for a barrel. Turn up the fire, swing the cylinder open and pick out its named parts. '
    + 'Every surface is procedural. It was designed from scratch, not reconstructed from a photo.',
  shareDescription:
    'Turn up the fire, swing the cylinder open and explore the named parts of an invented dragon revolver, built entirely from procedural Three.js code.',
  referenceImage: import.meta.env.BASE_URL + 'references/' + id + '.webp',
  imageAlt:
    'Engraved dark steel and gold revolver with a red leather grip and a dragon head for a muzzle, breathing fire against a black background',
  imageLabel: 'Rendered scene',
  href: demoPath(id, import.meta.env.BASE_URL),
  status: 'final',
  generationLabel: 'Three.js study',
  generatedWith: 'Procedural Three.js · concept and sample code by Claude Opus 5.6 · modules rewritten by Ling-3.3-flash',
  referenceLabel: 'Original concept',
  linkLabel: 'Open Dragon Revolver',
  viewLabel: 'Live 3D on open',
} as const;

export const dragonDocumentTitle = dragonRevolver.title + ' · img2threejs';
