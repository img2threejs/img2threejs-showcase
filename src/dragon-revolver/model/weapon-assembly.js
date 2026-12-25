// Weapon assembly: every part in weapon space, plus the exported update.
import * as THREE from 'three';
import { V } from './weapon-geo.js';
import { materials } from './weapon-mat.js';
import { dragonHead } from './weapon-head.js';
import { frame, cylinder, grip, hammer, AX, BORE, X1 } from './weapon-body.js';
import { buildNeck, neck } from './weapon-neck.js';
import { buildCrane } from './weapon-crane.js';
import { createTimeline } from './weapon-timeline.js';

const HEAD_X = 1.28; // head space origin in weapon space
const WORLD_X = -.18, WORLD_Y = .1, WORLD_Z = 0; // weapon space -> world

export function createWeapon() {
  const group = new THREE.Group();
  const M = materials();
  const F = frame(M), G = grip(M), C = cylinder(M), H = hammer(M), D = dragonHead(M), N = buildNeck(M);
  D.head.position.set(HEAD_X, BORE, 0);
  group.add(F.g, G, H, D.head, N.group);
  const crane = buildCrane(M, C, AX);
  group.add(crane);
  group.position.set(WORLD_X, WORLD_Y, WORLD_Z);
  const timeline = createTimeline({ hammer: H, frameParts: F, crane, cylinderParts: C, head: D, neckPose: N.pose });
  const anchors = {
    mouth: V(HEAD_X + .68, BORE, 0), // breath leaves the mouth here
    gap: V(X1 + .03, AX, 0),         // fire leaks at the cylinder gap
    neck: V(.9, .4, 0),              // flames climb off the neck here
  };
  // Named parts for the study's parts panel. A nested part (jaw in head) wins over its parent.
  const parts = {
    head: [D.head], jaw: [D.jaw], neck: [N.group], frame: [F.g], cylinder: [C.g], cartridges: C.cart,
    crane: [crane], hammer: [H], trigger: [F.trigger], tail: F.tail, grip: [G],
  };
  return { group, anchors, neck, parts, update: timeline };
}
