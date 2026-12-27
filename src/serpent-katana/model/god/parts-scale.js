// One keeled scale with real thickness. Local axes: x towards the tail, y across, z out of the
// skin. Unit length and width. aS = (across -1..1, along 0..1, rim 0..1, keel).
import { PI, clamp, ss } from '../lib/math.js';
import { gridGeo } from './parts-grid.js';

const FINE_COLS = [-1, -.97, -.8, -.52, -.24, -.09, 0, .09, .24, .52, .8, .97, 1];
const FINE_ROWS = [0, .14, .28, .42, .56, .7, .82, .92, .985, 1];
const COARSE_COLS = [-1, -.96, -.5, 0, .5, .96, 1];
const COARSE_ROWS = [0, .3, .62, .9, 1];

export function scaleGeo(fine = true) {
  const cols = fine ? FINE_COLS : COARSE_COLS;
  const rows = fine ? FINE_ROWS : COARSE_ROWS;
  const last = rows.length - 1;
  const end = cols.length - 1;
  const surface = (s, t, i, j) => {
    // Broad and full with a rounded free end, swollen like a cushion either side of a narrow keel.
    const hw = Math.pow(Math.sin(PI * clamp(.15 + .68 * t)), .6) * .5
      * Math.sqrt(Math.max(.004, 1 - Math.pow(clamp((t - .62) / .385), 2.3)));
    const rim = (i === 0 || i === end || j === last) ? 1 : 0;
    const keel = Math.exp(-((s / .085) ** 2))
      * ss(.05, .3, t) * ss(1.0, .82, t);
    const dome = Math.pow(1 - s * s, .75) * .088
      * Math.sin(PI * clamp(.1 + t * .82));
    const z = .02 + .12 * t * (1 - .25 * t) + dome
      + .046 * keel - rim * .07 - .03 * s * s;
    const across = Math.max(rim, ss(.8, 1, Math.max(Math.abs(s), t)));
    return [[t - .4, s * hw * (rim ? .985 : 1), z], [s, t, across, keel]];
  };
  return gridGeo(cols, rows, surface);
}
