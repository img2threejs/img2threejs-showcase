// The cord and the jade ring hung from it, as two linked pendulums driven by the hammer: they lag the
// wind-up, trail the blow, whip when the face stops dead and settle. Stepped once over the whole film,
// so every frame is still a pure function of time.
import { swingAt, onHammer, T, DURATION } from './film.js';
import { clamp, V } from './lib/math.js';

const RATE = 240, GRAVITY = 72;
// local angle limits about the hammer: negative runs into the shaft, past the upper one into the head
const LIMIT = [-.08, .92];
const breeze = t => .9 * Math.sin(t * 1.7) + .55 * Math.sin(t * 3.1 + 1.3);
export const sway = t => [.035 * Math.sin(t * 1.7) + .018 * Math.sin(t * 3.1 + 1.3), .05 * Math.sin(t * 1.7 - 1.1) + .03 * Math.sin(t * 4.2)];

export function createRing(pivot, eye) {
  const arm = eye.clone().sub(pivot), L1 = arm.length(), L2 = .24, rest = Math.atan2(arm.y, arm.x), down = -Math.PI / 2;
  const n = Math.ceil(DURATION * RATE) + 2, out = new Float32Array(n * 2);
  const A = onHammer(pivot, 0), B = A.clone().add(arm), C = B.clone().add(V(0, -L2, 0)), Bv = V(), Cv = V(), was = V();
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    // time all but stops for the held breath and for the hit-stop
    const slow = (t >= T.hold && t < T.blow) || (t >= T.hit && t < T.stop) ? .08 : 1, h = slow / RATE;
    const a = swingAt(t).a, anchor = onHammer(pivot, t);
    A.copy(anchor);
    const step = (p, v, gx, gy, drag) => { was.copy(p); v.x += gx * h; v.y += gy * h; v.multiplyScalar(Math.exp(-drag * h)); p.addScaledVector(v, h); return was.clone(); };
    const B0 = step(B, Bv, Math.cos(rest) * GRAVITY + breeze(t), Math.sin(rest) * GRAVITY, 1.5);
    const C0 = step(C, Cv, breeze(t + .4) * 1.6, -GRAVITY, 2.2);
    // the cord is taut from its ring on the hammer, and may not swing into the steel
    let phi = Math.atan2(B.y - A.y, B.x - A.x) - rest - a;
    phi = Math.atan2(Math.sin(phi), Math.cos(phi));
    const held = clamp(phi, ...LIMIT), at = held + a + rest;
    B.set(A.x + Math.cos(at) * L1, A.y + Math.sin(at) * L1, 0);
    Bv.copy(B).sub(B0).divideScalar(h);
    const c = C.clone().sub(B).setZ(0);
    let psi = Math.atan2(c.y, c.x) - down - held - a;
    psi = Math.atan2(Math.sin(psi), Math.cos(psi));
    const bent = clamp(psi, -.42, 1.3), to = bent + held + a + down;
    C.set(B.x + Math.cos(to) * L2, B.y + Math.sin(to) * L2, 0);
    Cv.copy(C).sub(C0).divideScalar(h);
    out[i * 2] = held; out[i * 2 + 1] = bent;
  }
  // [cord about its pivot, ring about the cord's eye], in the hammer's own space
  return t => {
    const x = clamp(t * RATE, 0, n - 2), i = x | 0, f = x - i;
    return [0, 1].map(k => out[i * 2 + k] * (1 - f) + out[i * 2 + 2 + k] * f);
  };
}
