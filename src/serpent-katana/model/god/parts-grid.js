// A grid of vertices: fn(s, t, i, j) -> [position, aS]. The indices wind so the front face is up.
import * as THREE from 'three';
import { fixNormals } from '../lib/geo.js';

export function gridGeo(cols, rows, fn, extra = 'aS') {
  const P = [], A = [], I = [];
  const n = cols.length;
  rows.forEach((t, j) => cols.forEach((s, i) => {
    const [p, a] = fn(s, t, i, j);
    P.push(...p); A.push(...a);
  }));
  for (let j = 0; j < rows.length - 1; j++) for (let i = 0; i < n - 1; i++) {
    const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
    I.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute(extra, new THREE.Float32BufferAttribute(A, 4));
  g.setIndex(I);
  g.computeVertexNormals();
  return fixNormals(g);
}
