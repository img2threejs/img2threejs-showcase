// The blow: a shell of squeezed air, ice torn along with it,
// and dust in its wake.
import { V, ss, TAU } from './lib/math.js';

export function updateWave(ctx, f, t, out, lamps, tools) {
  const { dust, ice, dustS, iceS, lens, a, b, c, m4, q4, ax, sc, world } = ctx;
  const { span, gain, root } = tools;
  const ring = f?.ring;
  const age = ring ? t - ring.t0 : -1;
  dust.begin();
  ice.visible = false;
  if (age > 0 && age < 1.5) {
    const C = V().fromArray(ring.at);
    const W = world(C);
    const n = lens.clone().sub(C).normalize();
    const e1 = V().crossVectors(n, V(0, 1, 0)).normalize();
    const e2 = V().crossVectors(e1, n);
    // The lens stands some 30 cm away: the shell has to stay in view for a few
    // frames before it passes.
    [[0, 25, 1], [.075, 15, .6]].forEach(
      ([delay, size, k]) => {
      const x = age - delay;
      if (x <= 0 || x > .85) return;
      const s = k * ss(0, .02, x) * Math.exp(-x * 4.4)
        * (1 - ss(.55, .85, x));
      out.waves.push({
        at: W, r: 2 + size * (1 - Math.exp(-x * 5)),
        bend: .075 * s, dust: .020 * s, thick: 1.1 + 4 * x,
      });
    });
    lamps.push({
      p: world(C.clone().addScaledVector(n, 3)),
      w: .62 * ss(0, .03, age) * Math.exp(-age * 6.5), r: 120,
    });
    // Everything is thrown out from the blow's centre on a cone, and falls.
    const throwAt = (s, o, x, k) => {
      const an = s[0] * TAU;
      const up = (s[3] - .5) * 1.5;
      const sp_ = (36 + s[1] * s[1] * 230) * k;
      const dr = 4.2 + s[2] * 2.4;
      const r = 3 + sp_ / dr * (1 - Math.exp(-dr * x));
      return o.copy(C)
        .addScaledVector(e1, Math.cos(an) * r * Math.cos(up))
        .addScaledVector(e2, Math.sin(an) * r * Math.cos(up))
        .addScaledVector(n, Math.sin(up) * r * .55)
        .add(V(0, -16 * x * x, 0));
    };
    for (const s of dustS) {
      const fade = Math.pow(
        Math.max(0, 1 - age / (.35 + s[4] * .7)), 1.7,
      ) * (.15 + .85 * s[5] * s[5]) * ss(0, .03, age);
      if (fade > .01) {
        const al = fade * .55 * gain(.012);
        dust.push(
          throwAt(s, b, Math.max(0, age - span(.012)), 1),
          throwAt(s, c, age, 1), lens,
          .03 + .07 * s[6] * s[6], root(al), al, .35 * s[7],
        );
      }
    }
    // The ice: solid splinters, tumbling as they fly.
    ice.visible = true;
    iceS.forEach((s, i) => {
      const x = age;
      const live = ss(0, .02, x)
        * (1 - ss(.55 + .7 * s[4], .8 + .7 * s[4], x));
      throwAt(s, a, x, .8);
      q4.setFromAxisAngle(
        ax.set(s[5] - .5, s[6] - .5, s[7] - .5).normalize(),
        s[8] * 6 + x * (6 + s[2] * 22) * Math.exp(-x),
      );
      const z = (.12 + 1.0 * Math.pow(s[8], 4)) * live;
      ice.setMatrixAt(
        i, m4.compose(a, q4, sc.setScalar(Math.max(z, 1e-4))),
      );
    });
    ice.instanceMatrix.needsUpdate = true;
  }
  dust.end();
}
