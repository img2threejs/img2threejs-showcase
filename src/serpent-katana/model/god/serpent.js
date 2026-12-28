// The living serpent god. A spine texture drives everything on the GPU: the skin, thousands of separate
// keeled scales, belly plates and dorsal spines. The head is the sculpt from head.js. The path and the
// timing are the approved ones: a point u cm behind the head is exactly where the head has been.
import * as THREE from 'three';
import { godMats, NS } from './mats.js';
import { buildHead } from './head.js';
import { HEAD_SCALE, BODY_LEN, radius, hoodAt, sect } from './serpent-form.js';
import { growBody } from './serpent-skin.js';
import { createSpineDrive } from './serpent-pose.js';

export { BODY_LEN, radius, HEAD_SCALE, hoodAt, sect };
export { EYE } from './sculpt.js';

export function createSerpent({
  maxU = BODY_LEN, seed = 77, detail = 74,
} = {}) {
  // One texture, four rows per sample: position + visibility, tangent + radius,
  // back + hood, curvature + rattle.
  const uni = {
    uSp: { value: null }, uRage: { value: 1 }, uForm: { value: 1 }, uThroat: { value: 0 },
    uEye: { value: 1 }, uSlit: { value: .5 }, uFang: { value: 0 }, uGape: { value: 0 },
    uGiant: { value: new THREE.Vector4(0, 1, 1, 1) },
  };
  const data = new Float32Array(NS * 4 * 4);
  const tex = new THREE.DataTexture(data, NS, 4, THREE.RGBAFormat, THREE.FloatType);
  tex.needsUpdate = true; uni.uSp.value = tex;
  const M = godMats(uni), group = new THREE.Group();
  const { SPINES, trimHidden } = growBody(group, M, maxU, seed, detail);

  const head = buildHead(M), headPivot = new THREE.Group();
  // The tongue replaces its geometry as it moves; retain the authored counts for Specs.
  head.group.traverse(o => {
    if (o.isMesh && o.material === M.tongue) {
      const { index, attributes } = o.geometry;
      o.userData.authoredTriangles = (index?.count ?? attributes.position.count) / 3;
    }
  });
  head.group.scale.setScalar(HEAD_SCALE);
  headPivot.add(head.group); group.add(headPivot);
  const drive = createSpineDrive({ head, headPivot, uni, data, tex });

  return {
    group, head, headPivot, uni, M, SPINES,
    bodyLength: BODY_LEN, radius: u => radius(u),
    // state: {path, head, time, look, lookK, gape, fang, tongue, coil, coilLen, wave, wavePhase,
    //         in0, out1, flare (hood), throat, eyeGlow, slit, mark, rage, rattle, swell, lash, pitch}
    update(state) {
      drive.update(state);
      trimHidden(data);
    },
    light: drive.light, eyeWorld: drive.eyeWorld, fangWorld: drive.fangWorld,
    spine: drive.spine, at: drive.at, vis: drive.vis, headInfo: drive.headInfo,
    get state() { return drive.state; },
  };
}
