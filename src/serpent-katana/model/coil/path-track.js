// The closed line the small serpent follows, laid out flat (s against the way round) and then wrapped onto the
// blade. One round: up in long slanting turns, round near the tip, back down between the earlier turns, round
// near the guard, and exactly home again.
import { V, clamp, lerp, ss, PI, TAU, bendP } from '../lib/math.js';
import { foot, over } from './path-skin.js';

// The turn's geometry: cm of blade per turn, the way round the blade, and where the front crossings fall.
export const PITCH = 12.9, AROUND = 9.2;
const PHASE = .4;
// The lateral waves of the crawl, built into the track.
export const WAVES = 19, WAVE = .25;
// Turning places: clear of the collar, short of the yokote.
const S_LOW = 6.1, S_TOP = 61.4;
// Samples of the flat line and of the wrapped track.
const M = 6144, N = M * 2;

export const TRACK = (() => {
  const hyp = Math.hypot(PITCH, AROUND);
  const e = [PITCH / hyp, AROUND / hyp], q = [-e[1], e[0]];
  const gap = AROUND / 2 * e[0], rad = gap / 2;
  const x0 = S_LOW + rad, x1 = S_TOP - rad;
  const y0 = PHASE * AROUND + x0 / PITCH * AROUND;
  const len = (x1 - x0) / e[0], total = 2 * len + 2 * PI * rad;
  // The flat line: two long runs joined by two half-turns, then the waves laid on top.
  const flat = l => {
    l = ((l % total) + total) % total;
    let x, y, dx, dy;
    if (l < len) {
      x = -rad * q[0] + e[0] * l; y = -rad * q[1] + e[1] * l;
      dx = e[0]; dy = e[1];
    } else if (l < len + PI * rad) {
      const a = (l - len) / rad, c = Math.cos(a), s = Math.sin(a);
      x = e[0] * (len + rad * s) - q[0] * rad * c;
      y = e[1] * (len + rad * s) - q[1] * rad * c;
      dx = e[0] * c + q[0] * s; dy = e[1] * c + q[1] * s;
    } else if (l < 2 * len + PI * rad) {
      const m = 2 * len + PI * rad - l;
      x = rad * q[0] + e[0] * m; y = rad * q[1] + e[1] * m;
      dx = -e[0]; dy = -e[1];
    } else {
      const a = (l - 2 * len - PI * rad) / rad, c = Math.cos(a), s = Math.sin(a);
      x = -e[0] * rad * s + q[0] * rad * c;
      y = -e[1] * rad * s + q[1] * rad * c;
      dx = -e[0] * c - q[0] * s; dy = -e[1] * c - q[1] * s;
    }
    // Waves are widest on the long runs and die out in the two turns, which are bends in themselves.
    const mid = l < len + PI * rad ? Math.abs(l - len / 2) : Math.abs(l - (1.5 * len + PI * rad));
    const A = WAVE * (1 - .85 * ss(len / 2 - 6, len / 2 + 1, mid)) * Math.sin(l / total * TAU * WAVES);
    return [x0 + x - dy * A,
      (y0 + y + dx * A) / AROUND];
  };
  // Lay the flat line on the blade: each point is a foot on the skin, lifted by the height a .42 girth needs.
  const p = V(), o = V(), D = [0], S = [];
  const put = (l, v) => {
    const [s, w] = flat(l), f = foot(s, w), h = over(.42);
    S.push([s, w]);
    return bendP(s, f[0] + f[2] * h, f[1] + f[3] * h, v);
  };
  put(0, o);
  for (let i = 1; i <= N; i++) {
    put(i / N * total, p);
    D.push(D[i - 1] + p.distanceTo(o));
    o.copy(p);
  }
  // Resample by true distance along the track, so the body reads it at a constant cm per step.
  const round = D[N];
  const s = new Float64Array(M + 1), w = new Float64Array(M + 1);
  for (let k = 0, i = 1; k <= M; k++) {
    const d = k / M * round;
    while (i < N && D[i] < d) i++;
    const f = clamp((d - D[i - 1]) / (D[i] - D[i - 1] || 1));
    s[k] = lerp(S[i - 1][0], S[i][0], f);
    w[k] = lerp(S[i - 1][1], S[i][1], f);
  }
  return {
    round, s, w, top: (len + PI * rad / 2) / total * round,
  };
})();

export const ROUND = TRACK.round;
// Track distances are taken modulo the round, and always come out positive.
export const wrap = d =>
  ((d % ROUND) + ROUND) % ROUND;
const SW = [0, 0];

// The place on the blade at track distance d: s along it, and the way round.
export function where(d) {
  const x = wrap(d) / ROUND * M;
  const i = Math.min(M - 1, Math.floor(x)), f = x - i;
  SW[0] = lerp(TRACK.s[i], TRACK.s[i + 1], f);
  SW[1] = lerp(TRACK.w[i], TRACK.w[i + 1], f);
  return SW;
}

// The track distance at which a run passes a place s: going up (towards the tip) or down.
export function passing(s, down) {
  let a = down ? TRACK.top + 3 : 3;
  let b = down ? ROUND - 3 : TRACK.top - 3;
  for (let i = 0; i < 40; i++) {
    const m = (a + b) / 2;
    if ((where(m)[0] < s) !== down) a = m;
    else b = m;
  }
  return (a + b) / 2;
}

// The middle of the front face nearest to a track distance, to within a few cm.
export function front(d) {
  let best = d, q = 1e9;
  for (let x = -7; x <= 7; x += .05) {
    const w = where(d + x)[1];
    const f = Math.abs(w - Math.round(w)) + Math.abs(x) * 1e-3;
    if (f < q) { q = f; best = d + x; }
  }
  return best;
}
