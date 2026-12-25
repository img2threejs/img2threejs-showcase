// The drum's engraved wrap: one 4096 x 1240 canvas, painted once and baked into
// colour, roughness and normal maps. Gold scrolls and a centre stem on each land,
// a gold line tracing every flute, and four gold bands around the drum.
import * as THREE from 'three';
import { bake, inlay, scroll } from './weapon-tex.js';
import { rng } from './weapon-geo.js';
import { CR } from './weapon-body.js';
import { PI } from './weapon-body-cylinder-helpers.js';
import { FLUTE_END, FLUTE_WIDTH } from './weapon-body-cylinder-form.js';

export const SKIN_WIDTH = 4096, SKIN_HEIGHT = 1240;

// One land between two flutes: the flute outline, two mirrored scrolls, and the
// centre inlay that runs down the middle.
function paintLand(G, h, R, k, W, sx, Y) {
  const cx = (k + .5) * W / 6, land = k * W / 6;
  for (const [c, col, w] of [[h, '#303030', 26], [h, '#d0d0d0', 18], [G, '#fff', 18]]) {
    c.strokeStyle = col; c.lineWidth = w; const r = (FLUTE_WIDTH + .016) * sx;
    c.beginPath(); c.moveTo(cx - r, -20); c.lineTo(cx - r, Y(FLUTE_END)); c.arc(cx, Y(FLUTE_END), r, PI, 0, true); c.lineTo(cx + r, -20); c.stroke();
  }
  for (const s of [1, -1]) {
    scroll(G, h, R, land, Y(.36), -PI / 2 + s * .35, 560, s * 1.5, 15, 1);
    scroll(G, h, R, land, Y(.27), -PI / 2 + s * 1.35, 430, s * -1.25, 13, 1);
  }
  inlay(G, h, [[land, Y(.29)], [land, Y(.40)], [land, Y(.55)], [land, Y(.72)]], t => 12 * (1.2 - t));
}

// Four gold bands around the drum, each a dark groove with a bright centre.
function paintBands(G, h, W, Y) {
  for (const [x, bandWidth] of [[.045, 14], [.065, 6], [.185, 6], [.205, 14]]) for (const [c, col, pad] of [[h, '#303030', 8], [h, '#d0d0d0', 0], [G, '#fff', 0]]) { c.fillStyle = col; c.fillRect(0, Y(x) - bandWidth / 2 - pad / 2, W, bandWidth + pad); }
}

// The draw callback. R is threaded through so the scroll children keep the same
// order every build.
export function paintDrum(G, h, R, L) {
  const W = SKIN_WIDTH, Y = x => SKIN_HEIGHT - x / L * SKIN_HEIGHT, sx = W / (2 * PI * CR);
  for (let k = -1; k < 7; k++) paintLand(G, h, R, k, W, sx, Y);
  paintBands(G, h, W, Y);
}

// Bake the wrap and wrap it on a physical metal material.
export function drumSkin(L) {
  const R = rng(5);
  const maps = bake(SKIN_WIDTH, SKIN_HEIGHT, (G, h) => paintDrum(G, h, R, L), { base: [104, 107, 118], rough: .31, brush: .9, bump: 4 });
  return new THREE.MeshPhysicalMaterial({ ...maps, metalness: 1, clearcoat: .4, clearcoatRoughness: .12 });
}
