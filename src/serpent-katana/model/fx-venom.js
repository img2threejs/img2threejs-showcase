// Venom: threads of light drawn out between fang and jaw. They sag, thin in the
// middle and let go drop by drop.
import { V, ss, rng, PI } from './lib/math.js';

export function updateVenom(ctx, sp, t, lamps) {
  const { shed, lens, inv, spirit } = ctx;
  const drool = ctx.alive
    ? ss(.3, .7, sp.gape ?? 0) * ss(.4, .9, sp.fang ?? 0)
    : 0;
  if (drool <= .01) return;
  const jaw = spirit.head.jaw.children[0];
  const q = rng(77);
  const down = V(0, -1, 0);
  for (let i = 0; i < 5; i++) {
    const side = i % 2;
    const z0 = (side ? -1 : 1) * (.35 + .5 * q());
    const A = spirit.fangWorld(side).applyMatrix4(inv);
    const B = jaw.localToWorld(V(5.6 + 2.2 * q(), -.62, z0))
      .applyMatrix4(inv);
    const sag = .5 + 1.1 * q();
    const torn = q() < .45;
    const N = 18;
    let prev = A.clone();
    if (i > 1) {
      A.lerp(
        spirit.head.fangs[side].localToWorld(V(0, 0, 0)).applyMatrix4(inv),
        .02 + .03 * q(),
      );
    }
    prev.copy(A);
    const span = torn ? .30 + .16 * q() : 1;
    for (let j = 1; j <= N; j++) {
      const x = j / N * span;
      const p = A.clone().lerp(B, x)
        .addScaledVector(down, sag * Math.sin(PI * x) * .5)
        .add(V(
          .05 * Math.sin(t * 9 + i + x * 5), 0,
          .05 * Math.sin(t * 7 + i * 2 + x * 4),
        ));
      // Torn threads thin towards their end; whole ones bulge in the middle.
      const thin = torn
        ? 1 - .75 * j / N
        : .35 + .65 * Math.pow(Math.abs(2 * x - 1), 1.6);
      const al = drool * thin * .5;
      shed.push(prev, p, lens, .018 + .036 * thin, al, al, .55);
      prev = p;
    }
    if (torn) {
      const e = prev.clone().addScaledVector(down, .16);
      shed.push(prev, e, lens, .11, drool * .8, drool * .3, .8, .05);
    }
  }
}
