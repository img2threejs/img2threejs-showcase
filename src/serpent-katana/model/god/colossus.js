// The god itself, nearly five times the size: the same living creature on a rising neck, hood spread wide,
// lit only by its edges and its eyes, with most of it left to the mist.
import * as THREE from 'three';
import { V, lerp, PI } from '../lib/math.js';
import { createSerpent, HEAD_SCALE } from './serpent.js';
import { makePath } from '../spirit/path.js';

const SCALE = 6.1, UPTO = 66;
// Local axes: +x towards the viewer. The neck climbs out of the dark and arches,
// and the head hangs forward. It stands upright close behind the head,
// so the spread hood faces the viewer.
const NECK = [
  [-13, -78, 3], [-11, -60, 2], [-7, -43, -1], [-3, -29, -1.5],
  [-.5, -17, -.5], [2.2, -7, 0], [7.5, -1.2, 0], [14.5, 0, 0],
];

export function createColossus(rig) {
  const c = createSerpent({
    maxU: UPTO, seed: 5, detail: 66,
  });
  c.group.traverse(o => {
    o.castShadow = false; o.receiveShadow = false;
  });
  const path = makePath(NECK, { amp: () => 0 });
  c.group.rotation.y = -PI / 2;
  c.group.visible = false;
  rig.add(c.group);
  const state = {
    path, head: path.len, flare: 2, sway: 0, lookK: 1,
  };
  return {
    serpent: c,
    // g: {k light 0..1, rise 0..1, x, y, eyes 0..1, gape, yaw, fade, show}
    update(g, t) {
      const on = !!g && (g.k > .003 || g.show > 0);
      c.group.visible = on;
      if (!on) return null;
      const breath = Math.sin(t * 1.15);
      const rise = g.rise ?? 1;
      c.group.scale.setScalar(SCALE / HEAD_SCALE * (.9 + .1 * rise));
      const x = g.x ?? 34;
      const y = lerp(-58, g.y ?? 25, rise) + breath * .8;
      c.group.position.set(x, y, -96);
      c.group.rotation.y = -PI / 2 + (g.yaw ?? 0)
        + .05 * Math.sin(t * .5);
      c.update({
        ...state, time: t,
        look: V(1, -.36 - .05 * breath, .05 * Math.sin(t * .6)).normalize(),
        flare: 1.86 + .1 * breath,
        gape: g.gape ?? .012 + .012 * breath,
        throat: .25 * g.k, rage: .6 + .4 * breath, mark: g.k * .8,
        eyeGlow: (g.eyes ?? g.k) * 7, slit: .75, rattle: .3,
      });
      // x carries the height of the head: the fade below the jaw is measured from it.
      c.uni.uGiant.value.set(
        1000 + c.group.position.y, .05,
        1.15 * g.k, g.fade ?? Math.min(1, g.k * 1.6),
      );
      c.group.updateMatrixWorld(true);
      return {
        eyes: [0, 1].map(i => c.eyeWorld(i)),
        head: c.headPivot.localToWorld(V(5, 0, 0)),
        size: SCALE,
      };
    },
  };
}
