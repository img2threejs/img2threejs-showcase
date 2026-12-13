import * as THREE from 'three';
import { FEATHER_LOOP, featherPhase, shedDriftTime, shedDrop } from './motion.js';

export const SHED_JOINTS = 9;
const IMPACT_Y = -3.5;
const { clamp, smoothstep } = THREE.MathUtils;

function impactAge(y, speed) {
  let lo = 0, hi = FEATHER_LOOP;
  while (y + shedDrop(speed, hi) > IMPACT_Y) hi *= 2;
  while (hi - lo > 1e-5) {
    const middle = (lo + hi) / 2;
    if (y + shedDrop(speed, middle) > IMPACT_Y) lo = middle;
    else hi = middle;
  }
  return hi;
}

export function flightTimeline(events) {
  const impacts = events.map(({ origin, velocity }) => impactAge(origin.y, velocity.y));
  const generations = Math.ceil(Math.max(...impacts) / FEATHER_LOOP);
  function visit(time, fn) {
    const phase = featherPhase(time);
    for (let slot = 0; slot < events.length; slot++) {
      const release = events[slot].time, impact = impacts[slot];
      const first = phase - release;
      let age = first < 0 ? first + FEATHER_LOOP : first;
      for (let generation = 0; age < impact; generation++, age += FEATHER_LOOP) fn(slot, generation, age, release, impact);
    }
  }
  return {
    generations, visit,
  };
}

/** Bind weights use the closest segment, not height: the tail's shaft hooks back below its crown. */
export function bindVane(geometry, shaft) {
  const p = geometry.attributes.position;
  const indices = new Float32Array(p.count * 2);
  const weights = new Float32Array(p.count * 2);
  const directions = shaft.slice(1).map((end, i) => end.clone().sub(shaft[i]));
  const lengthsSq = directions.map(axis => axis.lengthSq());
  const v = new THREE.Vector3(), delta = new THREE.Vector3(), nearest = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    let distance = Infinity, joint = 0, along = 0, across = 0;
    for (let j = 0; j < directions.length; j++) {
      const axis = directions[j];
      delta.subVectors(v, shaft[j]);
      const u = clamp(delta.dot(axis) / lengthsSq[j], 0, 1);
      nearest.copy(delta).addScaledVector(axis, -u);
      const d = nearest.lengthSq();
      if (d >= distance) continue;
      distance = d; joint = j; along = u;
      across = (axis.y * nearest.x - axis.x * nearest.y) / Math.hypot(axis.x, axis.y);
    }
    indices[2 * i] = joint;
    indices[2 * i + 1] = joint + 1;
    weights[2 * i] = along;
    weights[2 * i + 1] = across;
  }
  geometry.setAttribute('aJoints', new THREE.BufferAttribute(indices, 2));
  geometry.setAttribute('aVane', new THREE.BufferAttribute(weights, 2));
}

export function makeShaftRig(shaft) {
  const joints = shaft.map((point, i) => {
    const bone = new THREE.Bone();
    bone.name = `Quill ${i + 1}`;
    bone.position.copy(point);
    if (i) bone.position.sub(shaft[i - 1]);
    return bone;
  });
  for (let i = 1; i < joints.length; i++) joints[i - 1].add(joints[i]);
  return joints;
}

const euler = new THREE.Euler();
const steady = new THREE.Quaternion();
const location = new THREE.Vector3(), pivot = new THREE.Vector3(0, .43, 0);

export function poseFeather(flight, age) {
  const { event: { origin, velocity, seed }, joints, restRotation, rotation, scale, matrix } = flight;
  const loosen = smoothstep(age, 0, .47);
  const beats = age * (3.35 + seed * 2.3) + seed * 29;
  const drag = smoothstep(age, 0, .85);
  euler.set(.21 * Math.sin(beats * .76), 1.13 + seed * 1.04 + .89 * Math.sin(beats * .67),
    -.76 + 1.52 * seed + .71 * Math.sin(beats * .51), 'YXZ');
  rotation.copy(restRotation).slerp(steady.setFromEuler(euler), loosen);
  // Ease out of the inherited flap impulse; the dragward bias stays even between gusts.
  for (let i = 1; i < joints.length; i++) {
    const s = i / (joints.length - 1);
    joints[i].rotation.set(drag * (.024 + .112 * s * Math.sin(beats - s * 1.55)),
      loosen * (.057 * s * Math.sin(beats * 1.14 - s)),
      loosen * .048 * Math.sin(beats * .69 - s * 2.1));
  }
  joints[0].updateMatrixWorld(true);
  const damped = shedDriftTime(age);
  const breeze = age * age / (1 + age);
  location.set(origin.x + velocity.x * damped - breeze * (.08 + .18 * seed) + loosen * .069 * Math.sin(beats * .53),
    origin.y + shedDrop(velocity.y, age),
    origin.z + velocity.z * damped + breeze * (seed - .5) * .3 + loosen * .127 * Math.sin(beats * .47));
  location.addScaledVector(flight.restPivot, scale.x);
  location.sub(flight.rotatedPivot.copy(pivot).applyQuaternion(rotation).multiplyScalar(scale.x));
  matrix.compose(location, rotation, scale);
}

export function makeFeatherFlight(event, shaft) {
  const length = clamp(event.length * 2, .142, .238) * (.91 + .18 * event.seed);
  const x = new THREE.Vector3().fromArray(event.across);
  const y = new THREE.Vector3().fromArray(event.direction);
  const z = new THREE.Vector3().crossVectors(x, y).normalize();
  x.crossVectors(y, z);
  const restRotation = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  return {
    event, joints: makeShaftRig(shaft), restRotation, restPivot: pivot.clone().applyQuaternion(restRotation),
    rotatedPivot: new THREE.Vector3(), rotation: new THREE.Quaternion(), scale: new THREE.Vector3().setScalar(length), matrix: new THREE.Matrix4(),
  };
}
