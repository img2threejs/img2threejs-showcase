// The effects state at time t: sparks, the shock ring, lightning, embers, mist,
// the god, the gate the small serpent uses, the relight and the under-light.
import { ss } from './lib/math.js';
import { T } from './film-script.js';

export function makeEffects(t, { ringAt, exit, god, rake }) {
  return {
    time: t,
    sparks: t > T.rake && t < 11.5
      ? { t0: T.rake, t1: 10.75, s0: 41, s1: 67 }
      : null,
    ring: t > T.hit - .08 && t < 13.6
      ? { t0: T.hit - .06, at: ringAt }
      : null,
    arcs: .9 * ss(11.05, 11.3, t) * (1 - ss(11.98, 12.06, t))
      + .7 * ss(8.9, 9.0, t) * (1 - ss(9.25, 9.5, t)),
    embers: .1 * ss(1.0, 3, t) * (1 - ss(4.4, 5, t))
      + .12 * ss(6.6, 7.5, t)
      + .75 * ss(8.85, 9.3, t) * (1 - .7 * ss(15.6, 16.8, t)),
    mist: .5 * ss(8.9, 10, t)
      * (1 - .7 * ss(15.6, 17, t)),
    god: {
      k: god,
      rise: ss(T.god - .15, 14.2, t),
      eyes: ss(13.15, 13.7, t) * (1 - ss(14.75, 15.35, t)),
      fog: ss(T.god - .1, 13.2, t) * (1 - ss(15.0, 15.8, t)),
      fade: ss(T.god, 13.3, t) * (1 - ss(14.9, 15.5, t)),
    },
    gate: t < 13
      ? (t > 8.7
        ? { at: exit.at, dir: exit.dir, t0: 8.82, t1: 10.5, level: 1 - .6 * ss(9.3, 10.4, t) }
        : null)
      : t > 15.2
        ? { at: exit.at, dir: exit.dir, t0: 15.35, t1: 16.6, back: true, level: .8, k: .7 }
        : null,
    relight: 2.6 * ss(T.hit - .03, T.hit, t) * Math.exp(-Math.max(0, t - T.hit) * 3.5)
      + .7 * god
      + .9 * ss(8.85, 9.05, t) * (1 - ss(9.4, 10, t)),
    under: 1.2 * rake[1],
  };
}
