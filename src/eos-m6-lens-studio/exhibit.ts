import { demoPath } from '../share';

// Keep this metadata independent of the viewer. The gallery and the route
// fallback need the title and thumbnail without importing Three.js or the model.
const id = 'eos-m6-lens-studio';

export const lensStudio = {
  id,
  updatedAt: '2026-12-14',
  title: 'Canon EOS M6 · Lens Studio',
  subjectClass: 'object',
  blurb:
    'Assemble a silver EOS M6 and three interchangeable lenses piece by piece. Explore the battery bay, turn the dials and try a simulated macro photograph.',
  referenceImage: import.meta.env.BASE_URL + 'references/' + id + '.webp',
  imageAlt:
    'Silver Canon EOS M6 with a detachable electronic finder and the long, red-ringed 180mm macro lens aligned for mounting',
  imageLabel: 'Rendered scene',
  href: demoPath(id, import.meta.env.BASE_URL),
  status: 'working',
  generationLabel: 'Three.js',
  generatedWith: 'img2threejs · Three.js · Camera · EF-M 22mm · 15–45mm · EF 180mm Macro',
  referenceLabel: 'Product Study',
  linkLabel: 'Open Lens Studio',
  viewLabel: 'Live 3D on open',
} as const;

export const lensDocumentTitle = lensStudio.title + ' · img2threejs';
