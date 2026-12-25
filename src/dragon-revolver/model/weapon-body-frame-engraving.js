// Engraved metal for the flat side plates. A gold mask and a height field are
// baked into one texture set, then mapped by world x,y onto the extruded caps.
import * as THREE from 'three';
import { bake, scroll } from './weapon-tex.js';
import { rng } from './weapon-geo.js';

const GROUND_SEED = 11;          // every plate re-rolls the same punched ground
const PUNCH_DOTS_PER_AREA = 95;  // stipple density: one dot per 95 px^2
const PUNCH_RADIUS_MIN = 1.4;    // stipple dot radius range, px
const PUNCH_RADIUS_SPAN = 1.6;
const BEVEL = { groove: .017, crest: .013, edge: .004, lift: .001 }; // border stroke offsets
const STEEL_GROUND = { base: [112, 115, 127], rough: .3 };
const GOLD_GROUND = { base: [255, 192, 96], rough: .24, brush: .2, cloudAmp: .25, scratch: .5 };

// Rounded rectangle hole path (the window through the frame).
export function roundedRectHole(x0, y0, x1, y1, r) {
  const p = new THREE.Path();
  p.moveTo(x0 + r, y0); p.lineTo(x1 - r, y0); p.quadraticCurveTo(x1, y0, x1, y0 + r);
  p.lineTo(x1, y1 - r); p.quadraticCurveTo(x1, y1, x1 - r, y1);
  p.lineTo(x0 + r, y1); p.quadraticCurveTo(x0, y1, x0, y1 - r);
  p.lineTo(x0, y0 + r); p.quadraticCurveTo(x0, y0, x0 + r, y0);
  return p;
}

// Engraved material for flat XY parts (extrude caps use world x,y as uv).
// seeds: [x, y, heading, length, curl, line width, child depth].
export function engravedPlate(shape, seeds, { x0, y0, x1, y1, px = 1500, inset = .035, goldBase = false }) {
  const W = Math.round((x1 - x0) * px), H = Math.round((y1 - y0) * px);
  const toPx = p => [(p[0] - x0) * px, (y1 - p[1]) * px];
  const R = rng(GROUND_SEED);
  const path = () => {
    const q = new Path2D();
    for (const c of [shape, ...shape.holes]) {
      c.getPoints(24).forEach((p, i) => i ? q.lineTo(...toPx([p.x, p.y])) : q.moveTo(...toPx([p.x, p.y])));
      q.closePath();
    }
    return q;
  };
  const maps = bake(W, H, (G, h) => {
    const q = path();
    for (const c of [G, h]) { c.save(); c.clip(q, 'evenodd'); }
    // punched stipple ground
    h.fillStyle = '#747474';
    for (let i = 0; i < W * H / PUNCH_DOTS_PER_AREA; i++) { h.beginPath(); h.arc(R() * W, R() * H, PUNCH_RADIUS_MIN + R() * PUNCH_RADIUS_SPAN, 0, 7); h.fill(); }
    // acanthus scrolls, seeded per plate
    for (const s of seeds) scroll(G, h, R, ...toPx(s), -s[2], s[3] * px * 1.45, -s[4], s[5] * px * 1.6, s[6] ?? 2);
    // border bevel: dark groove, bright crest, dark groove, soft edge
    const stroke = (c, col, w) => { c.strokeStyle = col; c.lineWidth = w * px * 2; c.stroke(q); };
    stroke(h, '#303030', inset + BEVEL.groove); stroke(h, '#d0d0d0', inset + BEVEL.crest);
    stroke(h, '#303030', inset); stroke(h, '#808080', inset - BEVEL.edge);
    stroke(G, '#fff', inset + BEVEL.crest); stroke(G, '#000', inset - BEVEL.lift);
    for (const c of [G, h]) c.restore();
    if (goldBase) { G.fillStyle = '#000'; G.fillRect(0, 0, W, H); }
  }, goldBase ? GOLD_GROUND : STEEL_GROUND);
  for (const t of Object.values(maps)) { t.repeat.set(1 / (x1 - x0), 1 / (y1 - y0)); t.offset.set(-x0 / (x1 - x0), -y0 / (y1 - y0)); }
  return new THREE.MeshPhysicalMaterial({ ...maps, metalness: 1, clearcoat: .3, clearcoatRoughness: .2 });
}
