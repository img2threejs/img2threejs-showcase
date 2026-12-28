// The large shields of the head, named after the real plates of a snake's skull. Each shield is
// [x, y, z, 1/sx, 1/sy, 1/sz, index]: the inverse sizes make the nearest-shield search an
// ellipse distance. The relief between them is the groove.
import { PI, clamp } from '../lib/math.js';
import { W, LIP, DEEP } from './sculpt-profile.js';

export function shields(up) {
  const L = [];
  const add = (x, y, z, a, b, c) => {
    L.push([x, y, z, 1 / a, 1 / b, 1 / c, L.length]);
  };
  if (up) {
    add(9.2, .2, 0, .5, .5, .55);                                                          // rostral
    // Internasals and prefrontals, from the snout back.
    add(8.72, .72, .3, .36, .4, .34);
    add(8.0, .98, .36, .44, .4, .42);
    add(7.18, 1.2, .3, .46, .4, .36);
    add(7.55, 1.02, .82, .4, .4, .36);
    add(6.72, 1.32, .84, .42, .4, .4);
    add(6.3, 1.45, .24, .46, .4, .34);
    // Nasals, either side of the nostril.
    add(8.55, .42, 1.1, .36, .32, .4);
    add(8.12, .74, 1.1, .34, .24, .36);
    add(7.88, .42, 1.38, .34, .26, .4);
    add(7.45, .84, 1.44, .38, .24, .36);
    add(7.6, .12, 1.56, .3, .22, .4);
    add(6.8, .72, 1.75, .32, .26, .4);
    add(6.6, .3, 1.8, .24, .26, .4);
    add(7.12, .3, 1.66, .42, .34, .4);
    add(6.72, -.02, 1.72, .32, .16, .4);   // the last shield
    // Supralabials: the upper lip scales.
    for (let i = 0; i < 12; i++) {
      const x = 8.72 - i * .72 - (i > 6 ? (i - 6) * .06 : 0);
      add(x, LIP(x) + .2, W(x) * .97, .37, .3, .42);
    }
    // Brow plates over the eye.
    for (let i = 0; i < 5; i++) {
      const x = 6.35 - i * .66;
      add(x, 1.4 + .1 * i, 1.95 - .06 * i, .38, .6, .5);
    }
  } else {
    add(8.98, -.35, 0, .42, .5, .4);
    // Infralabials: the lower lip scales.
    for (let i = 0; i < 12; i++) {
      const x = 8.5 - i * .72 - (i > 6 ? (i - 6) * .05 : 0);
      add(x, LIP(x) - .24, W(x) * .93, .37, .32, .42);
    }
    // Chin shields.
    for (let i = 0; i < 4; i++) {
      const x = 8.1 - i * 1.18;
      add(x, LIP(x) - DEEP(x) * .95, .3, .72, .5, .34);
    }
    // The throat scales, unrolled round the jaw.
    for (let r = 0; r < 14; r++) {
      for (let q = 0; q < 6; q++) {
        const x = 8.0 - r * .62 - (q % 2) * .31, t = (.3 + q * .235) * .62;
        if (x > 7.6 - q * .1 && q < 2) continue;
        const half = t * PI / 2, lip = LIP(x);
        const y = lip - DEEP(x) * Math.cos(half), z = W(x) * .955 * Math.sin(half);
        if (q > 0 && y < lip - .52) add(x, y, z, .38, .34, .34);
      }
    }
  }
  return L;
}

// How much the field occludes a point: how quickly free space opens along the normal.
export const occl = (f, x, y, z, nx, ny, nz) => {
  let o = 0, k = 1;
  for (const s of [.08, .2, .45, .9, 1.6]) {
    o += k * Math.max(0, s - f(x + nx * s, y + ny * s, Math.abs(z + nz * s))) / s;
    k *= .72;
  }
  return clamp(1 - o * .36);
};
