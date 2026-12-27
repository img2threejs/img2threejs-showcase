// The shot's script: how long it runs, where the serpent travels, and when each beat happens.
import { V, lerp, mono, bendP } from './lib/math.js';
import { makePath } from './spirit/path.js';
import { BODY_LEN } from './god/serpent.js';

export const DURATION = 18;   // seconds, one continuous take

// The route in sword space [s, n, z]: out of the steel, behind the blade, under its edge, round the tip,
// coiled and staring, past the lens, home again, and back into the steel.
export const FILM_POINTS = [
  [10.5, 0, .4],
  [11.5, 1, 4.6],
  [16, 5.5, 8],
  [24, 10.5, 5],
  [30, 9.5, -4],
  [33, 1, -9.5],
  [35, -6.4, -6.2],
  [41, -6.8, .2],
  [50, -6.6, 0],
  [60, -6.6, -.2],
  [69, -6.5, .8],
  [78, -2, 5],
  [75, 8, 9],
  [64, 13.5, 9],
  [52, 12.5, 10],
  [44, 11, 11.5],
  [40, 10.5, 15],
  [43, 11, 31],
  [45.5, 9.5, 50],
  [36, 11, 66],
  [18, 15, 60],
  [6, 20, 40],
  [7, 24.5, 15],
  [20, 27, -5],
  [36, 21, -9],
  [39, 11.5, 4],
  [27, 7.5, 10],
  [16, 4.5, 7],
  [10.5, .2, .4],
];

// Where the camera waits for the strike.
export const LENS = [52, 14.5, 53];

// The beats of the 18 seconds, in seconds.
export const T = {
  open: 4.9, draw: 7.6, leave: 8.6, burst: 8.85, rake: 9.7,
  coil: 10.95, lunge: 11.95, hit: 12.1, god: 12.6, dive: 15.0,
  home: 15.9, close: 16.8,
};

// The trail, and the head's distance along it. Equal neighbours are true holds; steep steps are bursts.
export function makeFilmPath() {
  const path = makePath(FILM_POINTS, {
    amp: () => 0,   // the film's trail is the smooth curve itself
  });
  const K = k => path.d(k);
  const end = K(FILM_POINTS.length - 1);
  const headAt = mono([
    [T.burst, 0],
    [8.97, K(.8)],
    [9.12, K(2.6)],
    [9.36, K(3.7)],
    [9.52, K(5.6)],
    [9.74, K(7)],
    [10.2, K(9.6)],
    [10.42, K(11)],
    [10.62, K(14)],
    [10.82, K(15.7)],
    [10.98, K(16)],
    [11.55, K(16) + .25],
    [11.9, K(16) - 4.6],
    [11.95, K(16) - 5],
    [12.02, K(16.45)],
    [12.1, K(17.08)],
    [12.2, K(17.15)],
    [12.36, K(16.75)],
    [12.48, K(16.82)],
    [12.64, K(18.4)],
    [12.95, K(20.4)],
    [13.5, K(22.2)],
    [14.05, K(23.4)],
    [14.55, K(23.9)],
    [15.0, K(25)],
    [15.45, K(27)],
    [15.72, end],
    [16.62, end + BODY_LEN + 8],
  ]);
  const present = t =>
    t >= T.burst && headAt(t) < end + BODY_LEN + 6;
  return { path, K, end, headAt, present };
}

// The body's side-to-side wave over the shot.
export const waveAt = mono([
  [8.85, 0],
  [9.0, 1.1],
  [9.45, 1.1],
  [9.75, 0],
  [10.45, 0],
  [10.7, 1.2],
  [11.05, .2],
  [11.9, 0],
  [12.4, 0],
  [12.9, 1.3],
  [14.6, 1.1],
  [15.15, 0],
]);

// The studio light level: darkness, the inspection light, then the close shots.
export const studioAt = mono([
  [0, .014],
  [.5, .03],
  [1.0, .12],
  [1.9, .8],
  [2.6, 1],
  [4.4, 1],
  [5.2, .5],
  [6.5, .5],
  [7.4, 1],
  [8.6, 1],
  [9.0, .7],
  [10.6, .75],
  [11.2, .34],
  [11.9, .28],
  [12.1, .8],
  [12.8, .55],
  [14.6, .5],
  [15.6, .8],
  [16.6, 1],
  [18, 1],
]);

// The point the shock ring leaves from, and the gate the small serpent comes out of.
export function makeLandmarks(path, K) {
  const ringAt = path.at(lerp(K(16), K(17), .55), V()).toArray();
  const exit = {
    at: bendP(10.5, .1, .6).toArray(),
    dir: bendP(11.5, 1, 4.6).sub(bendP(10.5, 0, .4)).normalize().toArray(),
  };
  return { ringAt, exit };
}
