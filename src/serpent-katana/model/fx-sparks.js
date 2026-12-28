// Sparks: born at the line of contact, thrown back and down, slowed by the air,
// bouncing off the serpent's back.
// Drawn in one go a spark is a short streak. Gathered over the shutter, each
// instant draws only its own slice of the flight, brighter in proportion, so the
// instants join into the true path even when the camera swings.
import { V, lerp, ss, rng, bendP, PI } from './lib/math.js';

export function updateSparks(ctx, f, t, lamps, tools) {
  const { sparks, beads, sparkS, lens, a, b, c, v, world, wob } = ctx;
  const { cut, span, gain, root } = tools;
  sparks.begin();
  const rk = f?.sparks;
  let contact = 0, lead = 0;
  if (rk) {
    // The contact point runs from the guard towards the tip as the rake goes on.
    const leadAt = x => lerp(
      rk.s0, rk.s1,
      ss(rk.t0, rk.t0 + (rk.t1 - rk.t0) * .55, x),
    );
    contact = ss(rk.t0, rk.t0 + .1, t)
      * (1 - ss(rk.t1 - .35, rk.t1, t));
    lead = leadAt(t);
    for (const s of sparkS) {
      const born = rk.t0 + s[0] * (rk.t1 - rk.t0);
      const age = t - born;
      const life = .14 + s[1] * s[1] * .85;
      if (age < 0 || age > life) continue;
      const L = leadAt(born);
      const s0 = lerp(rk.s0, L, 1 - Math.pow(s[2], 4));
      const big = s[7] * s[7] * s[7];
      a.copy(bendP(s0, -1.62, (s[3] - .5) * .5));
      v.set(
        -(8 + s[4] * 74),
        -(1 + s[5] * 40) + 24 * (s[8] > .7 ? s[5] : 0),
        (s[6] - .5) * 78,
      );
      const drag = 2.6;
      const floor = a.y - 2.6 - 1.2 * s[8];
      const where = (o, k) => {
        k = Math.max(0, k);
        const e = (1 - Math.exp(-drag * k)) / drag;
        let y = a.y + v.y * e - 95 * k * k * .5;
        // Sparks that stay over the serpent's back leap off it once and slide on;
        // the others fall past.
        if (y < floor && Math.abs(a.z + v.z / drag) < 3.2) {
          y = floor + 2.2 * s[6]
            * Math.sin(Math.min(PI, (floor - y) * .45));
        }
        return o.set(
          a.x + v.x * e, y, a.z + v.z * e,
        );
      };
      const x = age / life;
      const fade = Math.pow(1 - x, 1.2) * (.7 + 2.6 * big);
      const heat = 1 - .75 * x;
      const tail = .010 + .020 * s[7];
      const al = fade * 1.7 * gain(tail);
      sparks.push(
        where(b, age - span(tail)), where(c, age), lens,
        (cut ? .036 : .028) + .046 * big,
        root(al), al, heat,
      );
      // The biggest sparks carry a short, wide, cool glow with them.
      if (big > .3) {
        const g = fade * .07 * gain(tail * .6);
        sparks.push(
          where(b, age - span(tail * .6)), c, lens, .55,
          root(g), g, .1,
        );
      }
    }
  }
  sparks.end();
  // The hot beads at the contact point: a fresh scatter every thirtieth of a second.
  beads.o.visible = contact > .01;
  if (beads.o.visible) {
    const step = Math.floor(t * 30);
    for (let i = 0; i < 220; i++) {
      const q = rng(step * 37 + i * 101 + 3);
      const s0 = lerp(lead, rk.s0, Math.pow(q(), 3.2) * .6);
      a.copy(bendP(s0, -1.64 - q() * q() * .35, (q() - .5) * .5));
      beads.pos.set([a.x, a.y, a.z], i * 3);
      beads.dat.set(
        [contact * (.3 + 1.4 * q()), .07 + .5 * Math.pow(q(), 7)], i * 2,
      );
    }
    beads.dirty();
    lamps.push(
      {
        p: world(bendP(lead - 1, -2.4, .9)),
        w: contact * 3.4 * (.72 + .28 * wob(t, 1)), r: 15,
      },
      {
        p: world(bendP(lead - 9, -2.6, -.8)),
        w: contact * 1.3 * (.7 + .3 * wob(t, 4)), r: 20,
      },
    );
  }
}
