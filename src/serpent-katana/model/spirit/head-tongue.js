// The forked tongue, rebuilt per pose: thick root, median groove, long tines.
import { V, lerp, TAU } from '../lib/math.js';
import { sweep } from '../lib/geo.js';
import { LIP } from './head-curves.js';
import { withData } from './head-data.js';

export function tongueGeos(ext, time, open = 0) {   // ext 0..1, time in s, open 0..1
  // A wave runs out along the tongue as it extends.
  const wave = d => Math.sin(time * 23 - d * 4) * .16 * d * ext;   // lateral wave
  const x0 = lerp(7.6, 3.6, open);
  const len = lerp(1.2 + 2.6 * ext, 4.6 + 1.2 * ext, open);
  const y0 = LIP(9.1) - .2;
  const base = [0, .33, .66, 1].map(t => V(
    x0 + len * t,
    lerp(y0 - .34 * t * t * ext, LIP(x0 + len * t) - .42 + .62 * t * t, open) + wave(t),
    wave(t) * .4,
  ));
  const tip = base[3];
  const geos = [sweep(base, {
    n: 32, m: 16, a: t => lerp(.16, .09, t), b: t => lerp(.34, .15, t),
    mod: (t, u) => -.05 * Math.pow(Math.max(0, Math.cos((u - .0) * TAU)), 8),
  })];
  for (const f of [1, -1]) {
    geos.push(sweep([
      tip.clone().add(V(-.12, 0, f * .06)),
      tip.clone().add(V(.7, wave(1.3) * .4, f * .3)),
      tip.clone().add(V(1.45, .1 + wave(1.5) * .5, f * .8)),
    ], { n: 18, m: 10, a: t => .09 * (1 - t) + .006, b: t => .14 * (1 - t) + .006 }));
  }
  return geos.map(g => withData(g, (u, v) => [9, u, 5, v]));   // kind 5, tine index
}
