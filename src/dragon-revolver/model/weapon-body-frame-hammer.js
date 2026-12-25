// Hammer: engraved body around its pivot, with eight gold grip bars across the spur.
import * as THREE from 'three';
import { extrude, merge, smoothShape } from './weapon-geo.js';
import { engravedPlate } from './weapon-body-frame-engraving.js';

const mesh = (g, m) => new THREE.Mesh(g, m);
const PI = Math.PI;

// Outline around the pivot: (x, y, 1 = sharp corner).
const HAMMER_OUTLINE = [
  [-.06, -.12], [.06, -.12], [.09, .06], [.12, .2, 1], [.20, .24, 1], [.19, .33, 1],
  [.08, .37], [.0, .44], [-.12, .52], [-.27, .53, 1], [-.17, .45], [-.12, .36], [-.1, .2], [-.10, .02],
];
const HAMMER_DEPTH = .13, HAMMER_BEVEL = .022, HAMMER_BEVEL_SEGMENTS = 4;
const HAMMER_MAP = { x0: -.3, y0: -.15, x1: .25, y1: .55, inset: .018 };
const HAMMER_SCROLLS = [[0, -.05, 1.6, .6, 1.4, .009, 1]];
// Eight gold bars across the spur, rising then easing back down.
const SPUR_BARS = { count: 8, radius: .007, length: .12, sides: 10, x0: -.06, spacing: .024, y0: .478, rise: .0085, sag: .008 };
const HAMMER_POSITION = [-1.02, .30, 0];

export function hammer(M) {
  const g = new THREE.Group();
  const s = smoothShape(HAMMER_OUTLINE);
  const m = engravedPlate(s, HAMMER_SCROLLS, HAMMER_MAP);
  g.add(mesh(extrude(s, HAMMER_DEPTH, HAMMER_BEVEL, HAMMER_BEVEL_SEGMENTS), [m, M.steel]));
  const bars = [];
  for (let i = 0; i < SPUR_BARS.count; i++) {
    const b = new THREE.CylinderGeometry(SPUR_BARS.radius, SPUR_BARS.radius, SPUR_BARS.length, SPUR_BARS.sides);
    b.rotateX(PI / 2);
    b.translate(SPUR_BARS.x0 - i * SPUR_BARS.spacing, SPUR_BARS.y0 + i * SPUR_BARS.rise - (i / (SPUR_BARS.count - 1)) ** 2 * SPUR_BARS.sag, 0);
    bars.push(b);
  }
  g.add(mesh(merge(bars), M.gold));
  g.position.set(...HAMMER_POSITION);
  return g;
}
