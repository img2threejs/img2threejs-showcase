// The dragon head assembly: skull and jaw meshes, horns and spikes, teeth,
// eyes, hinge bolts and the bright-steel barrel inside the mouth. Head space:
// +X forward, bore axis on y = 0, everything mirrored about z = 0.
import * as THREE from 'three';
import { V, sweep, latheX, lerp, screwGeo } from './weapon-geo.js';
import { hornGeo, mirrorPair, addBand } from './weapon-head-horn.js';
import { buildHeadMesh, skullField, jawField, LIP, BROW, CHEEK, JAW_RAIL } from './weapon-head-skull.js';
import { spline } from './weapon-head-field.js';

const { sin } = Math;

// Jaw pivot in head space; the jaw group rotates about it.
const HINGE_X = .02, HINGE_Y = -.04;
// Cell size of the surface-nets mesher, skull and jaw alike.
const CELL = .0075;
// Gold inlay line widths, in the order the shader expects them.
const BROW_INLAY = .017, LIP_INLAY = .011, CHEEK_INLAY = .008, SPIRAL_INLAY = .012, NOSE_INLAY = .008, RAIL_INLAY = .011;

// Interpolate y and z along a [x, y, z, r] path at a given x.
function onPath(pts, x) {
  for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) {
    const t = (x - pts[i - 1][0]) / (pts[i][0] - pts[i - 1][0]);
    return [lerp(pts[i - 1][1], pts[i][1], t), lerp(pts[i - 1][2], pts[i][2], t)];
  }
  return pts[pts.length - 1].slice(1);
}

// A curved bone tooth with a gold collar, mirrored in z.
function tooth(group, x, y, z, len, radius, dir, lean, M) {
  const g = sweep([
    V(x, y, z), V(x + lean * .25, y + dir * len * .5, z * 1.03), V(x - lean * .5, y + dir * len, z * .99),
  ], { n: 26, m: 16, a: t => radius * Math.pow(1 - t, .7) + .0006, mod: (t, u) => radius * .05 * sin(u * 50) * (1 - t) });
  mirrorPair(group, g, M.bone);
  const collar = new THREE.TorusGeometry(radius * 1.05, radius * .28, 8, 24);
  for (const s of [1, -1]) {
    const ring = new THREE.Mesh(collar, M.gold);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(x, y + dir * radius * .35, z * s);
    group.add(ring);
  }
}

// Upper and lower tooth x positions with their lengths (the long fangs bold).
const UPPER_TEETH = [[.40, .06], [.49, .075], [.58, .07], [.67, .1], [.765, .09], [.86, .135], [.95, .19], [1.035, .11]];
const LOWER_TEETH = [[.36, .055], [.45, .07], [.54, .075], [.63, .09], [.72, .1], [.81, .12], [.9, .175], [.975, .1]];

function addTeeth(head, jawInner, M) {
  for (const [x, len] of UPPER_TEETH) { const [y, z] = onPath(LIP, x); tooth(head, x, y - .035, z * .97, len, .014 + len * .1, -1, .05 + len * .2, M); }
  for (const [x, len] of LOWER_TEETH) { const [y, z] = onPath(JAW_RAIL, x); tooth(jawInner, x, y + .04, z * .97, len, .013 + len * .1, 1, .04 + len * .2, M); }
}

// Horn paths: the great pair, the mid pair, the small cheek and brow spikes,
// the single nose horn, and the jaw spikes that turn with the lower jaw.
const GREAT_HORN = [[.06, .40, .17], [-.16, .60, .25], [-.52, .72, .34], [-.92, .70, .38], [-1.2, .82, .36], [-1.34, 1.0, .31]];
const MID_HORN = [[-.02, .28, .25], [-.24, .36, .38], [-.52, .36, .46], [-.72, .45, .46]];
const CHEEK_SPIKES = [
  [[[-.06, .1, .27], [-.24, .1, .39], [-.44, .05, .44], [-.58, .09, .44]], .046],
  [[[-.06, -.06, .26], [-.22, -.1, .36], [-.42, -.18, .39], [-.54, -.17, .38]], .04],
  [[[.3, .47, .2], [.2, .56, .235], [.08, .62, .25]], .036],
  [[[.2, .5, .22], [.08, .6, .27], [-.08, .66, .29]], .04],
];
const NOSE_HORN = [[.93, .3, 0], [.92, .42, 0], [.85, .53, 0], [.75, .58, 0]];
const JAW_SPIKES = [
  [[[.2, -.16, .22], [.06, -.24, .28], [-.1, -.3, .3]], .036],
  [[[.36, -.2, .2], [.24, -.29, .24], [.1, -.35, .25]], .03],
  [[[.93, -.22, 0], [.86, -.34, 0], [.74, -.42, 0]], .034],
];

