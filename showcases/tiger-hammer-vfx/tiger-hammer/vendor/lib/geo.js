// Geometry kit: parametric grids, tubes, lathes, extrusions.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { V, PI, TAU, bend } from './math.js';

export function surf(nu, nv, f, { closed = false, uv = (u, v) => [u, v], flip = false, attr = null } = {}) {
  const P = [], U = [], I = [], A = [], stride = nu + 1;
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const u = i / nu, v = j / nv, uu = closed && i === nu ? 0 : u;
    P.push(...f(uu, v)); U.push(...uv(u, v)); if (attr) A.push(...attr(u, v));
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = j * stride + i, b = a + 1, c = a + stride, d = c + 1;
    flip ? I.push(a, c, b, b, c, d) : I.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  if (attr) g.setAttribute('aData', new THREE.Float32BufferAttribute(A, A.length / ((nu + 1) * (nv + 1))));
  g.setIndex(I); g.computeVertexNormals();
  if (closed) {
    const n = g.attributes.normal;
    for (let j = 0; j <= nv; j++) {
      const a = j * stride, b = a + nu;
      const v = V(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize();
      n.setXYZ(a, v.x, v.y, v.z); n.setXYZ(b, v.x, v.y, v.z);
    }
  }
  return fixNormals(g);
}

// A zero normal becomes NaN in the shader and bloom spreads it over the whole frame.
export function fixNormals(g) {
  const n = g.attributes.normal;
  for (let i = 0; i < n.count; i++) { const x = n.getX(i), y = n.getY(i), z = n.getZ(i); if (!(x * x + y * y + z * z > .5)) n.setXYZ(i, 0, 1, 0); }
  return g;
}

export const merge = list => mergeGeometries(list.map(g => {
  const q = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(q.attributes)) if (!['position', 'normal', 'uv'].includes(k)) q.deleteAttribute(k);
  q.clearGroups(); return q;
}));

export const mesh = (g, m, parent) => { const o = new THREE.Mesh(g, m); parent?.add(o); return o; };

// Tube along points with radius a(t) in the bend plane and b(t) sideways; superellipse exponent.
export function sweep(pts, { n = 80, m = 20, a, b = a, side = V(0, 0, 1), exp = 2, mod = null, closed = false } = {}) {
  const c = new THREE.CatmullRomCurve3(pts, closed, 'centripetal'), L = c.getLength(), F = [];
  const rad = typeof a === 'function' ? a : () => a, rad2 = typeof b === 'function' ? b : () => b;
  let prev = side.clone();
  for (let j = 0; j <= n; j++) {
    const t = j / n, p = c.getPointAt(t), T = c.getTangentAt(t);
    const B = prev.clone().addScaledVector(T, -prev.dot(T)).normalize();
    prev = B;
    F.push([p, V().crossVectors(B, T), B, rad(t), rad2(t)]);
  }
  const e = 2 / exp, pw = x => Math.sign(x) * Math.pow(Math.abs(x), e);
  const g = surf(m, n, (u, v) => {
    const [p, N, B, ra, rb] = F[Math.round(v * n)];
    const f = u * TAU, k = mod ? mod(v, u) : 0;
    const ca = pw(Math.cos(f)) * (ra + k), sb = pw(Math.sin(f)) * (rb + k);
    return [p.x + N.x * ca + B.x * sb, p.y + N.y * ca + B.y * sb, p.z + N.z * ca + B.z * sb];
  }, { closed: true, uv: (u, v) => [u, v * L] });
  return g;
}

// Lathe around X: pts = [[x, r], ...], with optional squash of y and z.
export function latheX(pts, sy = 1, sz = 1, seg = 64) {
  const g = new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(Math.max(p[1], 1e-4), p[0])), seg);
  g.rotateZ(-PI / 2); g.scale(1, sy, sz);
  return g;
}

export function extrude(shape, depth, bevel = .012, seg = 3, curveSegments = 32) {
  const g = new THREE.ExtrudeGeometry(shape, { depth: Math.max(.001, depth - 2 * bevel), bevelEnabled: true, bevelSize: bevel, bevelOffset: -bevel, bevelThickness: bevel, bevelSegments: seg, curveSegments });
  g.translate(0, 0, -depth / 2 + bevel);
  return g;
}

export const torus = (r, t, ry = 1, rz = 1, seg = 64) => {
  // Ring around the X axis.
  const g = new THREE.TorusGeometry(r, t, 12, seg);
  g.rotateY(PI / 2); g.scale(1, ry, rz);
  return g;
};

// A straight-space geometry placed at (x,y,z), then bent onto the arc.
export const bent = (g, x = 0, y = 0, z = 0) => bend(g.translate(x, y, z));

// Domed rivet/screw head facing +Z with a slot.
export function rivet(r = .03) {
  const g = new THREE.SphereGeometry(r, 20, 10, 0, TAU, 0, PI / 2);
  g.rotateX(PI / 2); g.scale(1, 1, .55);
  return merge([g, new THREE.TorusGeometry(r * 1.08, r * .14, 8, 28)]);
}
