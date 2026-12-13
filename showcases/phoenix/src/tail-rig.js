import * as THREE from 'three';

const ROOT_X = -.18;
const REACH = 1.16;
const ROWS = 25;
const LANES = 9;
const HALF_WIDTH = .36;
const REST_PITCH = -Math.atan(.19);
const AXIS = new THREE.Vector3(-Math.cos(REST_PITCH), Math.sin(REST_PITCH), 0);
const PLUME = /^Plume\d+_/;
// Eight-point integration of the direction field. Integrating tangents rather than translating
// joints up and down keeps the shaft's arc length fixed as its posture changes.
const QUADRATURE = [
  [-.9602898565, .1012285363], [-.7966664774, .2223810345],
  [-.5255324099, .3137066459], [-.1834346425, .3626837834],
  [ .1834346425, .3626837834], [ .5255324099, .3137066459],
  [ .7966664774, .2223810345], [ .9602898565, .1012285363],
];

function direction(u, lane, beat, out) {
  const ease = u * u * (3 - 2 * u);
  // The downstroke drives one sweep per 2 s beat. Delay increases continuously with
  // distance; lateral offsets separate neighbors without a step at a plume boundary.
  const lag = Math.PI * (.06 + .59 * u + .26 * lane * ease * (1 - .68 * u));
  const bow = -.71 * Math.sin(Math.PI * u) + 1.10 * u ** 3;
  const pitch = REST_PITCH + ease * (bow + .52 * Math.sin(beat - lag));
  const yaw = ease * (.43 * Math.sin(beat - lag - 1.08) + .21 * lane) * u;
  const horizontal = Math.cos(pitch);
  return out.set(-horizontal * Math.cos(yaw), Math.sin(pitch), horizontal * Math.sin(yaw));
}

function bend(x, z, beat, out, pivot, center, velocity, spin) {
  const u = THREE.MathUtils.clamp((ROOT_X - x) / REACH, 0, 1);
  if (u === 0) return out.identity();
  const lane = THREE.MathUtils.clamp(z / HALF_WIDTH, -1, 1);
  const half = u * .5;
  center.set(ROOT_X, -.055, z);
  for (const [at, weight] of QUADRATURE) {
    const s = half * (1 + at);
    direction(s, lane, beat, velocity);
    // A modest permanent lengthening away from the stiff attachment, never animated scale.
    center.addScaledVector(velocity, weight * half * REACH / -AXIS.x * (1 + .16 * s));
  }
  direction(u, lane, beat, velocity);
  spin.setFromUnitVectors(AXIS, velocity);
  pivot.set(x, -.055 + (ROOT_X - x) * AXIS.y / -AXIS.x, z).applyQuaternion(spin);
  return out.makeRotationFromQuaternion(spin).setPosition(center.sub(pivot));
}

