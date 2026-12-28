// Shide: a strip of paper cut and folded into a lightning zigzag, hanging from `at`.
import * as THREE from 'three';
import { V, lerp, ss, PI, rng, bend } from './lib/math.js';
import { surf, mesh } from './lib/geo.js';

export function shide(at, lean, M, parent) {
  const R = rng(Math.round(at.x * 100));
  const w = .56, h = .92, TH = .016;
  // A leaf of heavy paper: curled, a little buckled, with a real cut edge.
  // c: its four corners, curl: bow in cm.
  const leaf = (c, curl, shade, seed) => {   // one leaf of paper
    const mid = (x, v) => {
      const p = c[0].clone().lerp(c[1], x);
      p.lerp(c[3].clone().lerp(c[2], x), v);
      p.z += curl * (1 - (2 * x - 1) ** 2)
        + .05 * Math.sin(v * PI) * (x - .3)
        + .012 * Math.sin(x * 9 + seed) * Math.sin(v * 7 + seed * 2)
        + .10 * v * v * Math.sin(seed * 1.7);
      return p;
    };
    const g = surf(28, 14, (u, v) => {
      // Round the leaf: along its front, over the edge, back along its rear.
      const a = u * 2, front = a < 1, x = front ? a : 2 - a;
      const e = Math.min(1, Math.min(x, 1 - x) * 14), p = mid(x, v);
      const y = at.x + p.x + p.y * lean;
      const z = at.z + p.z + (front ? 1 : -1) * TH * Math.sqrt(e);
      return [y, at.y + p.y, z];
    }, { closed: true });
    const n = g.attributes.position.count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const u = (i % 29) / 28 * 2;
      const x = u < 1 ? u : 2 - u;
      const v = Math.floor(i / 29) / 14;
      // Dark in the fold above, lighter where it hangs free; faint fibres in the pulp.
      const k = shade * lerp(.42, 1, ss(0, .32, v)) * (.93 + .14 * R()) * (u < 1 ? 1 : .8);   // tone
      col.set([k, k * .985, k * .94], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));   // vertex colours
    if (g.attributes.normal.getZ(29 * 7 + 7) < 0) {
      const ix = g.index.array;
      for (let j = 0; j < ix.length; j += 3) { const t = ix[j]; ix[j] = ix[j + 1]; ix[j + 1] = t; }
      g.computeVertexNormals();
    }
    mesh(bend(g), M.paper, parent);
  };
  leaf([V(.1, .62, -.1), V(.34, .62, -.1), V(.36, -.06, .02), V(.08, -.06, .02)], .02, .7, 1);   // the top leaf
  let x = 0, y = 0;
  for (let i = 0; i < 4; i++) {
    // Each leaf hangs from a slanted fold over the one before, turned the other way and swung out below.
    const z0 = -.05 + i * .055;
    const out = .16 + .1 * R();
    const t = (i % 2 ? 1 : -1) * .09;
    const corners = [
      V(x, y, z0 - t), V(x + w, y - .13, z0 + t),
      V(x + w + .05, y - h - .13, z0 + out + t * 1.6), V(x + .05, y - h, z0 + out - t * 1.6),
    ];
    leaf(corners, .055 + .03 * R(), i % 2 ? .82 : 1, i * 2 + 3);
    x += w * .62; y -= h * .72;
  }
}
