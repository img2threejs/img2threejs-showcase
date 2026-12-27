// The small serpent in the film: before the burst it comes down the blade out of the scabbard's mouth and is
// drawn into the steel head first, swings once round the eye on the way, and goes in on the front of the blade
// at the very place of the burst. After the god has gone home it comes out of the steel again in one rush that
// eases into the endless crawl.
import { clamp, ss, mono, TAU } from '../lib/math.js';
import { HERO_SAYA } from '../views.js';
import { LENGTH, PERIOD, ROUND, headAt, timeAt, passing, front, where } from './path.js';

// seconds of the film
export const IN = { from: 7.2, gone: 8.82 }, OUT = { from: 16.5, eased: 17.72 };

// The gate it goes in at, and the dive: down past the eye, round, and in head first.
const gate = front(3);
const dIn = ROUND + gate, d0 = passing(23.5, true);
const dive = mono([
  [IN.from, d0], [7.62, d0 + 7], [8.12, dIn - 5],
  [8.3, dIn + 4], [8.5, dIn + 22], [IN.gone, dIn + LENGTH + 5],
]);
// The rush out: one swing of the same clock, brought back to meet the endless crawl.
const dOut = gate, dRest = dOut + 44;
const shift = timeAt(dRest) - OUT.eased;
const back = headAt(OUT.from + shift) - dOut + 1.5;
const rush = t => {
  const q = clamp((OUT.eased - t) / (OUT.eased - OUT.from));
  return headAt(t + shift) - back * Math.pow(q, 1.9);
};

// What the film shows of it at time t, or null: the state the plain film would have, plus the serpent's own.
export function coilInFilm(t, base) {
  const inTheScabbard = t >= IN.from && t < IN.gone && base.saya !== undefined;
  if (inTheScabbard) {
    const mouth = base.saya
      ? base.saya[0] - (base.swordX ?? 0)
      : 99;
    return {
      t, head: dive(t),
      in0: mouth < 58 ? passing(mouth + 1.4, true) : undefined,
      out1: dIn + 1.6, still: 1, glow: 1.1, frost: 1 - ss(8.5, IN.gone, t),
    };
  }
  if (t >= OUT.from) return {
    t: t + shift, head: rush(t), in0: dOut - .6,
    still: 1 - ss(OUT.eased, OUT.eased + .6, t),
    glow: 1.3 + .4 * (1 - ss(16.6, 17.6, t)), frost: ss(16.6, 17.4, t),
  };
  return null;
}

// The endless loop views: one exact round, with the rest of the picture swinging out and back in the same time.
export function coilLoop(t, view = 'hero') {
  const x = ((t % PERIOD) + PERIOD) % PERIOD;
  const w = x / PERIOD * TAU;
  const time = 3.2 + 1.6 * Math.sin(w);
  const [s] = where(headAt(x));
  const cams = {
    hero: {
      at: [23, -1.8, 0], az: 7, el: 7, dist: 160, fov: 22, roll: -7,
    },
    close: {
      at: [s - .6, .1, .6], az: -12, el: 16, dist: 21, fov: 22,
    },
    turn: {
      at: [55.5, .2, 0], az: 8, el: 10, dist: 45, fov: 22,
    },
  };
  return {
    time, glint: 52 + 9 * Math.sin(w), saya: HERO_SAYA,
    camera: cams[view], spirit: null, shutter: .5,
    soul: { time, presence: 1, eye: 1.3, lid: .8, beacon: 1.6 },
    fx: { time, embers: 0, mist: .14, relight: .9 },
    coil: { t: x },
  };
}
