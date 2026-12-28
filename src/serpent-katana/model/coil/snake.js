// The young serpent: the same living creature as the great one, built by the very same code at a quarter of the
// size, with its own fixed seed, short horns and a low crest. It is posed from one number: time.
import { TAU } from '../lib/math.js';
import { createSerpent, radius } from '../god/serpent.js';
import { K, PERIOD, STOPS, createTrack, headAt, timeAt } from './path.js';
import { patchSerpentMaterials, shortenHorns } from './snake-materials.js';
import { stopAct, tongueFlick } from './snake-acting.js';

const SEED = 2033, CREST = .5, HORNS = .55;
const BREATHS = 6;
// The light that runs along it breathes this many times in one round.
export const breathe = t =>
  .5 + .5 * Math.sin(t / PERIOD * TAU * BREATHS);

export function createSnake(parent) {
  const c = createSerpent({ seed: SEED, detail: 26 });
  const M = c.M, own = { value: 0 }, lift = { value: 1.2 };
  patchSerpentMaterials(M, own, lift);
  // A low crest, and horns drawn in: a young serpent, not the god.
  c.group.traverse(o => {
    if (!o.isMesh) return;
    if (o.material === M.spine) {
      const a = o.geometry.attributes.iA.array;
      for (let i = 2; i < a.length; i += 4) a[i] *= CREST;
    }
    if (o.material === M.horn) o.geometry = shortenHorns(o.geometry, HORNS);
  });
  c.group.scale.setScalar(K);
  c.group.visible = false;
  parent.add(c.group);

  const track = createTrack();
  const stops = STOPS.map(d => timeAt(d));
  return {
    serpent: c, track, own, lift, K,
    // s: {t: its own time in seconds, head, in0, out1: track distances in cm, still: 0..1 mutes the acting, glow}
    update(s) {
      const x = ((s.t % PERIOD) + PERIOD) % PERIOD;
      const head = s.head ?? headAt(s.t);
      const w = x * TAU / PERIOD;
      const b = breathe(x);
      const calm = 1 - (s.still ?? 0);
      const a = {
        lift: .05 + .03 * Math.sin(w * 13),
        turn: .05 * Math.sin(w * 9),
        tongue: 0, on: 0,
      };
      stops.forEach((m, i) => {
        const q = stopAct(((x - m + PERIOD * 1.5) % PERIOD) - PERIOD / 2, i ? -1 : 1);
        a.lift += q.lift * calm;
        a.turn += q.turn * calm;
        a.tongue = Math.max(a.tongue, q.tongue * calm);
        a.on = Math.max(a.on, q.on * calm);
      });
      // Two quick tastes on the way, well away from the stops and from the join.
      for (const m of [PERIOD * .14, PERIOD * .56]) {
        a.tongue = Math.max(a.tongue, .8 * calm * tongueFlick(x - m));
      }
      track.pose({
        head, lift: a.lift, turn: a.turn, in0: s.in0, out1: s.out1,
      });
      own.value = w * BREATHS / 3.1;
      const glow = s.glow ?? 1;
      c.update({
        path: track, head: head / K, time: w * 10,
        in0: s.in0 === undefined ? -1e9 : s.in0 / K,
        out1: s.out1 === undefined ? undefined : s.out1 / K,
        sway: 0, wave: 0, coil: 0, flare: .05, rattle: 0, throat: 0,
        gape: .02 + .05 * a.tongue, fang: 0, tongue: 0, slit: .62 - .2 * a.on,
      });
      c.head.pose({
        gape: .02 + .05 * a.tongue, fang: 0, tongueOut: a.tongue, time: w * 5,
      });
      c.uni.uRage.value = (1.25 + .75 * b) * glow;
      c.uni.uEye.value = (1.9 + .5 * b) * glow;
      c.group.visible = true;
      return {
        head, breath: b, glow, in0: s.in0, out1: s.out1,
      };
    },
    hide() { c.group.visible = false; },
    radius: u => radius(u) * K,
  };
}
