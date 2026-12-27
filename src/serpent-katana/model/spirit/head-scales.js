// Overlapping keeled scales standing just proud of the skull. Each scale is a nine-point rosette
// (centre, then the rim from the front round to the front again) with aData = (x, p, 7, 0 keel .. 1 rim).
import * as THREE from 'three';
import { V, lerp, ss, rng } from '../lib/math.js';
import { fixNormals } from '../lib/geo.js';
import { upper, normalAt } from './head-curves.js';
import { eyeCentre } from './head-data.js';

export function scaleGeo(density = 1) {
  const R = rng(12);
  const pos = [], uv = [], dat = [], idx = [];
  const eye = eyeCentre().p;
  let row = 0;
  for (let x = .1; x < 7.9; row++) {
    const len = lerp(.82, .46, ss(.5, 7.5, x)) / density;
    const wid = len * .82;
    // The arc length across this row, so scales keep their size as the head narrows.
    const arc = [0];   // cumulative distance from the midline, in cm
    let prev = upper(x, 0);
    for (let i = 1; i <= 60; i++) {
      const q = upper(x, .76 * i / 60);
      arc.push(arc[i - 1] + q.distanceTo(prev));
      prev = q;
    }
    const count = Math.floor(arc[60] / (wid * .9));   // how many scales fit across the row
    for (let k = -count; k <= count; k++) {
      const slot = k + (row % 2) * .5;
      const want = Math.abs(slot) * wid * .92;
      if (want > arc[60]) continue;
      let j = 1;
      while (j < 60 && arc[j] < want) j++;
      const p = Math.sign(slot || 1) * .76 * (j - 1 + (want - arc[j - 1]) / (arc[j] - arc[j - 1] || 1)) / 60;
      const c = upper(x, p);
      // Leave the eye and the pits smooth.
      const near = V(c.x, c.y, Math.abs(c.z)).distanceTo(eye);
      if (near < 1.22) continue;
      if (x > 6.6 && Math.abs(p) > .5) continue;
      const N = normalAt(upper, x, p);
      const T = upper(x + .05, p).sub(upper(x - .05, p)).normalize();
      const S = V().crossVectors(N, T).normalize();
      const j1 = 1 + (R() - .5) * .16;
      const P = (t, s, l) => {
        const q = c.clone().addScaledVector(T, t * len * j1);
        q.addScaledVector(S, s * wid * j1);
        return q.addScaledVector(N, l * len);
      };
      // Centre, then the rim from the front point round to the front again.
      const pts = [
        [P(-.1, 0, .15), .0], [P(.5, 0, .02), .3], [P(.34, .36, .012), 1], [P(-.1, .56, .02), 1],
        [P(-.55, .34, .07), 1], [P(-.92, 0, .17), .34], [P(-.55, -.34, .07), 1], [P(-.1, -.56, .02), 1],
        [P(.34, -.36, .012), 1],
      ];
      const base = pos.length / 3;
      for (const [q, w] of pts) {
        pos.push(q.x, q.y, q.z);
        uv.push(0, 0);
        dat.push(x, p, 7, w);
      }
      for (let i = 0; i < 8; i++) {
        idx.push(base, base + 1 + (i + 1) % 8, base + 1 + i);
      }
    }
    x += len * .6;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));   // the scale rosettes
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));   // all zero
  g.setAttribute('aData', new THREE.Float32BufferAttribute(dat, 4));   // and their data
  g.setIndex(idx);
  // Make sure the faces look outward.
  g.computeVertexNormals();
  const n = g.attributes.normal;
  const v = V().fromBufferAttribute(g.attributes.position, 0);
  if (V().fromBufferAttribute(n, 0).dot(v.sub(V(v.x, -.4, 0))) < 0) {
    const ix = g.index.array;
    for (let k = 0; k < ix.length; k += 3) { const t = ix[k]; ix[k] = ix[k + 1]; ix[k + 1] = t; }
    g.computeVertexNormals();
  }
  return fixNormals(g);
}
