// A belly plate: a wide strap. y is -1..1 round the belly (bent by the shader), x along, z out.
import { ss } from '../lib/math.js';
import { gridGeo } from './parts-grid.js';

const PLATE_COLS = Array.from({ length: 25 }, (_, i) => i / 12 - 1);
const PLATE_ROWS = [0, .3, .6, .82, .95, 1];

export function plateGeo() {
  return gridGeo(PLATE_COLS, PLATE_ROWS, (s, t, i, j) => [
    [t - .4, s, .02 + .09 * t - (j === 5 ? .06 : 0) - .02 * ss(.85, 1, Math.abs(s))],
    [s, t, Math.max(j === 5 ? 1 : 0, ss(.8, 1, t)), 0],
  ]);
}
