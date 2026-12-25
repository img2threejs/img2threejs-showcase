// Skull and lower-jaw signed distance fields, plus the surface-nets wrapper
// that turns one into a mesh carrying the head shader's inlay/plate mask.
// Head space: +X forward, bore axis on y = 0, mirrored about z = 0.
import * as THREE from 'three';
import { ss, sdfMesh } from './weapon-geo.js';
import { ellipsoid, capsule, polyline, blendIn, blendOut } from './weapon-head-field.js';

const { min, abs, sin } = Math;

// Ridge paths as [x, y, z, radius] control points. The SDF mirrors them in z.
export const LIP = [[.12, .10, .245, .045], [.36, .115, .225, .042], [.62, .15, .19, .04], [.86, .125, .15, .043], [1.03, .10, .085, .045], [1.09, .085, 0, .05]];
export const BROW = [[.70, .335, .085, .03], [.52, .375, .165, .045], [.34, .45, .225, .058], [.12, .475, .245, .05], [-.04, .47, .245, .03]];
export const CHEEK = [[.60, .215, .165, .03], [.40, .185, .225, .05], [.16, .20, .275, .06], [-.04, .27, .29, .04]];
export const JAW_RAIL = [[-.02, -.06, .235, .07], [.22, -.13, .225, .065], [.55, -.185, .185, .052], [.84, -.17, .125, .05], [1.0, -.15, .05, .055], [1.02, -.15, 0, .055]];

// Snarl wrinkles: 6 mm waves on the upper snout sides only, x .55..1, y above .16.
function snarlWrinkle(x, y) {
  return .006 * sin(x * 60 + y * 30) * ss(.55, .7, x) * ss(.98, .86, x) * ss(.33, .27, y) * ss(.16, .2, y);
}

// The lip cut: everything under y = .02 is shaved away for x > .22, and .08
// deeper at the beak so the hook survives. The first test is the soft cut's
// own activation test, so the cut switches on exactly where it always did.
function cutBelowLip(d, x, y) {
  const lip = -min(y - .02, 9);
  return blendOut(d, lip, 1e-3) > d && x > .22 ? blendOut(d, .035 - y + ss(1.0, 1.1, x) * -.08, .03) : d;
}

// Skull: cranium, neck root, snout, face ridges, beak, jaw muscle, nose studs
// and horn boss, then the eye / nostril / mouth cuts and the lip cut.
export function skullField(x, y, z) {
  let d = ellipsoid(x, y, z, .12, .2, 0, .36, .27, .255);                                     // cranium
  d = blendIn(d, ellipsoid(x, y, z, -.08, 0, 0, .24, .34, .29), .12);                          // neck root
  d = blendIn(d, capsule(x, y, z * .86, [.3, .27, 0, .185], [.98, .215, 0, .118]), .1);        // snout, wider than tall
  d = blendIn(d, ellipsoid(x, y, z, 1.0, .235, .075, .11, .075, .068), .05);                   // nostril bulge
  d = blendIn(d, polyline(x, y, z, CHEEK), .05);                                               // cheekbone
  d = blendIn(d, polyline(x, y, z, LIP), .035);                                                // upper lip
  d = blendIn(d, polyline(x, y, z, BROW), .028);                                               // brow ridge
  d = blendIn(d, capsule(x, y, z, [1.085, .15, 0, .07], [1.135, .03, 0, .022]), .05);          // beak hook
  d = blendIn(d, ellipsoid(x, y, z, .04, -.02, .25, .16, .16, .075), .06);                     // jaw muscle
  for (let i = 0; i < 6; i++) d = blendIn(d, ellipsoid(x, y, z, .42 + i * .095, .452 - i * .021, 0, .05, .036 - i * .002, .03), .02); // nasal studs
  d = blendIn(d, ellipsoid(x, y, z, .09, .43, .15, .1, .08, .08), .04);                        // horn boss
  d += snarlWrinkle(x, y);
  d = blendOut(d, -ellipsoid(x, y, z, .455, .29, .235, .105, .062, .075), .025);               // eye socket
  d = blendOut(d, -ellipsoid(x, y, z, 1.075, .262, .105, .042, .024, .045), .015);             // nostril
  d = blendOut(d, -capsule(x, y, z, [.05, -.02, 0, .165], [1.3, -.03, 0, .115]), .03);         // mouth roof
  return cutBelowLip(d, x, y);
}

// Lower jaw: two rails meeting at the chin, floor, chin, rear muscle and chin
// keel, then the hollow under the mouth.
export function jawField(x, y, z) {
  let d = polyline(x, y, z, JAW_RAIL);
  d = blendIn(d, ellipsoid(x, y, z, .5, -.235, 0, .5, .05, .17), .06);                         // floor
  d = blendIn(d, ellipsoid(x, y, z, 1.0, -.2, 0, .085, .07, .075), .05);                       // chin
  d = blendIn(d, ellipsoid(x, y, z, .3, -.2, .19, .2, .07, .06), .05);                         // rear muscle
  d = blendIn(d, capsule(x, y, z, [.95, -.23, 0, .04], [.86, -.33, 0, .012]), .04);            // chin keel
  return blendOut(d, -capsule(x, y, z, [.0, -.02, 0, .155], [.95, -.09, 0, .085]), .03);       // hollow
}

// Surface-nets mesh from a z-symmetric SDF. The aMask attribute feeds the head
// shader: x fades the plate normal towards the beak, y is the distance to the
// nearest gold inlay line minus its line width (the shader thresholds it with
// fwidth for a one-pixel crisp edge).
export function buildHeadMesh(field, box, cell, material, inlayLines, softLines) {
  const g = sdfMesh(field, box, cell), p = g.attributes.position, A = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = abs(p.getZ(i));
    let line = 9;
    for (const [pts, w] of inlayLines) line = min(line, polyline(x, y, z, pts) - w);
    let fade = 1;
    for (const pts of softLines) fade = min(fade, ss(.0, .03, polyline(x, y, z, pts) - .012));
    A[i * 2] = fade * ss(1.12, .98, x);
    A[i * 2 + 1] = line;
  }
  g.setAttribute('aMask', new THREE.BufferAttribute(A, 2));
  return new THREE.Mesh(g, material);
}
