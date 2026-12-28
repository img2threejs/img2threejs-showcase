// The sculpted skin: the field is meshed, then every vertex is pushed along its normal by the
// relief — raised shields with dark seams between them, a wet mouth, loose skin round the eye.
// Each vertex carries aData = (wetness, seam distance, plate random, occlusion) and
// aMore = (thinness, plate mask, lip, kind).
import * as THREE from 'three';
import { rng, ss } from '../lib/math.js';
import { polygonize } from './sdf.js';
import { W, LIP, EYE } from './sculpt-profile.js';
import { upperField, lowerField, wetUpper, wetLower } from './sculpt-fields.js';
import { shields, occl } from './sculpt-shields.js';

export function sculpt(up, h = .05) {
  const field = up ? upperField : lowerField;
  const m = polygonize(field, up ? [-1.9, -1.5, 0] : [-1.7, -3.1, 0], up ? [9.7, 2.6, 3.9] : [9.5, .2, 3.6], h);
  const n = m.pos.length / 3, half = m.half;
  const data = new Float32Array(n * 4), more = new Float32Array(n * 4);
  const S = shields(up), pos = m.pos, nor = m.nor, R = rng(5);
  const rnd = S.map(() => R());
  for (let i = 0; i < half; i++) {
    const j = i * 3, x = pos[j], y = pos[j + 1], z = pos[j + 2];
    const nx = nor[j], ny = nor[j + 1], nz = nor[j + 2], l = LIP(x);
    const wet = up ? wetUpper(x, y, z)
      : wetLower(x, y, z);
    // Nearest two shields: their difference is how far the point is from the groove.
    let a = 1e9, b = 1e9, who = 0;
    for (const s of S) {
      const dx = (x - s[0]) * s[3], dy = (y - s[1]) * s[4], dz = (z - s[2]) * s[5];
      const d = dx * dx + dy * dy + dz * dz;
      if (d < a) {
        b = a; a = d; who = s[6];
      } else if (d < b) {
        b = d;
      }
    }
    a = Math.sqrt(a);
    b = Math.sqrt(b);
    // Paired plates meet on the midline: there the groove runs along z.
    const mz = S.length && S[who][2] < .4 && S[who][2] > .05 ? z * 2.2 / .34 * .5 : 9;
    const seam = Math.min(b - a, mz) * .38;
    const e = Math.sqrt(
      (x - EYE.p[0]) ** 2 + (y - EYE.p[1]) ** 2 + (z - EYE.p[2]) ** 2,
    );
    // The plate mask: the armoured shields, not the lips, the eye or the wet mouth.
    let mask = up
      ? Math.max(ss(6.2, 6.75, x), ss(.62, .48, y - l), ss(1.36, 1.5, y) * ss(3.1, 3.5, x) * ss(1.12, 1.25, z))
        * ss(.84, .97, e)
        * ss(.26, .4, Math.hypot(x - 7.14, (y - .3) * 1.2, (z - 1.75) * .5))
        * ss(.16, .27, Math.hypot(x - 8.52, y - .42, (z - 1.2) * .5))
      : Math.max(ss(3.2, 3.9, x), ss(.62, .48, l - y));
    mask *= 1 - wet;
    if (x < -.3) mask *= ss(-1, -.3, x);
    const dome = ss(0, .11, seam);
    const rise = .055 * dome + .012 * ss(0, .34, seam) + (rnd[who] - .5) * .02;
    let k = mask * (rise - .05);
    // The mouth: palate ribs, wrinkled gums, folds at the back.
    if (wet > .01) {
      const w = W(x), q = z / w;
      if (up) {
        const ribs = .06 * Math.pow(Math.abs(Math.sin(x * 5.2 + q * q * 3 + .3 * Math.sin(q * 9))), .6)
          * ss(.5, .36, q) * ss(.8, 2, x) * ss(7.2, 6.2, x);
        const midline = .05 * Math.exp(-((z / .06) ** 2)) * ss(7.6, 6.4, x);
        k += wet * (ribs - midline);
      } else {
        k += wet * .014 * Math.sin(z * 13 + Math.sin(x * 2.3) * 2.2) * ss(.2, .4, q) * ss(8, 6.5, x);
      }
    }
    // Loose skin: fine folds round the eye and the mouth's corner.
    const loose = (1 - mask) * (1 - wet) * .012 * Math.sin((e - .6) * 40);
    k += loose * ss(1.15, .72, e);
    pos[j] += nx * k;
    pos[j + 1] += ny * k;
    pos[j + 2] = Math.max(z === 0 ? 0 : 1e-4, z + nz * k);
    const ao = occl(field, x, y, z, nx, ny, nz);
    const inner = -field(x - nx * .5, y - ny * .5, Math.abs(z - nz * .5));
    const dat = [wet, mask > .02 ? seam : .5, rnd[who], ao];
    data.set(dat, i * 4);
    const mor = [1 - ss(.05, .5, inner), mask, up ? y - l : l - y, 0];
    more.set(mor, i * 4);

    // The mirror image, with its own plate random.
    const J = (i + half) * 3;
    pos[J] = pos[j]; pos[J + 1] = pos[j + 1]; pos[J + 2] = -pos[j + 2];
    data.set(data.subarray(i * 4, i * 4 + 4), (i + half) * 4);
    more.set(more.subarray(i * 4, i * 4 + 4), (i + half) * 4);
    const mirrored = (rnd[who] * 7.31) % 1;
    data[(i + half) * 4 + 2] = mirrored;
  }
  // Shading normals from the finished relief, joined over the midline.
  const nrm = new Float32Array(n * 3);
  const ix = m.idx;
  for (let t = 0; t < ix.length; t = t + 3) {
    const ia = ix[t] * 3, ib = ix[t + 1] * 3, ic = ix[t + 2] * 3;
    const ux = pos[ib] - pos[ia], uy = pos[ib + 1] - pos[ia + 1], uz = pos[ib + 2] - pos[ia + 2];
    const vx = pos[ic] - pos[ia], vy = pos[ic + 1] - pos[ia + 1], vz = pos[ic + 2] - pos[ia + 2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    for (const q of [ia, ib, ic]) { nrm[q] += cx; nrm[q + 1] += cy; nrm[q + 2] += cz; }
  }
  for (let i = 0; i < n; i++) {
    const l = Math.hypot(nrm[i * 3], nrm[i * 3 + 1], nrm[i * 3 + 2]);
    if (l > 1e-9) { nrm[i * 3] /= l; nrm[i * 3 + 1] /= l; nrm[i * 3 + 2] /= l; }
    else nrm.set(nor.subarray(i * 3, i * 3 + 3), i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('aData', new THREE.BufferAttribute(data, 4));
  g.setAttribute('aMore', new THREE.BufferAttribute(more, 4));
  const index = new THREE.BufferAttribute(ix, 1);
  g.setIndex(index);
  return g;
}
