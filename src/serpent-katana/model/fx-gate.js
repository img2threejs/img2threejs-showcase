// Where the serpent leaves or enters the steel its scales form out of sparks and
// splintered frost.
// The breach itself: frost, splinters and cold vapour blown out of the steel,
// thickest in the first instant.
import { V, lerp, ss, TAU } from './lib/math.js';

export function updateGate(ctx, f, t, out, lamps, tools) {
  const {
    shed, ice, iceS, shedS, jetS, lens, a, b, c, v,
    m4, q4, ax, sc, world, wob,
  } = ctx;
  const { span, gain, root } = tools;
  const gate = f?.gate;
  if (!gate) return;
  const g0 = V(...gate.at);
  const dir = V(...gate.dir);
  // The scales: each one is born somewhere along the breach and blown out of it.
  for (const s of shedS) {
    const born = lerp(gate.t0, gate.t1, s[0]);
    const x = t - born;
    const life = .2 + .8 * s[1] * s[1];
    if (x < 0 || x > life) continue;
    const an = s[2] * TAU;
    const r0 = .7 + 1.5 * s[3];
    const out_ = V(0, Math.cos(an), Math.sin(an));
    const v0 = (4 + 34 * s[4] * s[4]) * (gate.k ?? 1);
    const at = (o, k) => o.copy(g0)
      .addScaledVector(
        dir,
        (s[5] * 5 + 13 * k * s[6]) * (gate.back ? -1 : 1) * .6,
      )
      .addScaledVector(out_, r0 + v0 * (1 - Math.exp(-3.2 * k)) / 3.2)
      .add(V(0, -22 * k * k * s[7], 0));
    const fade = Math.pow(1 - x / life, 1.4)
      * (.3 + 1.5 * Math.pow(s[7], 3)) * (gate.level ?? 1) * gain(.014);
    shed.push(
      at(b, Math.max(0, x - span(.014))), at(c, x), lens,
      .03 + .07 * s[8] * s[8], root(fade), fade,
      .3 + .6 * (1 - x / life),
    );
  }
  // The breach: a ring of cold vapour and splinters, and the light it throws.
  const u = t - gate.t0;
  const e1 = V(-dir.y, dir.x, 0).normalize();
  const e2 = V().crossVectors(dir, e1);
  if (!gate.back && u > 0 && u < 1.3) {
    // Everything flies out of the steel on a cone that opens as it goes.
    const fly = (s, o, x, k) => {
      const an = s[0] * TAU;
      const open = .25 + 1.15 * s[1];
      const v0 = (14 + 120 * s[2] * s[2]) * k;
      const dr = 4.5 + 3 * s[3];
      const r = v0 / dr * (1 - Math.exp(-dr * x));
      return o.copy(g0).addScaledVector(dir, .3 + Math.cos(open) * r)
        .addScaledVector(
          e1, Math.cos(an) * (1.1 + Math.sin(open) * r),
        )
        .addScaledVector(
          e2, Math.sin(an) * (1.1 + Math.sin(open) * r),
        )
        .add(V(0, -20 * x * x * s[4], 0));
    };
    jetS.forEach((s, i) => {
      const x = u - .30 * s[5] * s[5];
      const puff = i % 9 === 0;
      const life = puff ? .5 + .5 * s[6] : .16 + .75 * s[6] * s[6];
      if (x <= 0 || x > life) return;
      const fade = Math.pow(
        1 - x / life, 1.5,
      );
      if (puff) {
        // Every ninth draw is a puff of vapour: a short wide quad.
        fly(s, b, Math.max(0, x - .03), .55);
        fly(s, c, x, .55);
        const w = 1.2 + 7 * x;
        const al = .03 * fade;
        v.subVectors(c, b).normalize();
        a.copy(c).addScaledVector(v, w * .7);
        b.copy(c).addScaledVector(v, -w * .7);
        shed.push(b, c, lens, w, 0, al, 0);
        shed.push(c, a, lens, w, al, 0, 0);
      } else {
        const al = fade * (.25 + 1.6 * Math.pow(s[8], 3)) * gain(.010);
        shed.push(
          fly(s, b, Math.max(0, x - span(.010)), 1),
          fly(s, c, x, 1), lens,
          .03 + .06 * s[7] * s[7], root(al), al, .25 + .7 * fade,
        );
      }
    });
    ice.visible = true;
    iceS.forEach((s, i) => {
      const x = Math.max(0, u - .2 * s[7] * s[7]);
      const live = ss(0, .02, x)
        * (1 - ss(.45 + .6 * s[4], .7 + .6 * s[4], x));
      fly(s, a, x, .7);
      q4.setFromAxisAngle(
        ax.set(s[5] - .5, s[6] - .5, s[7] - .5).normalize(),
        s[8] * 6 + x * (6 + s[2] * 22) * Math.exp(-x),
      );
      ice.setMatrixAt(i, m4.compose(
        a, q4,
        sc.setScalar(Math.max((.08 + .62 * Math.pow(s[8], 4)) * live, 1e-4)),
      ));
    });
    ice.instanceMatrix.needsUpdate = true;
    const s = ss(0, .03, u)
      * Math.exp(-u * 5.5);
    out.waves.push({
      at: world(g0), r: 1.5 + 15 * (1 - Math.exp(-u * 5)),
      bend: .035 * s, dust: .022 * s, thick: 1 + 5 * u,
    });
    lamps.push({
      p: world(g0.clone().addScaledVector(dir, -.5).add(V(-4, -1.5, 5.5))),
      w: 1.0 * ss(0, .03, u) * Math.exp(-u * 4), r: 22,
    });
  }
  // The breach stays lit while the serpent is coming out or going back in.
  lamps.push({
    p: world(g0.clone().addScaledVector(dir, 4).add(V(0, 2.5, 2))),
    w: .8 * (gate.level ?? 1)
      * ss(gate.t0 - .05, gate.t0 + .06, t)
      * (1 - ss(gate.t1 - .1, gate.t1 + .25, t))
      * (.8 + .2 * wob(t, 7)),
    r: 14,
  });
}
