import { groups, names, type Joint } from './parts';

/** Which physical article owns each measured surface. A mark stays on the
 * engraved article. Rings, seals, switches and optical elements can leave it. */
const index = new Map<number, string>();
const map = (first: number, last: number, name: string) => {
  for (let i = first; i <= last; i++) index.set(i, name);
};
const one = (key: number, name: string) => map(key, key, name);
const set = (start: number, labels: string[]) => labels.forEach((label, i) => one(start + i, label));
const series = (start: number, n: number, stem: string) => {
  for (let i = 0; i < n; i++) one(start + i, stem + ' ' + (i + 1));
};
set(0, ['Front casting', 'Upper seal', 'Magnesium deck', 'Lower seal', 'Sole plate', 'Rear bulkhead']);
for (const [start, dial] of [
  [83, 'EV'],
  [88, 'Mode'],
] as const) {
  set(start, [dial + ' seat', dial + ' spindle', dial + ' knurl', dial + ' trim', dial + ' face']);
}
set(93, [
  'Shutter seat',
  'Command wheel',
  'Command collar',
  'Command tread',
  'Shutter seal',
  'Shutter button',
  'M-Fn socket',
  'M-Fn seal',
  'M-Fn button',
]);
set(105, [
  'Accessory shoe',
  'Shoe bed',
  'Left guide rail',
  'Left spring',
  'Sync pin 1',
  'Sync pin 2',
  'Right guide rail',
  'Right spring',
  'Sync pin 3',
  'Sync pin 4',
  'Centre contact',
]);
map(120, 128, 'Mode face');
map(129, 149, 'EV face');
map(150, 151, 'Magnesium deck');
map(152, 157, 'Power switch');
set(168, ['Flash recess', 'Switch track']);
map(170, 175, 'Flash switch');
map(176, 179, 'Front casting');
one(184, 'Front casting');
set(185, ['Strap insulator L', 'Anchor plate L']);
set(188, ['Strap insulator R', 'Anchor plate R']);
set(191, ['Display carrier', 'Display surround', 'Rear controls plate', 'INFO button', 'MENU button']);
one(197, 'Control wheel');
map(198, 199, 'Q / SET');
set(202, ['Display seal', 'Panel frame', 'Cover glass', 'LCD']);
for (const [n, k] of [
  [206, 'L'],
  [210, 'R'],
] as const)
  set(n, ['Hinge ' + k, 'Pivot ' + k, 'Bushing ' + k + '1', 'Bushing ' + k + '2']);
