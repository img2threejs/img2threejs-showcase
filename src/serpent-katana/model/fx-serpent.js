// The light the living serpent carries with it: the two eyes together, and the
// throat once the jaws open.
import { V, ss } from './lib/math.js';

export function updateSerpentLamps(ctx, sp, lamps) {
  if (!ctx.alive) return;
  const { spirit, q4 } = ctx;
  // The eyes' midpoint, pushed 2.6 cm towards the viewer along the head's own x.
  const e = spirit.eyeWorld(0).lerp(spirit.eyeWorld(1), .5)
    .addScaledVector(
      V(1, 0, 0).applyQuaternion(
        spirit.headPivot.getWorldQuaternion(q4),
      ),
      2.6,
    );
  lamps.push({ p: e, w: .16 * (sp.eyeGlow ?? 1), r: 22 });
  lamps.push({
    p: spirit.headPivot.localToWorld(V(3.4, -1.9, 0)),
    w: .5 * (sp.throat ?? 0) * ss(.1, .8, sp.gape ?? 0),
    r: 12,
  });
}
