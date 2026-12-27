// Places the camera for a state: a follow direction in the head's axes, a point on the flank,
// or a target with azimuth, elevation and distance.
import * as THREE from 'three';
import { V, PI, bendP } from './lib/math.js';

// Named follow directions, in the head's own axes.
const FOLLOW = {
  side: [.3, .12, 1],
  three: [.62, .22, .76],
  front: [1, .16, .12],
  top: [.15, 1, .05],
  profile: [0, 0, 1],
};

export function makeSetCamera({ spirit, sword, camera }) {
  return function setCamera(c) {
    let t, pos;
    if (c.follow) {
      // Look at the head from a direction given in the head's own axes.
      const h = spirit.headPivot;
      t = h.localToWorld(
        V(...(c.focus ?? [4.6, -.1, 0])),
      );
      const d = V(...(FOLLOW[c.follow] ?? c.follow))
        .normalize()
        .applyQuaternion(h.getWorldQuaternion(new THREE.Quaternion()));
      pos = t.clone()
        .addScaledVector(d, c.dist);
    } else if (c.body !== undefined) {
      // Close on the flank, u cm behind the head, with the direction in body axes (forward, spine side, flank).
      const s = spirit.at(c.body);
      const S = V().crossVectors(s.T, s.B);
      const d = V().addScaledVector(s.T, c.dir[0])
        .addScaledVector(s.B, c.dir[1])
        .addScaledVector(S, c.dir[2]).normalize();
      t = spirit.group.localToWorld(
        s.P.clone().addScaledVector(d, s.r * .9),
      );
      pos = t.clone().addScaledVector(
        d.transformDirection(spirit.group.matrixWorld), c.dist,
      );
    } else {
      const az = c.az * PI / 180;
      const el = c.el * PI / 180;
      t = c.saya_at
        ? sword.sayaBody.localToWorld(bendP(...c.saya_at))
        : c.at ? sword.rig.localToWorld(bendP(...c.at)) : V(...c.target);
      pos = V(
        Math.sin(az) * Math.cos(el),
        Math.sin(el),
        Math.cos(az) * Math.cos(el),
      ).multiplyScalar(c.dist).add(t);
    }
    camera.position.copy(pos);
    camera.fov = c.fov;
    camera.updateProjectionMatrix();
    camera.lookAt(t);
    if (c.roll) {
      camera.rotateZ(c.roll * PI / 180);
    }
    camera.updateMatrixWorld();
    return t;
  };
}
