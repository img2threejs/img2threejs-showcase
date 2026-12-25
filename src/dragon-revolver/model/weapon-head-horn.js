// Swept horn tubes with growth rings and root-to-tip vertex colour, plus the
// mirrored-pair and gold-band helpers used by the head assembly.
import * as THREE from 'three';
import { V, sweep, lerp, ss } from './weapon-geo.js';

const { max, abs, sin } = Math;

// A horn: a centripetal Catmull-Rom tube, r0*(1-t)^pw in radius, raised growth
// ring arches and fine lengthwise ribs in the surface, dark root to pale tip.
// The public `flat` option squashes the tube across its bending plane (the
// nose horn is 60%); it is kept under that name because other modules pass it.
export function hornGeo(pts, r0, { rings = 16, flat: sideSquash = 1, n = 160, tip = [.86, .6, .3], base = [.035, .025, .022], pw = .8 } = {}) {
  const taper = t => r0 * Math.pow(max(0, 1 - t), pw);
  const g = sweep(pts.map(p => V(...p)), {
    n, m: 28,
    a: t => taper(t) + .0008,
    b: t => taper(t) * sideSquash + .0008,
    mod: (t, u) => r0 * (1 - t) * (.085 * Math.pow(abs(sin(t * rings * Math.PI)), .6) * ss(1, .45, t) - .02 + .02 * sin(u * 44)),
  });
  const col = [], uv = g.attributes.uv, L = g.userData.L;
  for (let i = 0; i < uv.count; i++) {
    const t = uv.getY(i) / L, k = ss(.35, 1, t);
    const ring = .65 + .5 * Math.pow(abs(sin(t * rings * Math.PI)), .5) * ss(1.1, .4, t) + .3 * ss(.4, 1, t);
    for (let q = 0; q < 3; q++) col.push(lerp(base[q], tip[q], k * k) * ring);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

// Add geo twice: once as it is, once mirrored in z with its winding flipped.
export function mirrorPair(group, geo, material) {
  for (const s of [1, -1]) {
    const mesh = new THREE.Mesh(geo, material);
    if (s < 0) {
      const q = geo.clone();
      q.scale(1, 1, -1);
      const ix = q.index.array;
      for (let i = 0; i < ix.length; i += 3) { const t = ix[i]; ix[i] = ix[i + 1]; ix[i + 1] = t; }
      mesh.geometry = q;
    }
    group.add(mesh);
  }
}

// Two gold torus bands around a horn path at parameter t, on both sides.
export function addBand(group, pts, t, radius, M) {
  const c = new THREE.CatmullRomCurve3(pts.map(p => V(...p)), false, 'centripetal');
  const p = c.getPointAt(t), d = c.getTangentAt(t);
  for (const s of [1, -1]) for (const [o, k] of [[0, 1], [.032, .93]]) {
    const m = new THREE.Mesh(new THREE.TorusGeometry(radius * k, radius * .17, 12, 40), M.gold);
    m.position.copy(p).addScaledVector(d, o);
    m.position.z *= s;
    m.lookAt(m.position.clone().add(V(d.x, d.y, d.z * s)));
    group.add(m);
  }
}
