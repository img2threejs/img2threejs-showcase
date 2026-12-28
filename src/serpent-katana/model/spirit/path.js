// The spirit's trail: one fixed curve with the muscular side-to-side waves already in it, so the body
// is always exactly where the head has been. Everything on the snake is a lookup by distance.
import * as THREE from 'three';
import { V, clamp, lerp, TAU, bendP } from '../lib/math.js';

// Distance between samples of the trail, in cm.
const STEP = .3;
const UP = V(0, 1, 0);

// pts: [s, n, z] in sword space. amp(t) gives the lateral wave height in cm at control point t.
export function makePath(
  pts, { amp = () => 1.4, wavelength = 33, phase = 0 } = {},
) {
  const controls = pts.map(p => bendP(p[0], p[1], p[2]));
  const curve = new THREE.CatmullRomCurve3(controls, false, 'centripetal');
  // Sample the smooth curve finely, and keep the arc length of every sample.
  const samples = (controls.length - 1) * 80;
  const plain = [], plainD = [0];
  for (let i = 0; i <= samples; i++) {
    plain.push(curve.getPoint(i / samples));
    if (i) plainD.push(plainD[i - 1] + plain[i].distanceTo(plain[i - 1]));
  }
  // Lateral waves, measured along the smooth curve itself.
  const bent = plain.map((p, i) => {
    const tan = plain[Math.min(samples, i + 1)].clone().sub(plain[Math.max(0, i - 1)]).normalize();
    // Unnormalised on purpose: the wave fades to nothing where the trail runs vertical, instead of jumping sideways there.
    const lateral = V().crossVectors(tan, UP);
    const u = i / 80, dist = plainD[i];
    return p.clone().addScaledVector(lateral, amp(u) * Math.sin(dist / wavelength * TAU + phase + .5 * Math.sin(dist * .045)));
  });
  const bentD = [0];
  for (let i = 1; i <= samples; i++) bentD.push(bentD[i - 1] + bent[i].distanceTo(bent[i - 1]));
  // Resample the waved curve at a fixed step, so a lookup by distance is a plain index.
  const total = bentD[samples];
  const count = Math.ceil(total / STEP) + 1;
  const ptsAt = [], tans = [], backs = [];
  for (let j = 0, i = 1; j < count; j++) {
    const dist = Math.min(total, j * STEP);
    while (i < samples && bentD[i] < dist) i++;
    ptsAt.push(bent[i - 1].clone().lerp(bent[i], clamp((dist - bentD[i - 1]) / (bentD[i] - bentD[i - 1] || 1))));
  }
  // Tangents and the carried back direction, eased upright so the body never rolls like a corkscrew.
  let carry = UP.clone();
  for (let j = 0; j < count; j++) {
    const tan = ptsAt[Math.min(count - 1, j + 2)].clone().sub(ptsAt[Math.max(0, j - 2)]).normalize();
    tans.push(tan);
    carry.addScaledVector(tan, -carry.dot(tan)).normalize();
    const upright = UP.clone().addScaledVector(tan, -UP.dot(tan));
    carry.lerp(upright, .02 * Math.min(1, upright.length() * 1.5)).normalize();
    backs.push(carry.clone());
  }
  return {
    len: total,
    // Arc distance of control point k (which may be fractional).
    d(k) {
      const s = clamp(k * 80, 0, samples), idx = Math.floor(s);
      return lerp(bentD[idx], bentD[Math.min(samples, idx + 1)], s - idx);
    },
    // Position, tangent and back direction at arc distance d. Past the ends the trail runs straight on.
    at(dist, out, tangent, back) {
      const s = clamp(dist / STEP, 0, count - 1.001), idx = Math.floor(s), frac = s - idx;
      out.lerpVectors(ptsAt[idx], ptsAt[idx + 1], frac);
      if (dist > total) out.addScaledVector(tans[count - 1], dist - total);
      if (dist < 0) out.addScaledVector(tans[0], dist);
      tangent?.lerpVectors(tans[idx], tans[idx + 1], frac).normalize();
      back?.lerpVectors(backs[idx], backs[idx + 1], frac).normalize();
      return out;
    },
  };
}
