// What the serpent god is doing at time t: its pose, its state, and the soul in the steel.
import { V, lerp, ss } from './lib/math.js';
import { T, waveAt } from './film-script.js';

// The pose: where the head is, where it looks, and how it carries itself.
export function makePose(rig, film, camPos) {
  const { path, headAt } = film;
  return function pose(t, cam) {
    const head = headAt(t);
    const pos = path.at(head, V());
    const look = rig.worldToLocal(camPos(cam))
      .sub(pos).normalize();
    const lookK = .94 * ss(10.75, 11.1, t)
      * (1 - ss(12.42, 12.62, t));
    // Chin down and head turned while it stares: menace, not curiosity.
    look.add(V(-.34, -.06, 0).multiplyScalar(1 - ss(11.6, 11.95, t)))
      .add(V(-.12, -.1, 0).multiplyScalar(ss(11.9, 12.05, t)))
      .normalize();
    const pitch =
      -.13 * ss(11.0, 11.3, t) * (1 - ss(11.55, 11.85, t)) +
      .2 * ss(11.6, 11.92, t) * (1 - ss(T.lunge, T.lunge + .08, t)) +
      .007 * Math.sin(t * 97) * ss(11.55, 11.8, t) * (1 - ss(11.92, 11.96, t));
    const sway = .28 * (1 - .65 * ss(10.9, 11.2, t) * (1 - ss(12.6, 13, t)));
    return {
      path, head, time: t, look, lookK, pitch, sway,
    };
  };
}

// The spirit's full state at time t, for the body, the head and the effects.
export function spiritState(t, cam, ctx) {
  const { path, headAt, end, pose, rake } = ctx;
  const strike = ss(11.93, 12.05, t)
    * (1 - ss(12.24, 12.45, t));
  const roar = ss(8.95, 9.1, t)
    * (1 - ss(9.35, 9.55, t));
  const flick = (a, d) =>
    ss(a, a + .07, t) * (1 - ss(a + d - .08, a + d, t));
  const p = pose(t, cam);
  // The jaw overshoots its stop, springs back, and quivers.
  const quiver = 1.14
    + .13 * Math.sin((t - 12.04) * 34) * Math.exp(-Math.max(0, t - 12.04) * 11)
    + .018 * Math.sin(t * 71);
  const roarCry = .5 * roar * (1 + .05 * Math.sin(t * 64));
  const gape = quiver * strike + roarCry
    + .16 * ss(11.6, 11.93, t) * (1 - strike);
  return {
    ...p,
    headFn: headAt, in0: 0, out1: end,
    coil: 4.4 * ss(10.9, 11.85, t) * (1 - ss(11.93, 12.07, t)),
    coilLen: 34,
    wave: waveAt(t), wavePhase: t * 13,
    gape,
    fang: Math.max(strike, roar * .7),
    tongue: Math.max(
      flick(11.12, .34), flick(11.55, .3), .35 * strike,
    ),
    flare: .24 + .7 * ss(10.85, 11.5, t) * (1 - ss(12.5, 13.0, t))
      + .4 * roar,
    throat: .22 + .75 * strike + .6 * roar
      + .45 * ss(11.5, 11.92, t) * (1 - strike) * (t < 12.2 ? 1 : 0),
    rage: .2 + .8 * ss(11.2, 11.92, t) * (1 - ss(12.6, 13.4, t))
      + .6 * ss(8.85, 9, t) * (1 - ss(9.7, 10.4, t)),
    rattle: .15 + .5 * rake[1]
      + .95 * ss(11.35, 11.8, t) * (1 - ss(12.5, 13.1, t)),
    swell: ss(8.9, 9.3, t)
      * (1 - .8 * ss(10.9, 11.2, t) * (1 - ss(11.9, 12.05, t))),
    lash: 2.2 * ss(10.2, 10.7, t) * (1 - ss(11.2, 11.7, t))
      + 1.6 * ss(12.0, 12.2, t) * (1 - ss(12.9, 13.6, t)),
    eyeGlow: 1 + .75 * ss(11.0, 11.9, t) * (1 - ss(12.3, 12.6, t)),
    slit: ss(11.2, 11.9, t), mark: 1,
    // The quiet before the violence: the body dims to a stare, only the eyes burn.
    intensity: 1, cast: 1.4,
  };
}

// The soul in the steel: how present it is, how open the eye, and where it looks.
export function makeSoul() {
  return t => {
    const early = t < 12;
    const presence = early
      ? 1 - ss(T.leave, T.burst + .12, t)
      : ss(T.home - .1, 16.55, t);
    const eye = early
      ? (lerp(.35, .9, ss(0, .8, t)) + .25 * ss(4.2, 5.0, t))
        * (1 - ss(T.burst - .05, T.burst + .15, t))
      : 1.35 * ss(T.home - .2, 16.25, t)
        * (1 - ss(17.45, 17.92, t));
    return {
      time: t, presence, head: presence,
      eye,
      lid: early ? ss(T.open, 5.55, t)
        : .9 * (1 - ss(T.close, 17.6, t)),
      pupil: early ? ss(5.5, 5.92, t)
        : .55,
      gaze: early ? ss(5.7, 6.25, t)
        : .7,
      beacon: early ? 1 + .8 * (1 - ss(1.2, 3, t))
        : 1 + 1.8 * ss(16.0, 17.0, t),
    };
  };
}
