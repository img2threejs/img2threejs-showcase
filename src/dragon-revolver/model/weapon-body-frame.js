// Dragon revolver: body frame and hammer.
// The frame is the flat plate the cylinder swings out of: main plate, raised
// side plate, recoil shield, gold strap appliques, screws, ribbed top strap,
// rear sight, trigger and the dragon-tail trigger guard. The hammer pivots on it.
import * as THREE from 'three';
import { addFramePlate, addSidePlate } from './weapon-body-frame-plate.js';
import { addRecoilShield } from './weapon-body-frame-shield.js';
import { addStrapFlames } from './weapon-body-frame-straps.js';
import { addScrews } from './weapon-body-frame-hardware.js';
import { addTopStrapRibs, addRearSight } from './weapon-body-frame-sights.js';
import { addTrigger, addTailGuard, addTailSpade } from './weapon-body-frame-trigger.js';
import { hammer } from './weapon-body-frame-hammer.js';

// Builds the frame group and returns it with the trigger mesh (which slides)
// and the tail guard meshes (which the parts panel selects as one part).
export function frame(M) {
  const g = new THREE.Group();
  addFramePlate(g, M);
  addSidePlate(g, M);
  addRecoilShield(g, M);
  addStrapFlames(g, M);
  addScrews(g, M);
  addTopStrapRibs(g, M);
  addRearSight(g, M);
  const trigger = addTrigger(g, M);
  const tailStart = g.children.length;
  addTailGuard(g, M);
  addTailSpade(g, M);
  return { g, trigger, tail: g.children.slice(tailStart) };
}

export { hammer };
