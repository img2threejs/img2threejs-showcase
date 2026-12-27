// One continuous 20 s shot: a point of light, a macro climb to the eye, the whole hammer, the wind-up, the
// blow, the tiger, the giant head, the return. Everything here is a pure function of time.
import * as THREE from 'three';
import { V, ss, lerp, clamp, PI } from './lib/math.js';
import { X } from './px.js';
import { BLOCK } from './block.js';
import { GEM } from './head.js';

export const DURATION = 20, FPS = 30;
export const T = {
  push: 1.3, eye: 5.9, far: 7.5, wind: 8.3, hold: 9.72, blow: 10.08, hit: 10.34, stop: 10.48,
  burst: 10.56, roar: 11.45, leap: 12.3, land: 13.55, slash: [14.12, 14.42, 14.74], fade: 15.05,
  giant: 15.3, shout: 16.05, back: 17.05, home: 18.2, close: 19.0,
};

export const pulse = (t, a, b, c, d) => ss(a, b, t) * (1 - ss(c, d, t));

// ---------------------------------------------------------------- the hammer's own motion
// The hands hold the grip at G. At the blow the hammer turns a quarter about it, so the striking face
// lands flat: the floor is exactly as far below the grip as the face is out from the shaft.
export const G = V(0, -2.3, 0);
export const FACE = V(BLOCK.x1 + .031, (BLOCK.y0 + BLOCK.y1) / 2, 0); // inlay stands .031 proud of the steel
export const GROUND = G.y - FACE.x;
const WIND = .66, FLAT = -PI / 2;
export const IMPACT = V(-2.2 + (FACE.y - G.y), GROUND, 0);

export function swingAt(t) {
  let a = 0, px = 0, py = G.y;
  if (t >= T.wind && t < T.blow) {
    const u = clamp((t - T.wind) / (T.hold - T.wind)), e = u * u * (3 - 2 * u);
    // it leaves the rest slowly, as something heavy does, and settles a hair past the top
    const over = .035 * Math.sin(PI * clamp((u - .72) / .28));
    a = WIND * Math.pow(e, 1.25) + over;
    px = -2.4 * e; py = G.y + 1.05 * Math.pow(e, 1.4);
  } else if (t >= T.blow && t < T.hit) {
    const u = (t - T.blow) / (T.hit - T.blow), e = Math.pow(u, 2.6);
    a = lerp(WIND, FLAT, e);
    px = lerp(-2.4, -2.2, u); py = lerp(G.y + 1.05, G.y, Math.pow(u, 3));
  } else if (t >= T.hit && t < 12.55) {
    // one short heavy bounce after the hit-stop, then it lies
    const u = Math.max(0, t - T.stop);
    a = FLAT + .075 * Math.exp(-u * 7) * Math.abs(Math.sin(u * 15)); px = -2.2; py = G.y;
  } else if (t >= 12.55 && t < 14.6) {
    const u = (t - 12.55) / 2.05, e = u < .5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
    a = lerp(FLAT, 0, e) + .03 * Math.sin(PI * clamp((u - .7) / .3)); px = lerp(-2.2, 0, e); py = G.y + .5 * Math.sin(PI * e);
  }
  return { a, p: V(px, py, 0) };
}
// Where a point of the hammer is in the world at time t.
export function onHammer(local, t) {
  const s = swingAt(t), c = Math.cos(s.a), q = Math.sin(s.a), x = local.x - G.x, y = local.y - G.y;
  return V(s.p.x + x * c - y * q, s.p.y + x * q + y * c, local.z);
}

