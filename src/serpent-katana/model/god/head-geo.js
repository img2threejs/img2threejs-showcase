// Small helpers shared by the head assembly.
import * as THREE from 'three';
import { V } from '../lib/math.js';
import { LIP, W, HINGE } from './sculpt-profile.js';

// A point on the lip line: x along the head, up for the upper jaw, down for the lower.
export const lipAt = (x, up) => V(x, LIP(x) + (up ? .12 : -.14), W(x) * .93);

// Give a geometry an aS attribute from a function of its uv (or 0).
export function as(g, fn) {
  const n = g.attributes.position.count, d = new Float32Array(n * 4), uv = g.attributes.uv;
  for (let i = 0; i < n; i++) d.set(fn(uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0), i * 4);
  g.setAttribute('aS', new THREE.BufferAttribute(d, 4));
  return g;
}

// An empty geometry with the attributes the flesh materials want.
export function blank() {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(9), 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(9).fill(1), 3));
  g.setAttribute('aS', new THREE.Float32BufferAttribute(new Float32Array(12), 4));
  return g;
}

// Add a mesh, with the head's usual shadow flags.
export const addMesh = (parent, geo, mat, cast = true) => {
  const o = new THREE.Mesh(geo, mat);
  o.frustumCulled = false; o.castShadow = cast; o.receiveShadow = true;
  parent.add(o); return o;
};

// Rotate a point about the jaw hinge by a.
export const spin = (p, a) => {
  const x = p.x - HINGE.x, y = p.y - HINGE.y;
  return V(HINGE.x + x * Math.cos(a) - y * Math.sin(a), HINGE.y + x * Math.sin(a) + y * Math.cos(a), p.z);
};
