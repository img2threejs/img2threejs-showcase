// The silk wrap: one diagonal pass of ribbon across a face, and the passes that cover the handle.
import { V, bend, clamp, PI, TAU } from './lib/math.js';
import { surf, mesh } from './lib/geo.js';
import { onHandle } from './fittings.js';
import { WRAP, PITCH, crossingS } from './handle-plan.js';

const AROUND = 36;            // segments around the ribbon
const ALONG = 96;             // segments along the pass
const STRIDE = AROUND + 1;    // vertices per row of the grid
const HALF = 4.75 / 2;        // arc from the face centre to its edge

// One diagonal ribbon pass across a face: a closed flat tube with a pinched fold.
export function pass(bay, face, dir, over) {
  const sk = crossingS(bay);
  const a0 = face > 0 ? PI / 2 : PI * 1.5;
  const ts = dir * PITCH / 2, l = Math.hypot(ts, HALF);
  const ps = -HALF / l, pa = ts / l;
  const centre = u => [
    sk + dir * u * PITCH / 2,
    a0 + u * PI / 2,
  ];
  // Length along the pass, for the silk's thread direction.
  let len = 0;
  const lens = [0];
  let prev = null;
  for (let i = 0; i <= ALONG; i++) {
    const u = i / ALONG * 2 - 1, [s, a] = centre(u), p = onHandle(s, a, .2);
    if (prev) len += p.distanceTo(prev);
    lens.push(len);
    prev = p;
  }
  const pinch = u => {
    const q = u / .23;
    return Math.exp(-(q ** 2));
  };
  const g = surf(AROUND, ALONG, (v, w) => {
    const u = (w * 2 - 1) * 1.035;
    const [s, a] = centre(u);
    const phi = v * TAU, f = pinch(u);
    const wd = WRAP.width
      * (1 - (over ? .26 : .12) * f)
      * (1 - .05 * Math.abs(u) ** 6);
    let x = Math.sign(Math.cos(phi))
      * Math.abs(Math.cos(phi)) ** .5
      * wd / 2;
    let y = Math.sign(Math.sin(phi))
      * Math.abs(Math.sin(phi)) ** .7
      * WRAP.thick / 2
      * (1 + (over ? .3 * f : 0));
    // Pulled tight, the braid lies flat; only at the crossing does it gather into two shallow folds.
    if (Math.sin(phi) > 0) {
      y += (.003 + .026 * f)
        * Math.sin(x / wd * TAU * 1.5 + dir * .6)
        * (1 - (2 * x / wd) ** 2);
    }
    // The over ribbon leans a little on its edge where it crosses.
    if (over) {
      const tw = dir * .24 * f;
      const cx = x * Math.cos(tw) - y * Math.sin(tw);
      const cy = x * Math.sin(tw) + y * Math.cos(tw);
      x = cx; y = cy;
    }
    const qCross = u / .4;
    const cross = Math.exp(-(qCross ** 2));
    const lift = .125
      + (over ? .125 : -.03) * cross
      + (dir > 0 ? .05 : -.01) * u ** 4
      + .003 * Math.sin(u * 13 + bay * 2.1) * (1 - f);
    const ss_ = clamp(s + ps * x, WRAP.s0 - .1, WRAP.s1 + .1);
    const aa = a + pa * x / HALF * (PI / 2);
    const liftY = lift + y;
    const p = onHandle(ss_, aa, liftY);
    return [p.x, p.y, p.z];
  }, {
    closed: true,
    uv: (v, w) => [v, w],
    attr: (v, w) => {
      const c = Math.cos(v * TAU);
      return [
        .5 + .5 * Math.sign(c) * Math.abs(c) ** .5,
        lens[Math.round(w * ALONG)] ?? len,
        pinch(w * 2 - 1),
        Math.sin(v * TAU),
      ];
    },
  });
  return g;
}

// Every pass: n bays, two faces each, two diagonals per face, one lying over the other.
export function wrapPasses(parent, mats) {
  for (let k = 0; k < WRAP.n; k++) {
    for (const face of [1, -1]) {
      const upper = (k + (face > 0 ? 0 : 1)) % 2 ? 1 : -1;
      for (const dir of [1, -1]) {
        const g = bend(pass(k, face, dir, dir === upper));
        // Orient the tube outward: its middle must face away from the handle's axis.
        const p = g.attributes.position, n = g.attributes.normal;
        const probe = STRIDE * 30 + 9;
        const other = STRIDE * 30 + 27;
        const v = V().fromBufferAttribute(p, probe);
        const mid = V().fromBufferAttribute(p, other)
          .add(v).multiplyScalar(.5);
        if (V().fromBufferAttribute(n, probe).dot(v.clone().sub(mid)) < 0) {
          const ix = g.index.array;
          for (let j = 0; j < ix.length; j += 3) {
            const t = ix[j];
            ix[j] = ix[j + 1];
            ix[j + 1] = t;
          }
          g.computeVertexNormals();
        }
        mesh(g, mats.silk, parent);
      }
    }
  }
}
