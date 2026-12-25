// Parametric surfaces: a generic grid and a sweep of a superellipse along a curve.
import * as THREE from 'three';
import { V } from './weapon-geo-math.js';

// Generic (nu+1) x (nv+1) surface. `closed` wraps u around, averaging the seam normals.
export function surf(nu, nv, f, { closed = false, uv = (u, v) => [u, v], flip = false } = {}) {
  const P = [], U = [], I = [], stride = nu + 1;
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const u = i / nu, v = j / nv;
    P.push(...f(closed && i === nu ? 0 : u, v));
    U.push(...uv(u, v));
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = j * stride + i, b = a + 1, c = a + stride, d = c + 1;
    flip ? I.push(a, c, b, b, c, d) : I.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(I);
  g.computeVertexNormals();
  if (closed) {
    const n = g.attributes.normal;
    for (let j = 0; j <= nv; j++) {
      const a = j * stride, b = a + nu;
      const v = V(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize();
      n.setXYZ(a, v.x, v.y, v.z);
      n.setXYZ(b, v.x, v.y, v.z);
    }
  }
  return g;
}

// Sweep a superellipse along a centripetal Catmull-Rom curve.
// a(t) = radius in the bending plane, b(t) = radius along `side`.
export function sweep(pts, { n = 80, m = 28, a, b = a, side = V(0, 0, 1), exp = 2, mod = null, uvs = [1, 1] }) {
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  const L = curve.getLength(), frames = [];
  for (let j = 0; j <= n; j++) {
    const t = j / n, p = curve.getPointAt(t), T = curve.getTangentAt(t);
    const B = side.clone().addScaledVector(T, -side.dot(T)).normalize();
    const N = new THREE.Vector3().crossVectors(B, T);
    frames.push([p, N, B, a(t), b(t)]);
  }
  const e = 2 / exp, pw = x => Math.sign(x) * Math.pow(Math.abs(x), e);
  const g = surf(m, n, (u, v) => {
    const [p, N, B, ra, rb] = frames[Math.round(v * n)];
    const f = u * Math.PI * 2, k = mod ? mod(v, u) : 0;
    const ca = pw(Math.cos(f)) * (ra + k), sb = pw(Math.sin(f)) * (rb + k);
    return [p.x + N.x * ca + B.x * sb, p.y + N.y * ca + B.y * sb, p.z + N.z * ca + B.z * sb];
  }, { closed: true, uv: (u, v) => [u * uvs[0], v * L * uvs[1]] });
  g.userData = { frames, L };
  return g;
}
