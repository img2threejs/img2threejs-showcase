// A closed serpent head as a carving, about 10.4 * scale long, +X forward, +Y up.
import { sculptGeo } from './spirit/head.js';

export const carvedHead = (scale, { crown = true, scales = 1 } = {}) => {   // a carving, not a soul
  const g = sculptGeo({ scales, crown, nu: 64, nv: 96 });   // the carving's own resolution
  g.scale(scale, scale, scale);
  // Gilding follows the edges: scale rims and horn tips, not the skull's coordinates.
  const d = g.attributes.aData;
  for (let i = 0; i < d.count; i++) {
    const kind = d.getZ(i);
    // 7 scale rim, 6 horn, 3 brow, 8 lip, everything else a dim base.
    const x = kind === 7 ? d.getW(i) * .96 : kind === 6 ? d.getX(i) : kind === 3 ? d.getY(i) * .95 : kind === 8 ? .9 : .1;
    d.setX(i, x);
  }
  return g;
};
