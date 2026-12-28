// The habaki: a two-part gold collar shaped to the blade, with file marks cut by hand.
import * as THREE from 'three';
import { PI, bend } from './lib/math.js';
import { mesh, extrude } from './lib/geo.js';
import { section } from './blade-section.js';
import { patch } from './mats.js';

// The collar's outline on one side of the blade, from under the edge up over the ridge and spine.
function collarOutline(e, grow) {
  const t = e.t, tm = e.tm;
  return [
    [e.nE - grow * 1.5, 0],          // under the edge
    [e.nE + .3, t * .5 + grow],      // the lower wall
    [e.nR, t + grow * 1.2],          // over the ridge
    [e.nM + .02, tm + grow * 1.1],   // the upper flat
    [e.nM + e.peak + grow, .02],     // past the spine
  ];
}

// One collar: the outline mirrored in z, extruded along the blade, then bent onto the arc.
function collar(s0, s1, grow, bevel) {
  const e = section(1.2);
  const half = collarOutline(e, grow);
  const mirrored = half.slice().reverse().map(([n, z]) => [n, -z]);
  const outline = [...half, ...mirrored];
  const shape = new THREE.Shape(outline.map(([n, z]) => new THREE.Vector2(z, n)));
  const solid = extrude(shape, s1 - s0, bevel, 3);
  solid.rotateY(PI / 2); solid.translate((s0 + s1) / 2, 0, 0);   // the outline is symmetric in z
  return bend(solid);
}

// File marks cut by hand: the spacing, depth and angle of every stroke differ a little, and some fade.
export function habakiMat(tint, side = 1) {
  const mat = new THREE.MeshPhysicalMaterial({ color: tint, metalness: 1, roughness: .26, clearcoat: .3 });
  return patch(mat, {
    surface: `{
      float a = (vObj.x * ${side > 0 ? '1.' : '-1.'} + vObj.y * .55) * 7.5;
      a += (vn(vec3(a * .55, 2., 3.)) - .5) * 1.5 + (fb(vObj * vec3(.7, 1.1, .7) + 4.) - .5) * 1.1;
      float aa = clamp(1. - fwidth(a) * 2., 0., 1.);
      float id = floor(a), k = h31(vec3(id, 3., 7.));
      float run = smoothstep(.22, .5, vn(vec3(id * 3.7, vObj.y * 1.3, vObj.z)));
      float l = abs(fract(a) - .5) * 2.;
      float cut = (1. - smoothstep(.0, .22 + .3 * k, l)) * (.25 + .75 * k) * run;
      float b = fb(vObj * 2.2);
      float hair = vn(vec3(a * 9., vObj.y * 1.5 - vObj.x * .8, vObj.z * 2.));
      normal = bump(normal, (-cut * .010 + hair * .0012) * aa, 1.);
      diffuseColor.rgb *= .66 + .38 * b - cut * .22 * aa;
      roughnessFactor += .06 + cut * .12 * aa + (b - .5) * .24 + (hair - .5) * .08 * aa;
    }`,
  });
}

export function buildHabaki(parent, M) {
  // The lower collar, the upper collar, and the two gold bands between and above them.
  const parts = [
    [-.05, 3.1, .09, .045, M.habaki],
    [-.06, 1.75, .17, .05, M.habaki2],
    [1.75, 1.98, .15, .06, M.gold],
    [2.95, 3.14, .105, .045, M.gold],
  ];
  for (const [s0, s1, grow, bevel, mat] of parts) mesh(collar(s0, s1, grow, bevel), mat, parent);
}
