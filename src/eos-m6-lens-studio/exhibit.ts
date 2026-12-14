// Keep this metadata independent of the viewer. The gallery and the route
// fallback need the title and thumbnail without importing Three.js or the model.
const id = 'eos-m6-lens-studio';

export const lensStudio = {
  id,
  updatedAt: '2026-12-14',
  title: 'Canon EOS M6 · Lens Studio',
  subjectClass: 'object',
  blurb:
    'Mount three lenses on a silver Canon EOS M6. Turn the dials, tilt the display and explore the 180mm macro from its adapter to its front element.',
  referenceImage: import.meta.env.BASE_URL + 'references/' + id + '.webp',
  imageAlt:
    'Silver Canon EOS M6 with a detachable electronic finder and the long, red-ringed 180mm macro lens aligned for mounting',
  imageLabel: 'Rendered scene',
  href: '#/demo/' + id,
  status: 'working',
  generationLabel: 'Three.js',
  generatedWith: 'img2threejs · Three.js · Camera · EF-M 22mm · 15–45mm · EF 180mm Macro',
  referenceLabel: 'Product Study',
  linkLabel: 'Open Lens Studio',
  viewLabel: 'Live 3D on open',
} as const;
