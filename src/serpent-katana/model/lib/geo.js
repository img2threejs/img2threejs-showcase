// Geometry kit: parametric grids, normal repair, meshes and extrusions.
// The tube sweep lives in `geo-sweep.js`; it is re-exported here so the kit has one door.
import * as THREE from 'three';
import { ExtrudeGeometry } from '../../../extrude-r169.ts';
import { V } from './math.js';

export { sweep } from './geo-sweep.js';

// A grid of (nu + 1) x (nv + 1) vertices from f(u, v), with optional per-vertex data.
// `closed` welds the last column onto the first and averages their normals.
export function surf(nu, nv, f, {
  closed = false, uv = (u, v) => [u, v], flip = false, attr = null,
} = {}) {
  const pos = [], tex = [], idx = [], dat = [], stride = nu + 1;
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) {
      const u = i / nu;
      const v = j / nv;
      const uu = closed && i === nu ? 0 : u;
      pos.push(...f(uu, v));
      tex.push(...uv(u, v));
      if (attr) dat.push(...attr(u, v));
    }
  }
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const a = j * stride + i;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      if (flip) idx.push(a, c, b, b, c, d);
      else idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(tex, 2));
  if (attr) g.setAttribute('aData', new THREE.Float32BufferAttribute(dat, dat.length / ((nu + 1) * (nv + 1))));
  g.setIndex(idx);
  g.computeVertexNormals();
  if (closed) {
    const n = g.attributes.normal;
    for (let j = 0; j <= nv; j++) {
      const a = j * stride;
      const b = a + nu;
      const avg = V(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize();
      n.setXYZ(a, avg.x, avg.y, avg.z);
      n.setXYZ(b, avg.x, avg.y, avg.z);
    }
  }
  return fixNormals(g);
}

// A zero normal turns into NaN in the shader, and bloom spreads it over the whole frame.
export function fixNormals(g) {
  const n = g.attributes.normal;
  for (let i = 0; i < n.count; i++) {
    const x = n.getX(i);
    const y = n.getY(i);
    const z = n.getZ(i);
    if (!(x * x + y * y + z * z > .5)) n.setXYZ(i, 0, 1, 0);
  }
  return g;
}

// A mesh with an optional parent; the geometry and material are used as given.
export const mesh = (g, m, parent) => {
  const o = new THREE.Mesh(g, m);
  parent?.add(o);
  return o;
};

// A shape extruded along z, centred, with a small bevel on both faces.
export function extrude(
  shape, depth, bevel = .012, seg = 3, curveSegments = 32,
) {
  const g = new ExtrudeGeometry(shape, {
    depth: Math.max(.001, depth - 2 * bevel),
    bevelEnabled: true,
    bevelSize: bevel,
    bevelOffset: -bevel,
    bevelThickness: bevel,
    bevelSegments: seg,
    curveSegments,
  });
  g.translate(0, 0, -(depth / 2) + bevel);
  return g;
}
