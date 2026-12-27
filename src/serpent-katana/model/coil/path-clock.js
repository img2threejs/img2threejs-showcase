// The clock of the crawl: it eases along, surges a little with every wave, and twice a round it stops to look
// and to taste the air. The table maps track distance to time and back, so one round closes exactly.
import { clamp, lerp, PI, TAU } from '../lib/math.js';
import { PERIOD } from './path-size.js';
import { ROUND, TRACK, WAVES, wrap, front } from './path-track.js';

// The two stops: track distances, and how long each lasts (s).
export const STOPS = [front(TRACK.top - 17), front(TRACK.top + ROUND * .27)];
export const HALT = [1.9, 1.5];

const CLOCK = (() => {
  const n = 9600, t = new Float64Array(n + 1);
  // How long the crawl rests at a stop: a Gaussian in track distance.
  const rest = (d, i) => {
    const x = wrap(d - STOPS[i] + ROUND / 2) - ROUND / 2;
    return HALT[i] / (.8 * Math.sqrt(PI)) * Math.exp(-((x / .8) ** 2));
  };
  for (let i = 1; i <= n; i++) {
    const d = (i - .5) / n * ROUND;
    const v = 1 + .13 * Math.sin(d / ROUND * TAU * WAVES * 2 + 1) + .16 * Math.sin(d / ROUND * TAU * 3 + 2);
    t[i] = t[i - 1] + ROUND / n * (.118 / v + rest(d, 0) + rest(d, 1));
  }
  const k = PERIOD / t[n];
  for (let i = 0; i <= n; i++) t[i] *= k;
  return { n, t };
})();

// Track distance at time t: one whole round per PERIOD, and the round repeats exactly.
export function headAt(time) {
  const r = Math.floor(time / PERIOD), x = time - r * PERIOD;
  const { n, t } = CLOCK;
  let a = 0, b = n;
  while (b - a > 1) {
    const m = (a + b) >> 1;
    if (t[m] <= x) a = m; else b = m;
  }
  return (r + (a + clamp((x - t[a]) / (t[b] - t[a]))) / n)
    * ROUND;
}

// Time at track distance d: the inverse of headAt, read off the same table.
export function timeAt(d) {
  const r = Math.floor(d / ROUND), x = (d / ROUND - r) * CLOCK.n;
  const i = Math.min(CLOCK.n - 1, Math.floor(x));
  return r * PERIOD + lerp(CLOCK.t[i], CLOCK.t[i + 1], x - i);
}