function addHorns(head, jawInner, M) {
  mirrorPair(head, hornGeo(GREAT_HORN, .105, { rings: 26 }), M.horn);
  addBand(head, GREAT_HORN, .06, .108, M);
  mirrorPair(head, hornGeo(MID_HORN, .062, { rings: 14 }), M.horn);
  addBand(head, MID_HORN, .1, .062, M);
  for (const [pts, r] of CHEEK_SPIKES) mirrorPair(head, hornGeo(pts, r, { rings: 9, n: 90 }), M.horn);
  head.add(new THREE.Mesh(hornGeo(NOSE_HORN, .05, { rings: 8, flat: .6, n: 90 }), M.horn));
  for (const [pts, r] of JAW_SPIKES) mirrorPair(jawInner, hornGeo(pts, r, { rings: 7, n: 80 }), M.horn);
}

// Eyes: unlit spheres deep in their sockets, turned outwards.
function addEyes(head, M) {
  for (const s of [1, -1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(.062, 40, 28), M.eye);
    eye.position.set(.455, .285, .152 * s);
    eye.scale.set(1.15, .9, .8);
    eye.rotation.y = s > 0 ? .38 : Math.PI - .38;
    head.add(eye);
  }
}

// Slotted gold hinge bolts on both sides of the jaw pivot.
function addHinge(head, M) {
  const bolt = screwGeo(.052, .03);
  for (const s of [1, -1]) {
    const m = new THREE.Mesh(bolt, M.gold);
    m.position.set(HINGE_X, HINGE_Y, s * .305);
    if (s < 0) m.rotation.y = Math.PI;
    head.add(m);
  }
}

// Bright-steel barrel on the bore axis: a lathe profile, two gold rings and a
// molten bore wall seen from inside.
const BARREL_PROFILE = [[-.3, .125], [.48, .125], [.485, .14], [.5, .148], [.53, .148], [.545, .14], [.55, .128], [.575, .128], [.585, .142], [.6, .15], [.665, .15], [.685, .143], [.695, .128], [.69, .105], [.675, .092], [.66, .088], [.2, .088]];
const BARREL_RINGS = [.515, .632];

function addBarrel(head, M) {
  head.add(new THREE.Mesh(latheX(BARREL_PROFILE, 96), M.bright));
  for (const x of BARREL_RINGS) {
    const t = new THREE.Mesh(new THREE.TorusGeometry(.149, .011, 12, 80), M.gold);
    t.rotation.y = Math.PI / 2;
    t.position.x = x;
    head.add(t);
  }
  const bore = new THREE.Mesh(new THREE.CylinderGeometry(.087, .087, .5, 48, 1, true), M.core.clone());
  bore.material.side = THREE.BackSide;
  bore.material.uniforms = { ...M.core.uniforms, uGain: { value: .9 } };
  bore.rotation.z = Math.PI / 2;
  bore.position.x = .42;
  head.add(bore);
}

export function dragonHead(M) {
  const head = new THREE.Group(), jaw = new THREE.Group();
  // Gold inlay lines: the cheek spiral and the nose line.
  const swirl = spline([[.02, .33, .27], [.1, .1, .3], [-.02, -.02, .32], [-.13, .08, .31], [-.05, .15, .31], [.0, .09, .32]], 40);
  const nose = spline([[.62, .33, .13], [.78, .3, .13], [.92, .33, .1], [1.0, .32, .05]], 20);
  // Skull: inlay lines ride the brow, lip and cheek ridges plus the two curves
  // above; the plate normal fades out on the lip and brow ridges.
  head.add(buildHeadMesh(skullField, [-.36, -.4, 1.2, .58, .42], CELL, M.head,
    [[BROW.map(p => [p[0], p[1] + .02, p[2] + .035, 0]), BROW_INLAY],
     [LIP.map(p => [p[0], p[1] - .01, p[2] + .04, 0]), LIP_INLAY],
     [CHEEK.map(p => [p[0], p[1], p[2] + .05, 0]), CHEEK_INLAY],
     [swirl, SPIRAL_INLAY], [nose, NOSE_INLAY]],
    [LIP, BROW]));
  // The jaw hangs from its hinge: the group sits on the pivot and the mesh is
  // built back in head space inside it.
  jaw.position.set(HINGE_X, HINGE_Y, 0);
  const jawInner = new THREE.Group();
  jawInner.position.set(-HINGE_X, -HINGE_Y, 0);
  jaw.add(jawInner);
  head.add(jaw);
  jawInner.add(buildHeadMesh(jawField, [-.14, -.42, 1.14, .1, .36], CELL, M.head,
    [[JAW_RAIL.map(p => [p[0], p[1] + .005, p[2] + .055, 0]), RAIL_INLAY]], [JAW_RAIL]));
  addHorns(head, jawInner, M);
  addTeeth(head, jawInner, M);
  addEyes(head, M);
  addHinge(head, M);
  addBarrel(head, M);
  return { head, jaw };
}
