// A serpent body along pts: a core plus overlapping keeled scales on the half that faces `face`.
// rad(t): radius (head end t = 0). flat: relief depth as a fraction of the radius.
// aData.x: 0 at a scale's heart .. 1 at its rim, for gilded edges.
import * as THREE from 'three';
import { V, clamp } from './lib/math.js';
import { sweep, fixNormals } from './lib/geo.js';
import { join, withData } from './spirit/head.js';

export function serpentGeo(pts, rad, {
  face = V(0, 0, 1), flat = .5, size = 1, n = 400, around = 1.9, core = true,
} = {}) {
  const c = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  const L = c.getLength();
  const pos = [], uv = [], dat = [], idx = [];
  // A frame on the curve: tangent, the face direction projected square to it, and their cross.
  const frame = t => {
    const p = c.getPointAt(t);
    const T = c.getTangentAt(t);
    const N = face.clone().addScaledVector(T, -face.dot(T)).normalize();
    const S = V().crossVectors(T, N).normalize();
    return { p, T, N, S };
  };
  // A point on the body at t, angle a round the section and lift out from the surface.
  const at = (t, a, lift) => {
    const f = frame(clamp(t));
    const r = rad(clamp(t));
    return f.p.clone()
      .addScaledVector(f.S, Math.sin(a) * (r + lift))
      .addScaledVector(f.N, Math.cos(a) * (r + lift) * flat);
  };
  let row = 0;
  for (let d = .02; d < L - .02; row++) {
    const t = d / L;
    const r = rad(t);
    const len = Math.max(.05, r * .95 * size);
    const da = .62 * size;
    const a0 = -around + (row % 2) * da / 2;
    for (let a = a0; a <= around; a += da) {
      // Centre, then the rim from the front point round to the front again.
      const P = (u, s, l) => at(t + u * len / L, a + s * da, l * len);   // a scale point
      const q = [
        [P(0, 0, .17), 0], [P(-.55, 0, .03), .35], [P(-.34, .42, .015), 1], [P(.1, .62, .02), 1],
        [P(.55, .36, .08), 1], [P(.95, 0, .2), .5], [P(.55, -.36, .08), 1], [P(.1, -.62, .02), 1],
        [P(-.34, -.42, .015), 1],
      ];
      const base = pos.length / 3;
      for (const [p, w] of q) {
        pos.push(p.x, p.y, p.z);
        uv.push(0, 0);
        dat.push(w, t, 0, 0);
      }
      for (let i = 0; i < 8; i++) {
        idx.push(base, base + 1 + i, base + 1 + (i + 1) % 8);
      }
    }
    d += len * .72;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));   // the scales
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));   // all zero
  g.setAttribute('aData', new THREE.Float32BufferAttribute(dat, 4));   // and their data
  g.setIndex(idx);
  g.computeVertexNormals();
  // Orient: the first scale must face away from the body's axis.
  const p0 = V().fromBufferAttribute(g.attributes.position, 0);
  const n0 = V().fromBufferAttribute(g.attributes.normal, 0);
  const axis = c.getPointAt(clamp(.02 / L));
  if (n0.dot(p0.sub(axis)) < 0) {
    const ix = g.index.array;
    for (let k = 0; k < ix.length; k += 3) { const t = ix[k + 1]; ix[k + 1] = ix[k + 2]; ix[k + 2] = t; }
    g.computeVertexNormals();
  }
  fixNormals(g);
  if (!core) return g;
  const body = sweep(pts, {
    n, m: 20, a: t => rad(t) * .97, b: t => rad(t) * flat * .97, side: face,
  });
  withData(body, (u, v) => [.15, v / L, 0, 0]);   // the core's own data
  return join([body, g]);
}
