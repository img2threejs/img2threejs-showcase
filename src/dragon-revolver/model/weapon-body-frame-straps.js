// Gold flame appliques: thin engraved gold plates laid over the top strap and
// the lower corner bracket, running back from the collar.
import * as THREE from 'three';
import { extrude, smoothShape } from './weapon-geo.js';
import { engravedPlate } from './weapon-body-frame-engraving.js';

const mesh = (g, m) => new THREE.Mesh(g, m);
const STRAP_DEPTH = .392, STRAP_BEVEL = .010, STRAP_BEVEL_SEGMENTS = 3;
const STRAP_MAP = { x0: -.45, x1: .42, px: 2300, inset: .008, goldBase: true };

// Upper strap flame, then the lower corner bracket. "up" picks the scroll seeds.
const STRAP_FLAMES = [
  {
    up: true,
    outline: [[.392, .706, 1], [.392, .622, 1], [.12, .622], [-.12, .636], [-.40, .688, 1], [-.12, .698], [.15, .706]],
    scrolls: [[.36, .665, 3.1, .30, .5, .007, 2], [.05, .66, 3.1, .26, -.5, .006, 2]],
    map: { ...STRAP_MAP, y0: .58, y1: .74 },
  },
  {
    up: false,
    outline: [[.385, -.14, 1], [.224, -.14, 1], [.232, -.29], [.12, -.330], [-.10, -.338], [-.38, -.392, 1], [-.12, -.428], [.10, -.436], [.26, -.395], [.365, -.26]],
    scrolls: [[.30, -.17, -1.6, .26, -1.3, .008, 2], [.24, -.36, 3.0, .32, .7, .008, 2], [-.02, -.38, 3.1, .22, -.6, .006, 1]],
    map: { ...STRAP_MAP, y0: -.48, y1: -.1 },
  },
];

export function addStrapFlames(g, M) {
  for (const f of STRAP_FLAMES) {
    const s = smoothShape(f.outline, 10);
    const geo = extrude(s, STRAP_DEPTH, STRAP_BEVEL, STRAP_BEVEL_SEGMENTS);
    const m = engravedPlate(s, f.scrolls, f.map);
    g.add(mesh(geo, [m, M.gold]));
  }
}