map(214, 215, 'Display surround');
set(216, [
  'Movie seal',
  'Movie button',
  'INFO seal',
  'INFO button',
  'MENU seal',
  'MENU button',
  'Play seal',
  'Play button',
  'Movie button',
  'Thumb seat',
]);
map(226, 231, 'Thumb pad');
set(237, [
  'LED surround',
  'Status LED',
  'Rear encoder',
  'Wheel spring',
  'Control wheel',
  'Wheel bevel',
  'Control wheel',
  'Control wheel',
  'Q / SET',
]);
map(246, 253, 'Control wheel');
one(254, 'Play button');
map(255, 262, 'Control wheel');
set(263, [
  'AF bezel',
  'LED carrier',
  'AF lamp',
  'Release collar',
  'Release seal',
  'Release button',
  'Magnesium deck',
  'Front casting',
  'Mount insulator',
  'EF-M register',
]);
one(275, 'Stray light trap');
set(301, ['Throat', 'Sensor light trap', 'Sensor frame', 'Sensor carrier', 'CMOS', 'Low-pass filter']);
series(307, 3, 'Bayonet tab');
set(311, [
  'Shoe tongue',
  'Shoe slider',
  'Foot rubber',
  'Viewfinder neck',
  'EVF catch',
  'EVF release',
  'EVF release',
  'Finder cap',
  'Cap trim',
  'Finder barrel',
  'Lower flat',
  'Upper flat',
  'Dioptre bearing',
  'Dioptre bezel',
  'Dioptre dial',
  'Eyecup',
  'Eyepiece rim',
  'Eyepiece hood',
  'Ocular glass',
  'Ocular seat',
  'Finder cap',
  'EVF catch',
  'Finder barrel',
]);
set(334, [
  'Rear bezel',
  'Rear seat',
  'Rear cone',
  'Rear joint',
  'Scale ring',
  'Scale ring',
  'Scale ring',
  'Zoom sleeve',
  'Zoom collar',
  'Zoom grip',
  'Focusing seam',
  'Focus bearing',
  'Focus ring',
  'Focus rim',
  'Retaining lip',
  'Internal trap',
  'Core',
  'Inner barrel',
  'Guide',
  'Lock bed',
  'Zoom switch',
  'Zoom switch',
  'Moving tube',
  'Hood seam',
  'Hood socket',
]);
series(359, 3, 'Hood lug');
map(362, 364, 'Filter thread');
set(365, ['Front inscription', 'Antireflection lip']);
series(367, 6, 'Flare trap');
one(373, 'Light cone');
series(374, 4, 'Stop ring');
set(378, [
  'Front cell',
  'Element seal',
  'Glass stop',
  'Aperture ring',
  'Element 10',
  'Element 9',
  'Element 8',
]);
series(385, 4, 'Fresnel lip');
set(389, ['Pupil', 'Field mask']);
map(391, 399, 'Front inscription');
map(400, 401, 'Moving tube');
one(402, 'Lens stop');
map(403, 404, 'Scale ring');
map(405, 410, 'Zoom sleeve');
one(411, 'Scale ring');
one(412, 'Zoom sleeve');
map(413, 414, 'Adapter bell');
set(415, ['EF-M plate', 'Adapter seal', 'Adapter neck', 'Adapter bell']);
series(419, 14, 'Adapter baffle');
set(433, ['EF gasket', 'Adapter rim', 'Retaining band', 'EF register']);
set(452, ['Adapter neck', 'Adapter bell', 'Adapter catch']);
map(455, 461, 'Adapter release');
set(462, ['Filter mount', 'Filter bezel']);
map(464, 468, 'Filter thread');
one(469, 'Crown');
series(470, 4, 'Crown baffle');
map(474, 476, 'Internal knurl');
set(477, [
  'Element 14',
  'Front shoulder',
  'Outer seat',
  'Front seam',
  'L signature ring',
  'Outer shade',
  'Name ring',
  'Outer rebate',
  'Range housing',
  'Distance collar',
  'Focus bezel',
  'Focus ring',
  'Rear seam',
  'Rubber grip',
  'Motor gap',
  'Motor tube',
  'Sealing lip',
  'Collar',
  'Rear neck',
  'Mount edge',
  'Bayonet gasket',
  'Focus ring',
]);
set(509, ['Collar', 'Rear neck', 'Switch seal', 'Switch plate']);
one(518, 'AF gate');
map(519, 522, 'AF switch');
one(523, 'Limit gate');
map(524, 527, 'Range limiter');
set(528, ['Scale seal', 'Scale rim', 'Scale glass', 'Scale shade', 'Scale rim', 'Scale rim', 'Scale rim']);
map(535, 542, 'Name ring');
map(543, 553, 'Distance strip');
map(554, 563, 'Switch plate');
one(564, 'Glass retainer');
series(565, 10, 'Inner baffle');
set(575, ['Element 13', 'Stop ring', 'Field stop', 'Rear seat', 'Element 12', 'Iris carrier']);
series(581, 8, 'Iris leaf');
one(589, 'Aperture mask');
one(332, 'Viewfinder neck');
one(462, 'Optical tube');
export function measuredItem(key: number, joint: Joint) {
  if (joint === 'grip') return 'Grip leather';
  return index.get(key) ?? names[groups[joint]];
}
// Retire the earlier base, blind port plugs and drawn fasteners. The new
// machinings include both halves of each interface, including the holes.
export const replaced = (k: number) =>
  k === 4 ||
  (k >= 7 && k <= 82) ||
  (k >= 102 && k <= 104) ||
  (k >= 116 && k <= 119) ||
  (k >= 158 && k <= 167) ||
  (k >= 180 && k <= 183) ||
  (k >= 437 && k <= 451) ||
  (k >= 499 && k <= 508) ||
  (k >= 513 && k <= 517);
