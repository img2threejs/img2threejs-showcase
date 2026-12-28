// The camera: keyed targets, azimuths, elevations and distances, interpolated with monotone splines.
import * as THREE from 'three';
import { V, clamp, ss, mono, PI, bendP } from './lib/math.js';
import { LENS, T } from './film-script.js';

export function makeCamera(rig, film) {
  const { path, K, headAt } = film;
  rig.updateMatrixWorld(true);
  const at = (s, n, z) =>
    rig.localToWorld(bendP(s, n, z));

  // One key: [time, target, azimuth, elevation, distance, fov].
  const key = (t, p, az, el, dist, fov = 22) =>
    [t, at(...p), az, el, dist, fov];
  // A key that looks from one sword-space point at another.
  const from = (t, p, cam, fov = 22) => {
    const q = at(...p);
    const d = at(...cam).sub(q);
    return [
      t, q,
      Math.atan2(d.x, d.z) * 180 / PI,
      Math.asin(d.y / d.length()) * 180 / PI,
      d.length(), fov,
    ];
  };
  // Where the jaws aim at the top of the strike, in rig space so it follows the trail.
  const mouth = (() => {
    const p = V(), t = V();
    path.at(K(17.1), p, t);
    const lensPoint = bendP(...LENS);
    return p.addScaledVector(lensPoint.sub(p).normalize(), 6.5)
      .add(V(0, .5, 0));
  })();
  // A key that looks from the jaws at the lens, for the strike.
  const lunge = (t, fov) => {
    const q = rig.localToWorld(mouth.clone());
    const d = at(...LENS).sub(q);
    return [
      t, q,
      Math.atan2(d.x, d.z) * 180 / PI,
      Math.asin(d.y / d.length()) * 180 / PI,
      d.length(), fov,
    ];
  };

  const keys = [
    // Darkness, the handle, the wrap, the eye.
    key(0, [-2, 0, .5], -50, 16, 42, 26),
    key(1.1, [-17, .1, .8], -46, 19, 27, 26),
    key(2.3, [-14, .1, .8], -32, 22, 18, 26),
    key(3.4, [-4, .1, .7], -18, 20, 17, 25),
    key(4.35, [6, 0, .5], -3, 11, 16, 24),
    key(5.15, [9.3, .05, .3], 4, -3, 5.6, 24),
    key(6.45, [9.55, .03, .25], 6, -5.5, 4.1, 24),
    // The draw and the burst.
    key(7.55, [22, -3, 0], 7, 8, 146),
    key(8.45, [24, -2, 0], 3, 8, 132),
    key(9.2, [28, 1, 0], -2, 9, 104),
    key(9.95, [50, -4, 0], -8, 3, 66),
    key(10.5, [55, 3, 2], 6, 7, 86),
    // The stare and the strike.
    from(11.15, [41, 10.4, 15], LENS),
    from(11.9, [40.6, 10.3, 15], [50.6, 13.9, 50.5]),
    lunge(12.04, 33),
    lunge(12.34, 33),
    // The god, the circle home, the last look.
    key(12.75, [32, 8, 8], 14, 8, 92, 27),
    key(13.6, [33, 7, 0], 6, 6, 152, 25),
    key(14.7, [32, 6, 0], 1, 6, 162, 25),
    key(15.7, [22, 0, 0], 5, 7, 140),
    key(16.9, [22, -1, 0], 7, 7, 146),
    key(18, [21, -1, 0], 8, 7, 140),
  ];
  const track = f => mono(
    keys.map(k => [k[0], f(k)]),
  );
  const tx = track(k => k[1].x);
  const ty = track(k => k[1].y);
  const tz = track(k => k[1].z);
  const az = track(k => k[2]);
  const el = track(k => k[3]);
  const ld = track(k => Math.log(k[4]));
  const fv = track(k => k[5]);

  const camera = t => {
    // One shake of the lens at the strike, then it settles.
    const k = ss(T.hit - .02, T.hit, t)
      * Math.exp(-Math.max(0, t - T.hit) * 9) * .55;
    // Aperture in cm for the close shots: the macro push, the stare, the strike.
    const aperture =
      .10 * ss(1.4, 2.4, t) * (1 - ss(4.3, 4.9, t)) +
      .012 * ss(4.7, 5.1, t) * (1 - ss(6.5, 7.2, t)) +
      .20 * ss(10.7, 11.1, t) * (1 - .65 * ss(11.93, 12.05, t)) * (1 - ss(12.35, 12.6, t));
    return {
      aperture,
      target: [
        tx(t) + k * Math.sin(t * 83),
        ty(t) + k * Math.cos(t * 67),
        tz(t),
      ],
      az: az(t), el: el(t),
      dist: Math.exp(ld(t)), fov: fv(t),
    };
  };
  const camPos = c => {
    const a = c.az * PI / 180, e = c.el * PI / 180;
    return V(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e))
      .multiplyScalar(c.dist).add(V(...c.target));
  };
  const headLocal = t =>
    path.at(headAt(t), V());
  const headWorld = t =>
    rig.localToWorld(headLocal(t));
  const speed = t =>
    headWorld(t + 1 / 240).distanceTo(headWorld(t - 1 / 240)) * 120;

  // A world point at t, as a screen position (-1 left .. 1 right of the frame width).
  const lens = new THREE.PerspectiveCamera(
    22, 16 / 9, .1, 2000,
  );
  const screen = (t, p) => {
    const c = camera(t);
    lens.fov = c.fov;
    lens.position.copy(camPos(c));
    lens.updateProjectionMatrix();
    lens.lookAt(V(...c.target));
    lens.updateMatrixWorld();
    const q = p.clone().project(lens);
    return {
      x: q.z < 1 ? +clamp(q.x, -1, 1).toFixed(3)
        : (q.x > 0 ? -1 : 1),
      y: +clamp(q.y, -1, 1).toFixed(3),
    };
  };

  return { camera, camPos, screen, headWorld, speed, headLocal, at };
}
