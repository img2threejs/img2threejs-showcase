// Main frame plate and the raised side plate behind the recoil shield.
// Both are flat extrusions: engraved faces, plain steel sides and bevel.
import * as THREE from 'three';
import { extrude, smoothShape } from './weapon-geo.js';
import { engravedPlate, roundedRectHole } from './weapon-body-frame-engraving.js';

const mesh = (g, m) => new THREE.Mesh(g, m);

// Frame outline: (x, y, 1 = sharp corner). The window is cut through the middle.
const FRAME_OUTLINE = [
  [.40, .70, 1], [.1, .735], [-.5, .74], [-.72, .80], [-.86, .80], [-.93, .72, 1],
  [-.95, .56, 1], [-1.06, .40], [-1.2, .33], [-1.40, .33], [-1.47, .27], [-1.36, .17],
  [-1.27, .0], [-1.26, -.22], [-1.2, -.42, 1], [-.9, -.47], [-.4, -.45], [.12, -.47],
  [.30, -.42], [.40, -.22, 1],
];
const FRAME_WINDOW = [-.745, -.30, .20, .60, .05]; // x0, y0, x1, y1, corner radius
const FRAME_DEPTH = .36, FRAME_BEVEL = .028, FRAME_BEVEL_SEGMENTS = 4;
const FRAME_MAP = { x0: -1.5, y0: -.5, x1: .45, y1: .85 };
// Filigree starts: (x, y, heading, length, curl, line width, child depth)
const FRAME_SCROLLS = [
  [-.80, -.30, 1.9, .75, -1.5, .011, 2], [-1.17, -.33, 1.35, .6, 1.5, .010, 2],
  [-.84, .66, -2.1, .42, 1.4, .009, 1], [.17, -.38, 3.0, .42, -1.2, .008, 1],
  [-.72, -.38, .1, .42, 1.2, .008, 1], [.33, -.25, 1.7, .5, 1.3, .008, 1],
  [.32, .5, -1.5, .3, -1.3, .008, 1], [-1.22, .27, -.3, .35, -1.4, .008, 1],
  [.30, .16, 1.5, .26, 1.2, .008, 1], [.30, .42, -1.5, .22, 1.2, .008, 1],
  [-.62, .69, 0., .20, .8, .007, 1],
];

// Raised side plate: one body through the frame, behind the shield.
const SIDE_PLATE_OUTLINE = [
  [-.79, .33, 1], [-.92, .36], [-1.07, .22], [-1.15, .02], [-1.13, -.2], [-1.02, -.34], [-.86, -.36], [-.79, -.3, 1],
];
const SIDE_PLATE_DEPTH = .43, SIDE_PLATE_BEVEL = .02, SIDE_PLATE_BEVEL_SEGMENTS = 4;
const SIDE_PLATE_MAP = { x0: -1.2, y0: -.4, x1: -.75, y1: .4, px: 2200, inset: .02 };
const SIDE_PLATE_SCROLLS = [
  [-1.06, -.26, 1.2, .68, 1.6, .011, 2], [-.83, -.28, 1.75, .5, -1.4, .010, 2], [-.84, .28, -2.4, .4, 1.5, .009, 1],
];

// Main plate: the window is a rounded-rectangle hole.
export function addFramePlate(g, M) {
  const s = smoothShape(FRAME_OUTLINE);
  s.holes = [roundedRectHole(...FRAME_WINDOW)];
  const m = engravedPlate(s, FRAME_SCROLLS, FRAME_MAP);
  g.add(mesh(extrude(s, FRAME_DEPTH, FRAME_BEVEL, FRAME_BEVEL_SEGMENTS), [m, M.steel]));
}

// Side plate: same treatment, deeper, with its own scroll seeds.
export function addSidePlate(g, M) {
  const s = smoothShape(SIDE_PLATE_OUTLINE);
  const m = engravedPlate(s, SIDE_PLATE_SCROLLS, SIDE_PLATE_MAP);
  g.add(mesh(extrude(s, SIDE_PLATE_DEPTH, SIDE_PLATE_BEVEL, SIDE_PLATE_BEVEL_SEGMENTS), [m, M.steel]));
}
