// The state of the whole shot at time t: camera, light, soul, spirit, scabbard and effects.
import { lerp, ss } from './lib/math.js';
import { T, studioAt } from './film-script.js';
import { makePose, makeSoul, spiritState } from './film-spirit.js';
import { makeEffects } from './film-effects.js';

export function makeState(ctx) {
  const {
    camera, present, ringAt, exit, rig,
  } = ctx;
  const pose = makePose(rig, ctx, ctx.camPos);
  const soul = makeSoul();
  return t => {
    const c = camera(t);
    const rake = [
      lerp(41, 67, ss(T.rake, 10.3, t)),
      ss(T.rake, 9.8, t) * (1 - ss(10.4, 10.95, t)),
    ];
    const spirit = present(t)
      ? spiritState(t, c, { ...ctx, pose, rake })
      : null;
    // The draw: the scabbard slides off along the curve, the sword eases back, then both leave the shot.
    const a = ss(T.draw, 8.5, t);
    const pull = ss(8.42, 9.3, t);
    const saya = t > 9.34
      ? null
      : [
        22 + 58 * a * a * (1.6 - .6 * a) + 6 * pull,
        -70 * pull * pull, 0,
      ];
    const swordX = -11 * ss(T.draw, 8.15, t)
      * (1 - ss(8.2, 8.82, t));
    // The glint: idles over the guard, races to the tip on the draw, comes back for the last look.
    const glint = t < 7.75
      ? 3 + 9 * ss(2.6, 4.6, t) + 2 * Math.sin(t * 1.3)
      : t < 9.2
        ? lerp(10, 71, ss(7.85, 8.55, t))
        : t < 15.9
          ? 42 + 24 * Math.sin((t - 9.2) * 1.3)
          : lerp(-2, 74, ss(16.0, 17.35, t));
    const frost = [
      10.5,
      34 * ss(T.leave, 9.5, t),
      ss(T.leave, 8.78, t) * (1 - ss(9.3, 10.4, t)),
    ];
    const god = ss(T.god, 13.7, t)
      * (1 - ss(14.75, 15.5, t));
    const fx = makeEffects(t, { ringAt, exit, god, rake });
    // Close on the head: the studio steps back and the edge light takes over.
    const near = ss(10.7, 11.2, t)
      * (1 - ss(12.4, 12.9, t));
    const live = ss(8.8, 9.2, t)
      * (1 - ss(16, 16.8, t));
    const light = {
      keyI: 1 + .35 * live + .75 * near,
      rimI: 1 + .25 * live + .6 * near,
      envI: 1 - .3 * live,
    };
    // The blow is shot on a tight shutter, so fangs, ice and scales stay crisp as everything flies.
    const shutter = .5 - .28 * ss(11.95, 12.05, t)
      * (1 - ss(12.35, 12.5, t));
    return {
      time: t, shutter, light, glint,
      camera: c, saya, swordX,
      studio: studioAt(t), spirit, soul: soul(t),
      frost, rake, fx,
    };
  };
}
