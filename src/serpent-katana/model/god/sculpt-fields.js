// The viper skull and the lower jaw as distance fields. The skull is a flat armoured loft with
// a heavy brow over a deep-set eye, venom glands that push the cheeks out, heat pits, nostrils,
// rolled lips and a ribbed wet mouth. The jaw is a separate piece, hinged behind the skull.
import { ss } from '../lib/math.js';
import { smin, smax, ball, ell, cap, ring } from './sdf.js';
import {
  W, TOP, LIP, DEEP, EXP, EYE, FANG_AT, ROOTS,
  loft, endcap, palateY, floorY, cavityW,
} from './sculpt-profile.js';

// The upper skull: the bony loft, the brow, the eye socket, the pits and the mouth cavity.
export function upperField(x, y, z) {
  const w = W(x), l = LIP(x);
  const h = Math.max(.02, TOP(x) - l), e = EXP(x);
  let d = loft(x, y, z, w, h, l, e);
  // Blunt the back and the snout.
  d = smax(d, -1.5 - x, .5);
  d = smax(d, x - 9.24, .2);
  // Skull roof: two parietal swellings either side of a shallow midline valley.
  const parietal = ell(x, y, z, 2.0, 1.12, 1.35, 2.1, .72, 1.0);
  d = smin(d, parietal, .55);
  const valley = cap(x, y, z, 1.4, 2.12, 0, 5.8, 1.86, 0, .3, .2);
  d = smax(d, -valley, .5);
  // The venom gland, the jaw muscle and the quadrate corner.
  const gland = ell(x, y, z, 2.35, .12, 2.18, 1.95, .92, 1.08);
  d = smin(d, gland, .5);
  const muscle = ell(x, y, z, .55, -.02, 1.95, .95, .72, .8);
  d = smin(d, muscle, .5);
  const quadrate = cap(x, y, z, 4.7, .52, 2.62, 1.1, .92, 3.0, .1, .16);
  d = smax(d, -quadrate, .4);
  // The brow: a thick bony shelf that drops towards the snout and overhangs the eye.
  const browBack = cap(x, y, z, 3.5, 1.62, 1.62, 5.2, 1.5, 1.9, .42, .4);
  d = smin(d, browBack, .4);
  const browFront = cap(x, y, z, 5.2, 1.5, 1.9, 6.85, .98, 1.56, .4, .2);
  d = smin(d, browFront, .24);
  // The canthus: the hard line from brow to nostril, and the hollow below it.
  const canthus = cap(x, y, z, 6.7, 1.0, 1.5, 8.6, .7, .92, .2, .14);
  d = smin(d, canthus, .22);
  const hollow = ell(x, y, z, 7.4, .48, 2.12, 1.05, .3, .46);
  d = smax(d, -hollow, .3);
  // The eye socket, then the rolled skin of the lids.
  const E = EYE.p, n = EYE.n;
  const socket = ball(x, y, z, E[0], E[1], E[2], EYE.r + .03);
  d = smax(d, -socket, .16);
  const lx = E[0] + n[0] * .34, ly = E[1] + n[1] * .34;
  const lz = E[2] + n[2] * .34;
  const lid = ring(x, y, z, [lx, ly - .02, lz], n, [.93, -.14, -.35], .47, .125, 1.28);
  d = smin(d, lid, .16);
  const pupil = ball(x, y, z, E[0], E[1], E[2], EYE.r + .015);
  d = smax(d, -pupil, .05);
  // Cheek bone behind the eye.
  d = smin(d, cap(x, y, z, 4.95, .3, 2.05, 3.2, .3, 2.75, .13, .2), .4);
  // The heat pit and the nostril, each with a raised rim.
  const pitRim = ring(x, y, z, [7.12, .3, 1.66], [.5, .1, .86], [.8, .35, -.45], .24, .1, 1.3);
  d = smin(d, pitRim, .16);
  const pit = ell(x, y, z, 7.19, .3, 1.78, .25, .18, .30);
  d = smax(d, -pit, .1);
  const nostrilRim = ring(x, y, z, [8.5, .42, 1.12], [.55, .2, .81], [.6, .6, -.5], .17, .085, 1.3);
  d = smin(d, nostrilRim, .14);
  const nostril = ell(x, y, z, 8.53, .42, 1.12, .17, .11, .3);
  d = smax(d, -nostril, .07);
  // The swollen skin where the horns break through.
  for (const [a, b, c, r] of ROOTS) if (Math.abs(x - a) < 2) {
    d = smin(d, ball(x, y, z, a, b - r * .3, c - r * .15, r), .34);
  }
  // The mouth: cut along the lip line, hollow under the palate.
  const cut = l - y;
  d = smax(d, cut, .16);
  const cw = cavityW(x, .93);
  const pal = Math.max(y - palateY(x, z), z - cw, x - 8.72, -.1 - x);
  d = smax(d, -pal, .16);
  // Lip roll along the outside edge.
  if (x > -.6) {
    const roll = Math.hypot(y - l - .15, z - w * .955) - .15 * ss(9.3, 8.7, x);
    d = smin(d, Math.max(roll, endcap(x, -.6, 9.1)), .2);
  }
  // Pterygoid ridges either side of the palate, and the fleshy bed the fangs fold into.
  if (y < l + .9) {
    const pterygoid = cap(x, y, z, 1.2, LIP(1.2) + .42, 1.05, 6.6, LIP(6.6) + .34, .5, .16, .12);
    d = smin(d, pterygoid, .24);
    const fangBed = ell(x, y, z, FANG_AT[0], LIP(7.55) + .3, FANG_AT[1], .62, .36, .36);
    d = smin(d, fangBed, .2);
  }
  // The eye socket's floor bulges softly into the roof of the mouth.
  const socketFloor = cap(x, y, z, 4.9, .0, 1.24, 6.6, -.02, 1.2, .36, .34);
  d = smin(d, socketFloor, .2);
  const eyeHole = ball(x, y, z, E[0], E[1], E[2], EYE.r + .015);
  return smax(d, -eyeHole, .03);
}

