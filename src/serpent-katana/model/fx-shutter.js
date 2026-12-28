// How one instant of a gathered shutter sees a trail: it draws only its own slice
// of each flight, brighter in proportion, and nothing at all when the instant is
// unlit. The same three closures serve sparks, dust and the gate's frost.
export function shutterTools(f) {
  const cut = f?.slice;
  return {
    cut,
    span: tail => cut ? Math.min(tail, cut) : tail,
    gain: tail => cut ? Math.max(1, .95 * tail / cut) : 1,
    root: al => cut ? al : 0,
  };
}