// ---------------------------------------------------------------- camera
// Monotone cubic through [t, value] keys: no overshoot, holds stay still.
function keys(list) {
  const n = list.length, d = [], m = new Array(n);
  for (let i = 0; i < n - 1; i++) d[i] = (list[i + 1][1] - list[i][1]) / (list[i + 1][0] - list[i][0]);
  for (let i = 0; i < n; i++) m[i] = i === 0 || i === n - 1 ? 0 : (d[i - 1] * d[i] <= 0 ? 0 : 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]));
  return t => {
    if (t <= list[0][0]) return list[0][1];
    if (t >= list[n - 1][0]) return list[n - 1][1];
    let i = 0; while (t > list[i + 1][0]) i++;
    const h = list[i + 1][0] - list[i][0], u = (t - list[i][0]) / h, u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * list[i][1] + (u3 - 2 * u2 + u) * h * m[i] + (-2 * u3 + 3 * u2) * list[i + 1][1] + (u3 - u2) * h * m[i + 1];
  };
}
const gx = GEM.p.x, gy = GEM.p.y;
// [t, az, el, distance, target x, target y, fov]
const CAM = [
  [0, -2, 1, 40, 0, .5, 14],
  [1.2, -6, 0, 37, 0, .2, 14],
  [2.7, -30, -5, 8.6, -.05, -2.45, 14],
  [3.9, -16, -1, 10.5, .15, .1, 14],
  [4.9, 22, 8, 12.5, .7, 2.95, 14],
  [6.0, 58, 36, 4.9, gx + .02, gy - .02, 14],
  [7.35, 62, 37, 4.2, gx, gy - .02, 14],
  [8.45, 10, 6, 41, .05, .35, 14],
  [9.72, 8, 9, 50, -.9, -.15, 14],
  [10.08, 8, 9, 50.5, -.9, -.2, 14],
  [10.36, 9, 15, 44, .7, -1.6, 14],
  [11.0, 12, 12, 46, -.6, -.9, 14],
  [11.9, 14, 5, 40, -1.5, -1.2, 14.5],
  [12.6, 9, 3, 30, -2.3, -.7, 28],
  [12.95, 8, 3, 31, -1.4, -.6, 28],
  [13.45, 6, 5, 30, 1.6, -1.5, 27],
  [14.1, 5, 1.5, 27, 1.8, -1.25, 29],
  [14.85, 4, 1.5, 28, 1.7, -1.05, 29],
  [15.55, 0, 1, 87, .05, 5.1, 14],
  [16.9, 2, 0, 85, .05, 5.1, 14],
  [17.45, 1, 0, 68, .1, 3.4, 14],
  [18.15, 0, 1, 49, .1, 1.9, 14],
  [19.0, 0, 0, 38, .1, .5, 14],
  [20, 0, 0, 35, .1, .3, 14],
];
const track = i => keys(CAM.map(k => [k[0], i === 3 ? Math.log(k[i]) : k[i]]));
const C = [null, ...[1, 2, 3, 4, 5, 6].map(track)];

const KICKS = [[T.hit, .34, 7], [T.shout + .05, .2, 5], [T.burst + .02, .09, 8], [T.land, .15, 8], [T.slash[0], .035, 12], [T.slash[1], .035, 12], [T.slash[2], .06, 10]];
function shakeAt(t) {
  const out = V();
  for (const [at, amp, k] of KICKS) {
    const u = t - at;
    if (u < 0 || u > .8) continue;
    const a = amp * Math.exp(-u * k);
    out.x += a * Math.sin(u * 67) * .55; out.y += a * Math.cos(u * 49);
  }
  return out;
}
export function cameraAt(t) {
  const s = shakeAt(t), dist = Math.exp(C[3](t));
  return { az: C[1](t), el: C[2](t), dist, fov: C[6](t), target: [C[4](t) + s.x, C[5](t) + s.y, 0],
    // depth of field only in the close climb
    dof: pulse(t, 1.9, 2.6, 7.6, 8.1) };
}

// ---------------------------------------------------------------- the hammer's light
export function weaponAt(t) {
  const s = swingAt(t);
  // room light: dark, a low raking light for the climb, full for the reveal, dark again for the blow
  const room = keys([[0, .012], [1.0, .016], [2.6, .42], [4.9, .5], [6.0, .34], [7.4, .34], [8.4, 1.0], [9.6, .2], [10.34, .14], [10.6, .34], [12.6, .42], [14.9, .42], [15.8, .62], [16.9, .6], [18.3, .72], [19.0, .55], [19.6, .14], [20, .1]])(t);
  // the charge climbs one band of the inlay at a time
  const climb = clamp((t - (T.wind + .12)) / (T.hold - T.wind - .2)) * 16, step = Math.floor(climb) + ss(0, .45, climb % 1);
  const front = lerp(-3.9, 4.9, step / 16);
  const charge = pulse(t, T.wind + .1, T.wind + .22, T.hit - .02, T.stop + .25) + .75 * pulse(t, T.home - .15, T.home, T.home + .25, T.close);
  return {
    swing: s, studio: room,
    front: t < T.home - .2 ? front : 5,
    charge,
    heat: .9 * ss(9.15, 9.6, t) * (1 - ss(T.burst, 11.4, t)) + .35 * pulse(t, T.home - .1, T.home + .1, T.home + .4, T.close) + .2 * pulse(t, T.burst, T.burst + .2, 17.2, 17.8),
    crawl: pulse(t, 10.4, 10.6, 11.6, 13.4) + .8 * pulse(t, T.home - .05, T.home + .1, T.home + .4, T.close - .1),
  };
}
// The soul in the crystal: a tiger's eye behind amber. open: lids; soul: whether anyone is home.
export function crystalAt(t) {
  const open = keys([[0, 0], [T.eye, 0], [T.eye + .28, .34], [T.eye + .5, .3], [T.eye + 1.0, 1], [8.1, 1], [8.5, .55], [9.2, .6], [9.6, 1], [20, 1]])(t);
  const shut = 1 - ss(T.close, T.close + .62, t);
  const away = t >= T.burst && t < T.home - .12;
  return {
    open: away ? 0 : open * (t > T.home - .2 ? shut : 1),
    soul: away ? 1 - ss(T.burst, T.burst + .08, t) : (t >= T.home - .12 ? ss(T.home - .12, T.home, t) * (1 - .9 * ss(T.close + .5, T.close + .9, t)) : 1),
    pupil: keys([[0, .55], [T.eye + .5, .55], [T.eye + 1.15, .3], [T.eye + 1.45, .46], [8, .46], [9.6, .28], [20, .42]])(t),
    // the far-off point of light: the whole story at both ends of the film
    point: (1 - ss(1.8, 3.2, t)) * ss(.15, .7, t) * (1 + .25 * Math.sin(t * 5.2)) + .8 * pulse(t, 8.1, 8.6, T.burst, T.burst + .05)
      + pulse(t, T.home - .05, T.home + .08, T.close + .1, T.close + .75),
  };
}

