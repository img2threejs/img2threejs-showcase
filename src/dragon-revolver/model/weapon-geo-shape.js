// 2D outlines turned into solid parts: extrusion, lathing, splined profiles and screws.
import * as THREE from 'three';
import { UnmergedExtrudeGeometry } from '../../extrude-r169.ts';
import { V, merge } from './weapon-geo-math.js';

// Extrude a Shape symmetrically about z=0, pulling the bevel inwards so the outline stays true.
export function extrude(shape, depth, bevel = .015, seg = 3, curveSegments = 24) {
  const g = new UnmergedExtrudeGeometry(shape, {
    depth: depth - 2 * bevel,
    bevelEnabled: true, bevelSize: bevel, bevelOffset: -bevel, bevelThickness: bevel,
    bevelSegments: seg, curveSegments,
  });
  g.translate(0, 0, -depth / 2 + bevel);
  return g;
}

// Lathe around the X axis: pts = [[x, radius], ...].
export function latheX(pts, seg = 96) {
  const g = new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(Math.max(p[1], 1e-4), p[0])), seg);
  g.rotateZ(-Math.PI / 2);
  return g;
}

// A Shape from [x, y] points, with optional holes.
export function poly(pts, holes = []) {
  const s = new THREE.Shape(pts.map(p => new THREE.Vector2(...p)));
  s.holes = holes;
  return s;
}

// Closed centripetal spline through the points; [x, y, 1] marks a corner to keep sharp.
export function smoothShape(pts, div = 12) {
  const out = [], n = pts.length;
  let i0 = Math.max(0, pts.findIndex(p => p[2]));
  const run = [];
  const flush = () => {
    if (run.length < 2) return;
    const c = new THREE.CatmullRomCurve3(run.map(p => V(p[0], p[1])), false, 'centripetal');
    c.getPoints((run.length - 1) * div).slice(0, -1).forEach(p => out.push([p.x, p.y]));
  };
  for (let i = 0; i <= n; i++) {
    const p = pts[(i0 + i) % n];
    run.push(p);
    if (i && p[2] || i === n) { flush(); run.length = 0; run.push(p); }
  }
  return poly(out);
}

// Slotted screw head facing +Z: two mirrored discs with a slot, a barrel, and a thin ring.
export function screwGeo(r = .035, h = .02) {
  const parts = [], w = r * .15;
  for (const s of [1, -1]) {
    const sh = new THREE.Shape(), a = Math.asin(w / r);
    sh.absarc(0, 0, r, a, Math.PI - a, false);
    sh.closePath();
    const g = extrude(sh, h, r * .13, 3, 24);
    g.translate(0, 0, h / 2);
    if (s < 0) g.rotateZ(Math.PI);
    parts.push(g);
  }
  const d = new THREE.CylinderGeometry(r * .97, r * 1.0, h * .5, 32);
  d.rotateX(Math.PI / 2);
  d.translate(0, 0, h * .15);
  parts.push(d);
  parts.push(new THREE.TorusGeometry(r * 1.12, r * .11, 10, 40));
  return merge(parts);
}
