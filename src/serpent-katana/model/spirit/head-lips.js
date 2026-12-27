// Lip flesh: a thick rolled edge along each jaw, so the mouth has real depth when open.
import { V, lerp, ss } from '../lib/math.js';
import { sweep } from '../lib/geo.js';
import { join, withData } from './head-data.js';

export function lipGeo(f, r = .17, x1 = 9.0) {   // one side of the mouth
  return join([1, -1].map(side => {
    const pts = [];
    for (let i = 0; i <= 26; i++) {
      const x = lerp(-.3, x1, i / 26);
      pts.push(f(x, side * .955, -.05));
    }
    // The roll tapers at both ends.
    const rad = t => r * (1 - .45 * ss(.75, 1, t)) * (.5 + .5 * ss(0, .12, t));   // radius
    const g = sweep(pts, {
      n: 130, m: 14, a: rad, b: rad, side: V(0, 1, 0),
      mod: (t, u) => .02 * Math.pow(Math.abs(Math.sin(t * 36)), .35) * (1 - t * .6),
    });
    return withData(g, (u, v) => [lerp(-.3, x1, v / 9.4), u, 8, 0]);   // x, around, kind, 0
  }));
}
