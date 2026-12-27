// Horns and brows: one blade-like horn swept along a curve, flattened, keeled on top and
// tapering to a needle, with faint growth rings; then the crown of horns and the brow plates.
import { V, clamp, ss, PI, TAU } from '../lib/math.js';
import { sweep } from '../lib/geo.js';
import { upper } from './head-curves.js';
import { join, withData, outward } from './head-data.js';

// A horn's radius at t: it swells a little just past the root, then tapers to a needle.
const hornRadius = (r, t) => r * Math.pow(1 - t, .85) * (.62 + .38 * ss(0, .16, t)) + .006;

// One horn: aData = (t, around, 6, side).
export function horn(pts, rw, rt, side = V(0, 1, 0), n = 56) {   // a single horn
  // The horn is flattened and keeled, with faint growth rings near its root.
  const g = sweep(pts, {
    n, m: 18, side, exp: 1.5,
    a: t => hornRadius(rw, t),
    b: t => hornRadius(rt, t),
    mod: (t, u) => .014 * rt * Math.sin(t * 46 + Math.sin(u * TAU) * 1.6) * (1 - t) * ss(.05, .2, t),
  });
  // sweep() writes the arc length into uv.y, in cm.
  let len = 0;
  const uvs = g.attributes.uv;
  for (let i = 0; i < uvs.count; i++) len = Math.max(len, uvs.getY(i));
  return withData(g, (u, v) => [v / len, u, 6, len]);   // t, around, kind, side
}

// The crown: brow horns, temple horns, cheek spikes and a crest down the back.
export function crownGeo() {
  const list = [];
  const base = (x, p, sink = -.42) => upper(x, p, sink);   // a point sunk into the skull
  for (const s of [1, -1]) {
    const z = v => V(v[0], v[1], v[2] * s);
    const out = V(0, 0, s);
    const brow = [base(4.9, .47 * s), z([3.2, 2.4, 1.85]), z([1.0, 3.1, 2.4]), z([-1.6, 3.35, 2.65]), z([-3.9, 3.8, 2.75])];
    list.push(horn(brow, .5, .72, out, 70));
    const temple = [base(3.0, .62 * s), z([1.3, 1.5, 3.05]), z([-.9, 1.8, 3.65]), z([-3.1, 2.2, 4.0])];
    list.push(horn(temple, .38, .54, out, 48));
    const cheek = [base(1.9, .8 * s), z([.4, .05, 3.4]), z([-1.4, -.05, 3.95]), z([-2.6, .2, 4.3])];
    list.push(horn(cheek, .2, .4, out, 36));
    const spike = [base(1.0, .86 * s), z([-.4, -.7, 2.85]), z([-1.8, -.95, 3.35])];
    list.push(horn(spike, .14, .28, out, 26));
    const inner = [base(1.7, .34 * s), z([0, 2.3, 1.25]), z([-1.7, 2.8, 1.55]), z([-3.0, 3.35, 1.65])];
    list.push(horn(inner, .19, .38, out, 34));
  }
  const crests = [[3.6, .9, 1.5], [2.3, 1.25, 2.0], [.9, 1.5, 2.5], [-.4, 1.3, 2.3]];
  for (const [x, h, l] of crests) {
    const b = upper(x, 0, -.42);
    const crest = [b, b.clone().add(V(-l * .38, h * .72, 0)), b.clone().add(V(-l * .82, h * 1.02, 0)), b.clone().add(V(-l * 1.2, h * 1.18, 0))];
    list.push(horn(crest, .52, .14, V(0, 0, 1), 32));
  }
  return join(list);
}

// Angular brow plates that give the eye its frown and end in a point.
export function browGeo() {
  return join([1, -1].map(side => {
    const pts = [[3.6, .56], [4.5, .53], [5.3, .485], [6.0, .462], [6.7, .485], [7.45, .53]]
      .map(([x, p]) => upper(x, p * side, -.03));
    // Lift the back of the brow into a heavy overhang.
    pts[0].y += .85;
    pts[1].y += .46;
    pts[2].y += .22;
    pts[3].y += .14;
    pts[4].y -= .02;
    const r = t => .03 + Math.pow(Math.sin(PI * clamp(t * .82 + .12)), .9);   // thick in the middle
    const g = sweep(pts, {
      n: 60, m: 20, exp: 1.45,
      a: t => .23 * r(t), b: t => .5 * r(t), side: V(0, 0, 1),
    });
    const data = withData(g, (u, v) => [6, (Math.cos(u * TAU) * -side + 1) / 2, 3, v]);
    return outward(data, V(6, -1, side * .4));
  }));
}
