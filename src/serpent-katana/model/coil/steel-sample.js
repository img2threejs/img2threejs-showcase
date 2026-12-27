// The two passes that fill the steel skin's uniforms: the body samples (the serpent's spine, its radius and the
// light that runs along it) and the frost samples (the bare line on the steel, from under the tail back).
import { clamp, lerp, ss } from '../lib/math.js';
import { K, LENGTH } from './path.js';

// cm of frost behind the tail.
export const TRAIL = 15;

// The body: BODY_SAMPLES samples from the head to the tail. The first two stand for the head, which lies
// straight ahead of the neck.
export function sampleBody(snake, st, uni) {
  const c = snake.serpent;
  const n = uni.uB.value.length;
  for (let i = 0; i < n; i++) {
    const u = i < 2 ? -7.5 + i * 3.8 : (i - 2) / (n - 3) * 189.5;
    const q = c.at(Math.max(.2, u)), d = u / 192;
    if (u < 0) q.P.addScaledVector(q.T, -u);
    uni.uB.value[i].set(q.P.x * K, q.P.y * K, q.P.z * K,
      q.r * K * (q.vis > .02 ? 1 : 0));
    const run = .32 + .68 * Math.pow(
      Math.max(0, .5 + .5 * Math.sin(u * .16 - snake.own.value * 3.1)), 4);
    uni.uG.value[i] = (.35 + .65 * run) * (.75 + .35 * st.breath) * st.glow
      * (u < 6 ? 1.25 : 1) * (1 - .6 * ss(.7, 1, d)) * q.vis;
  }
}

// The frost: from under the last third of the body back to where it has all melted.
export function sampleFrost(snake, st, uni, p) {
  const tail = st.head - LENGTH;
  const lo = st.in0 ?? -1e9, hi = st.out1 ?? 1e9;
  const n = uni.uF.value.length;
  for (let i = 0; i < n; i++) {
    const x = i / (n - 1), d = lerp(tail + 13, tail - TRAIL, x);
    snake.track.foot(clamp(d, lo, hi), p);
    uni.uF.value[i].set(p.x, p.y, p.z, d < lo || d > hi ? 0
      : ss(0, .3, x) * Math.pow(1 - ss(.38, 1, x), 1.4) * (st.frost ?? 1));
  }
}
