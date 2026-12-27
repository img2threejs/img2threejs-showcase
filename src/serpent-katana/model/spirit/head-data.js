// Geometry helpers shared by the head's shells and by the carvings: per-vertex relief data,
// joining indexed geometries, a surface with arc-length data, and the skull and jaw shells.
import * as THREE from 'three';
import { V, lerp } from '../lib/math.js';
import { surf, fixNormals } from '../lib/geo.js';
import { upper, lower, normalAt, X1, LX1, EYE } from './head-curves.js';

// Tag every vertex with four numbers, usually its (u, v) plus a kind and a detail.
export function withData(g, fn) {
  const count = g.attributes.position.count;
  const data = new Float32Array(count * 4);
  const uv = g.attributes.uv;
  for (let i = 0; i < count; i++) data.set(fn(uv.getX(i), uv.getY(i), i), i * 4);
  g.setAttribute('aData', new THREE.BufferAttribute(data, 4));
  return g;
}

// Join indexed geometries that carry position, normal, uv and aData, renumbering the indices.
export function join(list) {
  const pos = [], nor = [], uv = [], dat = [], idx = [];   // the joined arrays
  let base = 0;   // the first index of the next geometry
  for (const g of list) {
    const pa = g.attributes.position.array, na = g.attributes.normal.array;
    const ua = g.attributes.uv.array, da = g.attributes.aData.array;
    for (let i = 0; i < pa.length; i++) pos.push(pa[i]);
    for (let i = 0; i < na.length; i++) nor.push(na[i]);
    for (let i = 0; i < ua.length; i++) uv.push(ua[i]);
    for (let i = 0; i < da.length; i++) dat.push(da[i]);
    for (const i of g.index.array) idx.push(i + base);
    base += g.attributes.position.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));   // the joined arrays
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));   // and their normals
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));   // and their uvs
  g.setAttribute('aData', new THREE.Float32BufferAttribute(dat, 4));   // and their data
  g.setIndex(idx);
  return g;
}

// A shell over (x, p) with aData = (x, p, kind, arc from the midline in cm). The x spacing is
// stretched towards the front so the tip is not wasted on a few rows.
function shell(f, x1, kind, flip, nu = 128, nv = 190) {   // a grid over (x, p)
  // nu x nv grid; the x spacing is stretched towards the front.
  const X = v => lerp(-1.2, x1, 1 - Math.pow(1 - v, 1.3));   // stretched x
  const arcs = [];
  for (let j = 0; j <= nv; j++) {
    const x = X(j / nv), row = [0];
    let prev = f(x, -1);
    for (let i = 1; i <= nu; i++) {
      const q = f(x, -1 + 2 * i / nu);
      row.push(row[i - 1] + q.distanceTo(prev));
      prev = q;
    }
    const mid = row[nu / 2];
    arcs.push(row.map(a => a - mid));
  }
  return surf(nu, nv, (u, v) => f(X(v), u * 2 - 1).toArray(), {
    flip,
    attr: (u, v) => [X(v), u * 2 - 1, kind, arcs[Math.round(v * nv)][Math.round(u * nu)]],
  });
}

// Turn a surface inside out when its normals face the given core point.
export function outward(g, f) {   // f is the core point, inside the head
  const p = g.attributes.position, n = g.attributes.normal;
  const i = Math.floor(p.count / 2) + 3;
  const v = V().fromBufferAttribute(p, i);   // a point near the middle of the shell
  const facing = V().fromBufferAttribute(n, i).dot(v.sub(f));
  if (facing < 0) {
    const ix = g.index.array;
    for (let k = 0; k < ix.length; k += 3) { const t = ix[k]; ix[k] = ix[k + 1]; ix[k + 1] = t; }
    g.computeVertexNormals();
    fixNormals(g);
  }
  return g;
}

// The eye's seat on the upper skull, set a little into the socket, with its outward normal.
export function eyeCentre() {
  const s = upper(EYE.x, EYE.p);
  const n = normalAt(upper, EYE.x, EYE.p);
  if (n.z < 0) n.negate();
  return { p: s.addScaledVector(n, -.2), n };   // a little into the socket
}

// The skull shell and the lower jaw shell.
export const skullGeo = (nu, nv) => outward(
  shell(upper, X1, 0, false, nu, nv), V(4, 0, 0),
);
export const jawGeo = (nu, nv) => outward(
  shell(lower, LX1, 1, true, nu, nv), V(4, -.3, 0),
);
