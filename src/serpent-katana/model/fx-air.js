// Ice crystals hanging in the air: few, small, with real parallax. They drift
// down slowly and twinkle as they turn.
import { lerp, ss } from './lib/math.js';

export function updateAir(ctx, f, t) {
  const { air, airS } = ctx;
  const level = f?.embers ?? 0;
  air.o.visible = level > .01;
  airS.forEach((s, i) => {
    // The crystals fall through a 76 cm tall column, wrapping at the top.
    const h = 76;
    const y = -34 + ((s[1] * h - t * (.5 + s[3] * 1.5) + h * 40) % h);
    const tw = Math.pow(
      .5 + .5 * Math.sin(t * (1.5 + s[4] * 3) + s[5] * 20), 3,
    );
    air.pos[i * 3] = lerp(-44, 104, s[0])
      + Math.sin(t * .6 + s[6] * 30) * 1.6;
    air.pos[i * 3 + 1] = y;
    air.pos[i * 3 + 2] = lerp(-46, 34, s[2])
      + Math.cos(t * .5 + s[7] * 30) * 1.4;
    air.dat[i * 2] = level * (.12 + .9 * tw)
      * ss(-34, -20, y) * (1 - ss(26, 42, y))
      * (.15 + .85 * s[4] * s[4]);
    air.dat[i * 2 + 1] = .05 + .17 * Math.pow(s[5], 4);
  });
  air.dirty();
}
