// Tsuka: the handle, its ray skin and silk wrap, the end bindings, menuki and the bamboo peg.
import { bend } from './lib/math.js';
import { mesh } from './lib/geo.js';
import { hn, hz, loftS, buildMenuki } from './fittings.js';
import { WRAP, PITCH, crossingS, MENUKI } from './handle-plan.js';
import { nodules } from './handle-nodules.js';
import { wrapPasses } from './handle-wrap.js';
import { endBindings, bambooPeg } from './handle-bind.js';

export { WRAP, PITCH, crossingS };

export function buildHandle(parent, mats) {
  // The lacquered ray skin, then the nodules scattered over it.
  mesh(bend(loftS(-24.7, -2.35, s => hn(s), s => hz(s), { n: 160 })), mats.rayskin, parent);
  nodules(mats, parent);
  // The silk wrap, bay by bay, then the bindings at its two ends.
  wrapPasses(parent, mats);
  endBindings(parent, mats);
  // The serpent menuki under the wrap, and the bamboo peg through the first diamond.
  buildMenuki(parent, mats, MENUKI);
  bambooPeg(parent, mats);
}
