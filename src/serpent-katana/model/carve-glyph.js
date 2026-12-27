// Sacred marks: a few confident strokes on a small grid, no real writing system.
import { V, clamp, PI, rng } from './lib/math.js';
import { sweep } from './lib/geo.js';
import { join, withData } from './spirit/head.js';

export function glyphGeo(seed, size = 1, weight = .09) {   // the seed picks the strokes
  const R = rng(seed * 977 + 13);
  const pick = () => [(Math.floor(R() * 3) - 1) * .5, (Math.floor(R() * 4) - 1.5) / 1.5 * .5];
  const list = [];
  const stroke = pts => {
    const g = sweep(pts.map(([x, y]) => V(x * size * .72, y * size, 0)), {
      n: 18, m: 6,
      a: t => weight * size * (.35 + .65 * Math.sin(PI * clamp(t * .7 + .2))),
    });
    list.push(withData(g, () => [.5, 0, 0, 0]));   // a plain stroke
  };
  stroke([[0, .5], [0, -.02 - R() * .1], [(R() - .5) * .5, -.5]]);   // the stem
  for (let i = 0; i < 2 + Math.floor(R() * 2); i++) {   // the condition draws again each time
    const a = pick(), b = pick();
    const near = Math.hypot(a[0] - b[0], a[1] - b[1]);
    if (near < .3) { b[0] = -a[0] || .5; }
    const mid = [(a[0] + b[0]) / 2 + (R() - .5) * .34, (a[1] + b[1]) / 2 + (R() - .5) * .2];
    stroke([a, mid, b]);
  }
  if (R() > .5) {
    stroke([[-.2, .42], [0, .5], [.2, .42]]);   // a little crown
  }
  return join(list);
}
