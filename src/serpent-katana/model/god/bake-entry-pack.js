// Build time, in node: sculpts the head and packs it into one binary (see clay-data.js).
// Positions and normals go in as 16-bit integers, the per-vertex data as 8-bit, and the scale
// seats as instance matrices.
import { V } from '../lib/math.js';
import { sculpt, scaleSeats, LIP } from './sculpt.js';
import * as THREE from 'three';

// Quantise a float to a byte.
function u8(v) {
  return Math.max(0, Math.min(255, Math.round(v * 255)));
}

export function bake() {
  const parts = [];
  for (const up of [true, false]) {
    const g = sculpt(up, .05);
    const p = g.attributes.position.array, n = g.attributes.normal.array;
    const d = g.attributes.aData.array, m = g.attributes.aMore.array;
    parts.push(
      Int16Array.from(p, v => Math.round(v * 2700)),
      Int16Array.from(n, v => Math.round(v * 32767)),
      Uint8Array.from(d, (v, i) => u8(i % 4 === 1 ? v * 2 : v)),
      Uint8Array.from(m, (v, i) => u8(i % 4 === 2 ? v * .5 : v)),
      g.index.array,
    );
    // The scale seats, as instance matrices and per-instance data.
    const seats = scaleSeats(up), M = new Float32Array(seats.length * 16), A = new Float32Array(seats.length * 4);
    const x = new THREE.Matrix4();
    seats.forEach((s, i) => {
      const across = V().crossVectors(s.n, s.back).normalize();
      x.makeBasis(s.back.clone().multiplyScalar(s.l), across.multiplyScalar(s.w), s.n.clone().multiplyScalar(s.l));
      x.setPosition(s.p);
      M.set(x.elements, i * 16);
      const angle = Math.atan2(Math.abs(s.p.z), s.p.y - LIP(s.p.x));
      A.set([s.r, s.ao, s.p.x, angle], i * 4);
    });
    parts.push(M, A);
  }
  return parts;
}