// ---------------------------------------------------------------- everything thrown off by the blow
// Age since `at`, with a hit-stop: time nearly stands still for `hold` seconds.
export const aged = (t, at, hold) => t < at ? -1 : t - at < hold ? (t - at) * .08 : hold * .08 + (t - at - hold);
export function fxAt(t) {
  const hit = aged(t, T.hit, T.stop - T.hit);
  return {
    hitAge: hit,
    wind: pulse(t, T.wind, T.wind + .5, T.hit - .05, T.hit),
    // particles stop in mid-air for the dead-still beat
    windClock: t < T.hold ? t : t < T.blow ? T.hold + (t - T.hold) * .08 : T.hold + (T.blow - T.hold) * .08 + (t - T.blow),
    floor: pulse(t, T.wind, T.wind + .7, 17.2, 18.6),
    climb: pulse(t, T.wind + .1, T.wind + .3, T.blow - .04, T.blow + .05),
    blow: pulse(t, T.blow, T.blow + .06, T.hit + .02, T.hit + .24),
    pillar: hit < 0 ? 0 : (1 - ss(.02, .5, t - T.hit)) * (t < T.stop ? 1 : .85),
    halo: pulse(t, T.hit, T.hit + .02, T.hit + .9, T.hit + 2.6),
    rise: pulse(t, T.burst - .12, T.burst, T.burst + .25, T.burst + .75),
    home: pulse(t, T.back + .25, T.back + .55, T.home, T.home + .25),
    storm: pulse(t, T.wind, T.hit, 17.0, 18.4),
    peak: pulse(t, T.giant, T.giant + .7, T.back, T.back + .55),
    slash: T.slash.map(at => aged(t, at, .05)),
    impact: IMPACT.clone(),
  };
}

// Distortion waves: {at, radius, width, strength, ground}. They only ever bend what is behind them.
export function wavesAt(t, fx, mouth, sky) {
  const out = [];
  const add = (at, age, speed, width, strength, life, ground = false) => {
    if (age < 0 || age > life) return;
    const u = age / life;
    // a ring is born already open, so it never pinches the middle of the picture into a knot
    out.push({ at, radius: 1.3 + speed * age * (1.25 - .25 * u), width: width * (1 + 1.6 * u), strength: strength * Math.pow(1 - u, 1.7) * ss(0, .03, age), ground });
  };
  const h = fx.hitAge;
  add(IMPACT, h, 17, .7, 2.1, .85, true);
  add(IMPACT.clone().add(V(0, .8, 0)), h, 21, .95, 2.0, .7);
  add(IMPACT, h - .11, 10, .4, .8, .8, true);
  if (mouth) for (let k = 0; k < 3; k++) add(mouth, t - T.roar - k * .16, 9, .34, .5, .7);
  add(IMPACT, aged(t, T.land, .07), 9, .3, .35, .6, true);
  if (sky) for (let k = 0; k < 3; k++) add(sky, t - T.shout - k * .2, 17, .9, .8, 1.0);
  return out.slice(0, 6);
}

export function filmState(t) {
  return { time: t, camera: cameraAt(t), weapon: weaponAt(t), crystal: crystalAt(t), fx: fxAt(t) };
}
export function restState(t = 1) {
  return { time: t, weapon: { swing: { a: 0, p: G.clone() }, studio: 1, front: -5, charge: 0, heat: 0, crawl: 0 },
    crystal: { open: 0, soul: 1, pupil: .3, point: 0 },
    fx: { hitAge: -1, wind: 0, windClock: 0, floor: 0, climb: 0, blow: 0, pillar: 0, halo: 0, rise: 0, home: 0, storm: 0, peak: 0, slash: [-1, -1, -1], impact: IMPACT.clone() } };
}
