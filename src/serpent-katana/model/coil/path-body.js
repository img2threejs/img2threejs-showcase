// The track as the serpent's body reads it: a point u behind the head lies where the head was, at the height its
// own girth needs. The raised neck is the only part that leaves the track, and the stiff skull rides high enough
// that jaw and cheeks clear the steel.
import { V, clamp, lerp, ss, bendP, unbend } from '../lib/math.js';
import { section } from '../blade.js';
import { radius } from '../god/serpent.js';
import { K } from './path-size.js';
import { ROUND, wrap, where } from './path-track.js';
import { foot, over, away } from './path-skin.js';

// The neck and skull lengths, in cm.
const NECK = 17 * K, SKULL = 6.5 * K;
// The ride table: how much higher the stiff head must ride at each place of the round, so jaw and cheeks clear.
const RIDE = 540;

// The girth of the body u cm behind the head: the great serpent's radius at this size, plus a little for the
// neck, and the thin tail's own .02.
const belly = u =>
  .93 * Math.max(.03, radius(u)) * K + .30 * K * (1 - ss(-2, 7, u)) + .02;

// Signed distance from a point to one section of the steel (negative inside).
const steelAway = (s, x, z) => {
  const e = section(clamp(s, 3, 66));
  const g = [[e.nE, 0], [e.nR, e.t], [e.nM, e.tm], [e.nM + e.peak, 0], [e.nM, -e.tm], [e.nR, -e.t]];
  return away(g, x, z);
};

export function createTrack() {
  const a = V(), b = V();
  const side = V(), nor = V();
  const ride = new Float64Array(RIDE);
  const rideAt = d => {
    const x = wrap(d) / ROUND * RIDE, i = Math.floor(x) % RIDE;
    return lerp(ride[i], ride[(i + 1) % RIDE], x - Math.floor(x));
  };
  let P = {
    head: 0, lift: 0, turn: 0,
  };
  // One point of the track: the foot on the steel, the height the body needs, and the bend onto the arc.
  const point = (d, u, out, normal) => {
    const [s, w] = where(d), f = foot(s, w);
    let q = 1;
    if (P.in0 !== undefined) q = Math.min(q, ss(P.in0 - .4, P.in0 + 4, d));
    if (P.out1 !== undefined) q = Math.min(q, 1 - ss(P.out1 - 4, P.out1 + .4, d));
    const h = over(belly(u)) * q
      - .3 * (1 - q);
    bendP(s, f[0] + f[2] * h,
      f[1] + f[3] * h, out);
    if (normal) {
      const t = (s - 22) / 360, c = Math.cos(t), k = Math.sin(t);
      normal.set(-f[2] * k, f[2] * c, f[3]);
    }
    return out;
  };
  // A point of the body, with the raised neck added: lift straight up, turn sideways, both falling off along it.
  const place = (d, out, normal) => {
    const u = (P.head - d) / K;
    point(d, u, out, nor);
    if (normal) normal.copy(nor);
    const x = 1
      - (P.head - d) / NECK;
    if (x > 0) {
      point(d - .1, u, a); point(d + .1, u, b);
      side.subVectors(b, a).normalize().cross(nor);
      out.addScaledVector(nor, (P.lift + rideAt(P.head)) * x * x)
        .addScaledVector(side, P.turn * x * x * x);
    }
    return out;
  };
  const e0 = V(), e1 = V();
  {
    // The jaw and cheek points of the skull, in its own frame (forward, up, side), scaled by m.
    const JAW = [];
    for (const x of [-.5, 1, 2.5, 4, 5.5, 7]) {
      for (const z of [-1, -.5, 0, .5, 1]) {
        JAW.push([x, (x < 4.5 ? -2.65 : -2.0) + .9 * Math.abs(z), z * (x > 4.5 ? 1.5 : 2.5)]);
      }
    }
    const p = V(), f = V(), up = V();
    const q = V(), z = V(), m = 1.14 * K;
    // Four passes: each one raises the ride by what is still short of the steel.
    for (let round = 0; round < 4; round++) {
      // How much higher the skull must ride at each place, so its lowest jaw point clears the steel.
      const need = ride.map((r, i) => {
        const d = i / RIDE * ROUND;
        P = { head: d, lift: 0, turn: 0 };
        place(d, p, up); place(d - .12, e0); place(d + SKULL, e1);
        f.subVectors(e1, e0).normalize();
        up.addScaledVector(f, -up.dot(f)).normalize();
        z.crossVectors(f, up);
        let low = 9;
        for (const j of JAW) {
          q.copy(p).addScaledVector(f, j[0] * m).addScaledVector(up, j[1] * m).addScaledVector(z, j[2] * m);
          const u = unbend(q, q);
          low = Math.min(low, steelAway(u.x, u.y, u.z));
        }
        return Math.max(0,
          r + .05 - low);
      });
      // Widen the ride so the skull does not catch on a place it has just left, then ease it.
      const wide = need.map((_, i) => {
        let v = 0;
        for (let k = -5; k <= 5; k++) v = Math.max(v, need[(i + k + RIDE) % RIDE]);
        return v;
      });
      let s = wide;
      for (let k = 0; k < 30; k++) s = s.map((v, i) => v * .5 + (s[(i + RIDE - 1) % RIDE] + s[(i + 1) % RIDE]) * .25);
      ride.set(s);
    }
  }
  return {
    len: 1e9,
    pose(p) { P = p; },
    place,
    // Called by the serpent in its own units (cm / K), and returns the same.
    at(d, pos, tan, back) {
      d *= K;
      place(d, pos, back);
      // The skull is stiff: it lies along the stretch of track it covers, not the line at its root.
      if (tan) {
        const lead = d > P.head - 1e-6 ? SKULL : .12;
        place(d - .12, e0); place(d + lead, e1);
        tan.subVectors(e1, e0).normalize();
      }
      return pos.divideScalar(K);
    },
    // The bare line on the steel, for the frost it leaves behind.
    foot(d, out) {
      const [s, w] = where(d), f = foot(s, w);
      return bendP(s, f[0], f[1], out);
    },
  };
}
