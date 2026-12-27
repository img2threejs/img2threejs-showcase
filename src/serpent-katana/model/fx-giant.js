// The god rising behind the sword: its eyes, and the mist it stands in.
export function updateGiant(ctx, f, t, out, lamps) {
  const g = ctx.giant.update(f?.god, t);
  if (g) {
    const k = f.god.k;
    g.eyes.forEach(p => lamps.push({
      p, w: .8 * (f.god.eyes ?? k), r: 30,
    }));
    // The mist volume, its radius, and the face it is torn open around.
    out.god = [
      g.head.x, g.head.y - 20, g.head.z - 34,
      .026 * Math.max(k, f.god.fog ?? 0),
    ];
    out.godR = 64;
    out.face = [g.head.x - 2, g.head.y + 5, g.head.z + 34, 34];
  }
}
