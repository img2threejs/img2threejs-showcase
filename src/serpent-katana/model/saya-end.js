// Kojiri: a bladelike end fitting that draws the scabbard out to a point, with a crest of small
// swept blades and gold edges.
import * as THREE from 'three';
import { V, lerp, bend } from './lib/math.js';
import { surf, mesh } from './lib/geo.js';
import { facets } from './saya-lacquer.js';
import { ring, ry, rz, rim } from './saya-section.js';
import { tube } from './saya-rope.js';

export function buildEnd(M, g) {
  const ferrule = facets(69.2, 72.4, .14, 24);
  mesh(bend(ferrule), M.carved, g);
  rim(69.25, .16, .11, M.gold, g);
  rim(72.35, .15, .07, M.gold, g);
  // Each facet of the section drawn out to a point, leaning to the cutting side like a blade's.
  const point = [];
  for (let e = 0; e < ring.length; e++) {
    const a = ring[e];
    const b = ring[(e + 1) % ring.length];
    const pg = surf(4, 40, (u, v) => {
      const s = 72.4 + v * 5.4;
      const k = Math.pow(1 - v, .9);
      const n = lerp(a[0], b[0], u);
      const z = lerp(a[1], b[1], u);
      const y = n * (ry(72.4) + .14) * k - 1.25 * v * v;
      const w = z * (rz(72.4) + .14) * Math.pow(1 - v, 1.25);
      return [s, y, w];
    });
    // Turn the facet outward if its normal points into the tube.
    const nm = pg.attributes.normal;
    const p = pg.attributes.position;
    const i = 5 * 8 + 2;
    if (nm.getY(i) * p.getY(i) + nm.getZ(i) * p.getZ(i) < 0) {
      const ix = pg.index.array;
      for (let j = 0; j < ix.length; j += 3) { const t = ix[j]; ix[j] = ix[j + 1]; ix[j + 1] = t; }
      pg.computeVertexNormals();
    }
    point.push(pg);
    if (e % 2 === 0 || e === 3) {
      const edge = Array.from({ length: 24 }, (_, j) => {
        const v = j / 23, s = 72.4 + v * 5.4, k = Math.pow(1 - v, .9);
        return V(s, a[0] * (ry(72.4) + .15) * k - 1.25 * v * v, a[1] * (rz(72.4) + .15) * Math.pow(1 - v, 1.25));
      });
      tube(edge, t => .055 * (1 - t) + .006, M.gold, g, { n: 80, m: 8 });
    }
  }
  for (const pg of point) {
    mesh(bend(pg), M.silver, g);
  }
  // A crest of small swept blades along the end fitting.
  const blades = [[70.2, 1.3], [71.2, 1.7], [72.2, 2.2]];
  for (const [s, l] of blades) {
    const crest = [V(s, ry(s) * .96, 0), V(s + l * .55, ry(s) + .55 * l * .6, 0), V(s + l * 1.35, ry(s) + .42 * l, 0)];
    tube(crest, t => .24 * (1 - t) + .008, M.gold, g, { n: 30, m: 12, b: t => .07 * (1 - t) + .006, side: V(0, 0, 1) });
  }
}