export function createTailRig(mesh, fly) {
  const original = mesh.skeleton.bones;
  const inverse = mesh.skeleton.boneInverses;
  const rest = inverse.map(matrix => matrix.clone().invert());
  const indices = new Map(original.map((bone, i) => [bone, i]));
  const firstPlume = original.findIndex(bone => PLUME.test(bone.name));
  const firstSample = original.length;
  const trunk = original.findIndex(bone => bone.name === 'Trunk_01');
  const toMesh = mesh.bindMatrix.clone().invert();
  const bones = original.slice(), boneInverses = inverse.slice();
  const samples = [];
  function register(bone, parent, bind) {
    const pivot = new THREE.Vector3().setFromMatrixPosition(bind).applyMatrix4(toMesh);
    const sample = { bone, parent, bind, pivot, world: new THREE.Matrix4() };
    samples.push(sample);
    return sample;
  }
  // Keep the original bone names on the moving shafts for the rig overlay, feather releases,
  // and fire anchors. The dense grid is skin-only and does not add lines to the overlay.
  const guides = new Map();
  for (let i = firstPlume; i < original.length; i++) {
    const bone = original[i];
    const parent = guides.get(bone.parent) ?? { world: rest[indices.get(bone.parent)] };
    guides.set(bone, register(bone, parent, rest[i]));
  }
  const parent = { world: rest[trunk] };
  const point = new THREE.Vector3(), local = new THREE.Matrix4();
  for (let row = 0; row < ROWS; row++) for (let lane = 0; lane < LANES; lane++) {
    const x = ROOT_X - REACH * row / (ROWS - 1);
    const z = HALF_WIDTH * (2 * lane / (LANES - 1) - 1);
    const bone = new THREE.Bone();
    bone.name = `TailSkin${row}_${lane}`;
    point.set(x, -.055 + (ROOT_X - x) * AXIS.y / -AXIS.x, z).applyMatrix4(mesh.bindMatrix);
    const bind = mesh.bindMatrix.clone().setPosition(point);
    local.multiplyMatrices(inverse[trunk], bind).decompose(bone.position, bone.quaternion, bone.scale);
    original[trunk].add(bone);
    bones.push(bone);
    boneInverses.push(bind.clone().invert());
    register(bone, parent, bind);
  }
  mesh.bind(new THREE.Skeleton(bones, boneInverses), mesh.bindMatrix);
  // Use the original sampling grid. All consumers (including pre-sampled falling feathers
  // and embers) see the same tracks; there is no accumulated state to reset on scrubbing.
  const times = fly.tracks[0].times;
  for (const sample of samples) {
    sample.positions = new Float32Array(times.length * 3);
    sample.rotations = new Float32Array(times.length * 4);
  }
  const field = new THREE.Matrix4(), rotation = new THREE.Quaternion(), spin = new THREE.Quaternion();
  const center = new THREE.Vector3(), velocity = new THREE.Vector3(), scale = new THREE.Vector3();
  for (let frame = 0; frame < times.length; frame++) {
    const beat = Math.PI * (times[frame] % 2 - .62);
    for (const sample of samples) {
      bend(sample.pivot.x, sample.pivot.z, beat, field, point, center, velocity, spin);
      sample.world.copy(mesh.bindMatrix).multiply(field).multiply(toMesh).multiply(sample.bind);
      local.copy(sample.parent.world).invert().multiply(sample.world).decompose(point, rotation, scale);
      point.toArray(sample.positions, frame * 3);
      rotation.toArray(sample.rotations, frame * 4);
    }
  }
  const tracks = fly.tracks.filter(track => !PLUME.test(track.name));
  for (const { bone, positions, rotations } of samples) {
    tracks.push(new THREE.VectorKeyframeTrack(`${bone.name}.position`, times, positions));
    tracks.push(new THREE.QuaternionKeyframeTrack(`${bone.name}.quaternion`, times, rotations));
  }

  function bindSample(x, z, indices, weights, vertex, joints, factors, offset) {
    if (x >= ROOT_X) return false;
    // Preserve the transferred body/wing handover. The deformation is stiff there, and
    // the original plume joints already carry the same field as the denser grid.
    for (let i = 0; i < 4; i++) {
      if (weights.getComponent(vertex, i) > 0 && indices.getComponent(vertex, i) < firstPlume) return false;
    }
    const v = THREE.MathUtils.clamp((ROOT_X - x) / REACH, 0, 1) * (ROWS - 1);
    const u = THREE.MathUtils.clamp((z + HALF_WIDTH) / (2 * HALF_WIDTH), 0, 1) * (LANES - 1);
    const row = Math.min(Math.floor(v), ROWS - 2), lane = Math.min(Math.floor(u), LANES - 2);
    const a = v - row, b = u - lane, i = firstSample + row * LANES + lane;
    joints[offset] = i; joints[offset + 1] = i + 1;
    joints[offset + 2] = i + LANES; joints[offset + 3] = i + LANES + 1;
    factors[offset] = (1 - a) * (1 - b); factors[offset + 1] = (1 - a) * b;
    factors[offset + 2] = a * (1 - b); factors[offset + 3] = a * b;
    return true;
  }

  function bindGeometry(geometry) {
    const { position, skinIndex, skinWeight } = geometry.attributes;
    const joints = new Uint16Array(skinIndex.array);
    for (let i = 0; i < position.count; i++) {
      bindSample(position.getX(i), position.getZ(i), skinIndex, skinWeight, i, joints, skinWeight.array, i * 4);
    }
    geometry.setAttribute('skinIndex', new THREE.BufferAttribute(joints, 4));
    skinWeight.needsUpdate = true;
  }

  return { clip: new THREE.AnimationClip(fly.name, fly.duration, tracks), bindSample, bindGeometry };
}
