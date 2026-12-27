// Lightning from the fangs to the steel: a hot core, forks that die out, and
// light where it lands.
import { V, clamp, rng, bendP, PI } from './lib/math.js';

export function updateLightning(ctx, f, t, lamps) {
  const { arcs, lens, inv, world, spirit } = ctx;
  arcs.begin();
  const arc = f?.arcs ?? 0;
  const snap = f?.snap ?? 1;
  if (arc > .01 && ctx.alive) {
    const tip = i => spirit.fangWorld(i).applyMatrix4(inv);
    // The bolt is redrawn fifteen times a second and grows into its full length.
    const step = Math.floor(t * 15);
    const grow = clamp((t * 15 - step) * 2.2);
    const life = 1 - .45 * (t * 15 - step);
    // One bolt, and the forks that leave it. Each segment is drawn three times:
    // a hot core, a mid glow and a wide faint halo.
    const bolt = (
      from, to, q, k, width, depth,
    ) => {
      const N = depth ? 14 : 42;
      const len = from.distanceTo(to);
      const P = [from.clone()];
      const off = V();
      const bow = (q() - .3) * len * .16;
      for (let i = 1; i <= N; i++) {
        const x = i / N;
        const env = Math.sin(PI * Math.min(1, x * (depth ? .55 : 1)));
        off.multiplyScalar(.80).add(
          V(q() - .5, q() - .5, q() - .5).multiplyScalar(len * .055),
        );
        if (q() < .16) {
          off.add(
            V(q() - .5, q() - .5, q() - .5).multiplyScalar(len * .07),
          );
        }
        const p = from.clone().lerp(to, x).addScaledVector(off, env);
        p.z += bow * env;
        P.push(p);
      }
      for (let i = 1; i <= N; i++) {
        const x = i / N;
        const tp = depth ? 1 - x : 1 - .35 * Math.sin(PI * x);
        const al = snap * k * tp * (x <= grow || depth ? 1 : 0);
        if (al < .01) continue;
        arcs.push(P[i - 1], P[i], lens, width, al * 2.2, al * 2.2, 1);
        arcs.push(P[i - 1], P[i], lens, width * 9, al * .11, al * .11, .25);
        arcs.push(P[i - 1], P[i], lens, width * 34, al * .016, al * .016, .1);
      }
      if (depth < 2) {
        for (let i = 0; i < (depth ? 1 : 4); i++) {
          const j = 4 + Math.floor(q() * (N - 8));
          const d = P[j].clone().sub(P[Math.max(0, j - 3)]).normalize()
            .add(V(q() - .5, q() - .5, q() - .5).multiplyScalar(1.7))
            .normalize();
          bolt(
            P[j],
            P[j].clone().addScaledVector(d, len * (.12 + .2 * q())),
            q, k * .5, width * .6, depth + 1,
          );
        }
      }
    };
    // Up to five bolts, each from one fang to a point on the steel.
    let hits = 0;
    for (let i = 0; i < 5; i++) {
      const q = rng(step * 131 + i * 17 + 5);
      if (q() < .35) continue;
      const from = tip(i % 2);
      const to = i === 4
        ? tip(1)
        : bendP(14 + q() * 48, 1.62, (q() - .5) * .3);
      const k = arc * life * (.6 + .5 * q());
      bolt(from, to, q, k, .045, 0);
      if (i < 4 && hits++ < 2) {
        lamps.push({
          p: world(to.clone().add(V(0, .7, .5))), w: k * 1.7, r: 9,
        });
      }
    }
    if (hits) {
      lamps.push({
        p: world(tip(0).lerp(tip(1), .5)), w: arc * life * .8, r: 12,
      });
    }
  }
  arcs.end();
}