// The lower jaw: the bone, the chin groove, the tooth ridge, the tongue sheath and the glottis.
export function lowerField(x, y, z) {
  const w = W(x) * .955, l = LIP(x) - .04;
  const h = Math.max(.02, DEEP(x));
  const jawWidth = w * ss(9.2, 8.9, x);
  let d = loft(x, y, z, jawWidth, h, l, 2.1);
  d = smax(d, -1.2 - x, .5);
  d = smax(d, x - 9.1, .3);
  const jawMuscle = ell(x, y, z, 1.9, -1.3, 2.05, 1.8, .62, .8);
  d = smin(d, jawMuscle, .5);
  const jawBone = cap(x, y, z, 2.6, -1.35, 2.2, 8.0, -.72, .78, .3, .2);
  d = smin(d, jawBone, .4);
  const chin = cap(x, y, z, 2.4, -2.62, 0, 8.4, -1.2, 0, .3, .12);
  d = smax(d, -chin, .5);
  d = smax(d, y - l, .16);
  const cw = cavityW(x, .88);
  const hol = Math.max(floorY(x, z) - y, z - cw, x - 8.5, .1 - x);
  d = smax(d, -hol, .16);
  if (x > -.6) {
    const roll = Math.hypot(y - l + .13, z - w * .955) - .14 * ss(9.2, 8.6, x);
    d = smin(d, Math.max(roll, endcap(x, -.6, 8.9)), .18);
  }
  // The tooth ridge, the tongue sheath and the glottis: a ringed tube that opens forward.
  if (y > l - .9) {
    const toothRidge = cap(x, y, z, 1.6, LIP(1.6) - .26, 1.55, 7.6, LIP(7.6) - .24, .68, .13, .1);
    d = smin(d, toothRidge, .2);
    const tongueSheath = cap(x, y, z, 2.4, LIP(2.4) - .46, 0, 5.6, LIP(5.6) - .22, 0, .3, .27);
    d = smin(d, tongueSheath, .3);
    const glottis = ring(x, y, z, [5.72, LIP(5.72) - .17, 0], [.9, .43, 0], [0, 0, 1], .2, .085, .8);
    d = smin(d, glottis, .1);
    const glottisMouth = cap(x, y, z, 5.0, LIP(5) - .3, 0, 6.1, LIP(6.1) + .05, 0, .06, .13);
    d = smax(d, -glottisMouth, .06);
    const throat = cap(x, y, z, 6.1, LIP(6.1) - .46, 0, 7.9, LIP(7.9) - .36, 0, .2, .16);
    d = smin(d, throat, .24);
  }
  return d;
}

// How deep a point lies in the wet part of the mouth: 0 is skin, 1 is flesh.
export const wetUpper = (x, y, z) =>
  ss(.16, -.02, z - cavityW(x, .93)) * ss(.3, .1, y - palateY(x, z)) * ss(8.95, 8.75, x);
export const wetLower = (x, y, z) =>
  ss(.16, -.02, z - cavityW(x, .88)) * ss(.42, .2, floorY(x, z) - y) * ss(8.75, 8.5, x);
