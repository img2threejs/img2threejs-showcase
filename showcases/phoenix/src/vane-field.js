import { MathUtils } from 'three';

// Angular stations and lengths traced on the spread H3.1 wing. The first
// three rows are the leading edge. The remaining rows fan out to the
// individual tips. Use an unwrapped coordinate across the shafts: interpolating
// a wrapped angle on a triangle would invent a stripe between every pair.
const angles = [.164,.222,.278,.336,.387,.434,.488,.536,.585,.651,.694,.739,.787,.829,.884,.918,.965,1.04,1.13,1.23,1.35,1.49,1.62,1.76];
const lengths = [450,566,692,793,775,767,747,727,701,663,620,582,538,486,444,400,332,244,190,168,154,146,141,134];
const { lerp, smoothstep, clamp } = MathUtils;

export function wingCoordinates(x,y,z) {
  const u = 23.33-x*1000, v = 800*Math.abs(z)+600*y-136.67;
  const r = Math.hypot(u,v);
  const a = Math.atan2(u,v);
  // Sweep the middle of each shaft across the span, returning
  // smoothly to its own tip. Use the mirrored span on the left wing.
  const arc = a-.023*Math.sin(Math.PI*clamp((r-355)/448,0,1))*smoothstep(r,340,540);
  let k = 0;
  while (k < angles.length-2 && arc > angles[k+1]) k++;
  const f = (arc-angles[k])/(angles[k+1]-angles[k]);
  const length = lerp(lengths[k],lengths[k+1],clamp(f,0,1));
  const feather = f+k;
  const across = feather-Math.round(feather);
  const fade = smoothstep(r,210,360)*smoothstep(a,.15,.28);
  return { r, feather, across, fade, length, angle: a };
}

export function fitWingVanes(geometry) {
  const { position } = geometry.attributes;
  const field = geometry.attributes.vane;
  for (let i = 0; i < position.count; i++) {
    const z = position.getZ(i);
    if (Math.abs(z) < .126) continue;
    const x = position.getX(i), y = position.getY(i);
    if (x < -.40 || y < .045) continue;
    const { r, feather, length, fade } = wingCoordinates(x,y,z);
    field.setXYZW(i,r,feather,r/length,fade);
  }
  geometry.setAttribute('vane',field);
}
