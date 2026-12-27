// Kurigata: the horn cord knob, with its gold eyelets, standing over the serpent.
import { V, TAU } from './lib/math.js';
import { rz } from './saya-section.js';
import { tube } from './saya-rope.js';

export function buildKnob(M, g) {
  const zk = rz(17.4) * 1.06 + .34;
  // The knob: a rounded bar of horn, thicker through its middle.
  const horn = [
    V(15.8, -.55, zk - .5), V(16.25, -.55, zk + .3), V(16.9, -.55, zk + .66),
    V(17.9, -.55, zk + .66), V(18.55, -.55, zk + .3), V(19.0, -.55, zk - .5),
  ];
  tube(horn, .34, M.horn, g, { b: .66, m: 24, side: V(0, 1, 0), exp: 3 });
  // Two gold eyelets round the cord.
  for (const s of [16.3, 18.5]) {
    const eyelet = Array.from({ length: 32 }, (_, i) => {
      const a = i / 32 * TAU;
      return V(s, -.55 + Math.cos(a) * .66, zk + .22 + Math.sin(a) * .38);
    });
    tube(eyelet, .08, M.gold, g, { closed: true, side: V(1, 0, 0), n: 80 });
  }
}
