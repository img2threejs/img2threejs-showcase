// The drum: engraved body, two end faces with real chamber holes, six ember
// cartridges, the rear star and the two hubs. Returns the group and the six
// cartridge groups, which the mechanism slides out along -X.
import * as THREE from 'three';
import { surf, extrude, latheX, poly, smoothShape, merge } from './weapon-geo.js';
import { X0, X1 } from './weapon-body.js';
import { PI, mesh, flipWinding } from './weapon-body-cylinder-helpers.js';
import { drumRadius, CHAMBER_RADIUS, CHAMBER_RING } from './weapon-body-cylinder-form.js';
import { drumSkin } from './weapon-body-cylinder-skin.js';

// One closed surface, 720 cells around by 220 along, with the flutes and notches
// pushed into the radius.
function addBody(g, L) {
  const mat = drumSkin(L);
  g.add(mesh(surf(720, 220, (u, v) => {
    const x = v * L, th = u * PI * 2, r = drumRadius(th, x);
    return [X0 + x, Math.cos(th) * r, Math.sin(th) * r];
  }, { closed: true, flip: false }), mat));
}

// Bright steel end faces, each with six real chamber holes. The outline follows
// the flutes, so each plate is a six-lobed disc.
function addEndFaces(g, M, L) {
  const holes = r => Array.from({ length: 6 }, (_, i) => {
    const p = new THREE.Path(), a = i * PI / 3;
    p.absarc(Math.sin(a) * CHAMBER_RING, Math.cos(a) * CHAMBER_RING, r, 0, PI * 2, true);
    return p;
  });
  for (const [x, e] of [[X1, L], [X0, 0]]) {
    const o = [];
    for (let i = 0; i < 360; i++) { const th = i / 360 * PI * 2, r = drumRadius(th, e === 0 ? .0 : L) + .0005; o.push([Math.sin(th) * r, Math.cos(th) * r]); }
    const f = extrude(poly(o, holes(CHAMBER_RADIUS)), .03, .004, 2, 48);
    f.rotateY(e ? PI / 2 : -PI / 2);
    if (e) f.scale(1, 1, -1), flipWinding(f);
    f.translate(x + (e ? -.0135 : .0135), 0, 0);
    g.add(mesh(f, M.bright));
  }
}

// Six chambers: a glowing inner wall, a gold rim at the front, and an ember
// cartridge (glass body, gold cage, gold base, primer dot) on each axis.
function addChambers(g, M, L) {
  const inner = M.core.clone(); inner.side = THREE.BackSide; inner.uniforms = { ...M.core.uniforms, uGain: { value: .55 } };
  const cart = [];
  const rimG = new THREE.TorusGeometry(CHAMBER_RADIUS + .006, .009, 10, 48);
  const glass = latheX([[-.02, .06], [.03, .074], [.40, .074], [.5, .055], [.58, .02], [.60, .001]], 40);
  const base = latheX([[-.055, .001], [-.055, .030], [-.048, .034], [-.05, .05], [-.055, .088], [-.05, .096], [-.036, .1], [-.026, .096], [-.022, .08], [.0, .078], [.03, .08], [.045, .076], [.045, .05]], 56);
  // The cage: four rings and six lengthwise bars.
  const cage = [];
  for (const x of [.13, .22, .31, .40]) { const t = new THREE.TorusGeometry(.075, .0075, 10, 40); t.rotateY(PI / 2); t.translate(x, 0, 0); cage.push(t); }
  for (let i = 0; i < 6; i++) { const a = i * PI / 3; const b = new THREE.CylinderGeometry(.006, .006, .4, 8); b.rotateZ(PI / 2); b.translate(.2, Math.cos(a) * .076, Math.sin(a) * .076); cage.push(b); }
  const cg = merge(cage);
  for (let i = 0; i < 6; i++) {
    const a = i * PI / 3, y = Math.cos(a) * CHAMBER_RING, z = Math.sin(a) * CHAMBER_RING;
    const wall = mesh(new THREE.CylinderGeometry(CHAMBER_RADIUS, CHAMBER_RADIUS, L - .02, 48, 1, true), inner);
    wall.rotation.z = PI / 2; wall.position.set((X0 + X1) / 2, y, z); g.add(wall);
    const rim = mesh(rimG, M.gold); rim.rotation.y = PI / 2; rim.position.set(X1 + .001, y, z); g.add(rim);
    const c = new THREE.Group();
    c.add(mesh(glass, M.ember), mesh(cg, M.gold), mesh(base, M.gold));
    const primer = mesh(new THREE.SphereGeometry(.027, 20, 14), M.ember);
    primer.position.x = -.05; primer.scale.x = .4; c.add(primer);
    c.position.set(X0 + .02, y, z); c.userData.x = X0 + .02; g.add(c); cart.push(c);
  }
  return cart;
}

// Gold six-pointed star on the rear hub.
function addStar(g, M) {
  const star = [];
  for (let i = 0; i < 12; i++) { const a = i * PI / 6, r = i % 2 ? .175 : .085; star.push([Math.sin(a) * r, Math.cos(a) * r]); }
  const st = extrude(smoothShape(star, 6), .03, .008);
  st.rotateY(PI / 2); st.translate(X0 - .012, 0, 0); g.add(mesh(st, M.gold));
}

// Rear hub (bright steel) and front hub (gold).
function addHubs(g, M) {
  g.add(
    mesh(latheX([[X0 - .05, .001], [X0 - .05, .03], [X0 - .035, .042], [X0, .045]], 40), M.bright),
    mesh(latheX([[X1, .09], [X1 + .015, .085], [X1 + .02, .05], [X1 + .02, .001]], 48), M.gold)
  );
}

export function buildCylinder(M) {
  const g = new THREE.Group(), L = X1 - X0;
  addBody(g, L);
  addEndFaces(g, M, L);
  const cart = addChambers(g, M, L);
  addStar(g, M);
  addHubs(g, M);
  return { g, cart };
}
