import * as THREE from 'three';

// ---------------------------------------------------------------------------
// The four point lights the fire casts on the metal. Each flickers on its own
// phase, and each brightens with a different power of the heat.
// ---------------------------------------------------------------------------

// [x, y, z, colour, intensity at heat 1, distance, heat power] in weapon space
export const FIRE_LIGHTS = [
  [2.35, .42, .28, 0xff8a35, 3.0, 5.0, 1.1],   // in front of the mouth
  [1.62, .16, .00, 0xff6a1c, 1.1, 2.2, .55],   // inside the throat
  [.75, 1.00, .50, 0xff7a28, 1.8, 4.0, .6],    // above the neck
  [.00, -.15, .75, 0xff5a18, 1.0, 3.0, .8],    // beside the cylinder gap
];
const DECAY = 1.8;

export function makeFireLights(group) {
  return FIRE_LIGHTS.map(([x, y, z, colour, intensity, distance, power], k) => {
    const light = new THREE.PointLight(colour, 0, distance, DECAY);
    light.position.set(x, y, z);
    light.userData = { intensity, power, k };
    group.add(light);
    return light;
  });
}

// flicker = .82 + .11 sin(13t + 2k) + .08 sin(23.7t + 5k) + .06 sin(41t + k)
export function updateFireLights(lights, time, heat) {
  for (const l of lights) {
    const { intensity, power, k } = l.userData;
    const f = .82 + .11 * Math.sin(time * 13 + k * 2) + .08 * Math.sin(time * 23.7 + k * 5) + .06 * Math.sin(time * 41 + k);
    l.intensity = intensity * Math.pow(heat, power) * f;
  }
}
