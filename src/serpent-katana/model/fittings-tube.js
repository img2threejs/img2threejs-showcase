// A tube along points, bent onto the sword's arc: the shared fitting line.
import { bend } from './lib/math.js';
import { sweep, mesh } from './lib/geo.js';

export const tube = (pts, r, m, parent, {
  n = 120, seg = 12, b, closed = false, side,
} = {}) =>
  mesh(
    bend(sweep(pts, { n, m: seg, a: r, b: b ?? r, closed, ...(side && { side }) })),
    m,
    parent,
  );
