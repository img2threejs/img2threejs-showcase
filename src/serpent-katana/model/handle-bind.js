// The wrap's end bindings and the bamboo peg that locks the handle.
import * as THREE from 'three';
import { lerp, TAU, PI, bend } from './lib/math.js';
import { surf, mesh } from './lib/geo.js';
import { onHandle, hz } from './fittings.js';
import { WRAP, PITCH, crossingS } from './handle-plan.js';

// Three silk rings at each end of the wrap, where the ribbon stops.
export function endBindings(parent, mats) {
  const ends = [
    [WRAP.s1 - .12, WRAP.s1 + .14],
    [WRAP.s0 - .1, WRAP.s0 + .16],
  ];
  for (const [s0, s1] of ends) {
    for (let i = 0; i < 3; i++) {
      const s = lerp(s0, s1, i / 3 + .1);
      const g = surf(12, 128, (v, w) => {
        const a = w * TAU;
        const o = onHandle(s, a, .2);
        const nrm = onHandle(s, a, .3).sub(o).normalize();
        const phi = v * TAU;
        const p = o.addScaledVector(nrm, Math.sin(phi) * .048);
        p.x += Math.cos(phi) * .048;
        return [p.x, p.y, p.z];
      }, {
        closed: true,
        attr: (v, w) => [(Math.cos(v * TAU) + 1) / 2, w * 9.6, 0, 1],
        flip: true,
      });
      mesh(bend(g), mats.silk, parent);
    }
  }
}

// Mekugi: the bamboo peg sits in the first diamond, its cut end showing the grain.
export function bambooPeg(parent, mats) {
  const s = crossingS(0) - PITCH / 2;
  const peg = (r0, r1, h, z, m) => {
    const g = new THREE.CylinderGeometry(r0, r1, h, 48, 1);
    g.rotateX(PI / 2);
    g.translate(s, 0, hz(s) + z);
    mesh(bend(g), m, parent);
  };
  peg(.27, .3, .2, .1, mats.bamboo);
  const end = new THREE.SphereGeometry(.27, 40, 10, 0, TAU, 0, .7);
  end.rotateX(PI / 2);
  end.scale(1, 1, .42);
  end.translate(s, 0, hz(s) + .2 - .27 * .42 * Math.cos(.7));
  mesh(bend(end), mats.bambooEnd, parent);
  const ring = new THREE.TorusGeometry(.32, .055, 12, 48);
  ring.translate(s, 0, hz(s) + .1);
  mesh(bend(ring), mats.gold, parent);
}
