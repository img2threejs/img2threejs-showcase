// A single keeled scale, seen close: growth lines, keel wear, a chipped rim, wet gloss.
// vS = (across, along, rim, keel), vI = (random, throat, lift, length),
// vCol the coat, vOcc occlusion, vGlow the mark.
export const SCALE_SURF = `{
  float s=vS.x, t=vS.y, rim=vS.z, keel=vS.w, rnd=vI.x, heat=vI.z;
  float px = max(length(fwidth(vS.xy)), 1e-4);
  float near_ = clamp(1. - px * 3.5, 0., 1.);
  float mid = clamp(1. - px * 1.1, 0., 1.);
  vec3 c = vCol;
  float grow = sin((t * 1.15 - s * s * .32) * 46. + rnd * 6.);
  float fine = vn(vec3(s * 9. + rnd * 40., t * 46., rnd * 9.));
  float worn = smoothstep(.35, .95,
    vn(vec3(s * 3. + rnd * 31., t * 4., rnd * 17.)) * .6 + rim * .45 + keel * .35);
  c *= .72 + .4 * t + .22 * (fine - .5) * near_;
  c = mix(c, c * 1.7 + vec3(.010, .014, .02), worn * .55 * mid);
  // Chips: bites taken out of the free edge show pale dry keratin.
  float chip = smoothstep(.62, .72,
    vn(vec3(s * 6. + rnd * 77., t * 5., rnd * 5.)) + rim * .22 - .14)
    * smoothstep(.72, .95, max(abs(s), t)) * step(.55, rnd);
  c = mix(c, vec3(.13, .155, .18), chip * .6 * near_);
  diffuseColor.rgb = c;
  float pit = smoothstep(.62, .9, vn(vec3(s * 13. + rnd * 19., t * 15., rnd * 23.)));
  normal = bumpN(normal,
    (grow * .0022 + fine * .0055 - pit * .006 - chip * .014) * near_ * vI.w);
  roughnessFactor = mix(.3, .46, rnd) + .16 * worn - .05 * keel
    + chip * .3 + .1 * (1. - mid);
  gOcc = vOcc * mix(.16, 1., smoothstep(-.02, .5, t))
    * mix(1., .62, smoothstep(.7, 1., abs(s)) * (1. - t * .5));
  gIri = .13 * (1. - chip);
  // Looking down the throat, the first scales of the neck are flesh in the dark, not armour.
  diffuseColor.rgb = mix(diffuseColor.rgb, cFlesh * .22, vI.y);
  gOcc *= 1. - .9 * vI.y;
  roughnessFactor = mix(roughnessFactor, .7, vI.y);
  // Light escaping from below runs around the edges of the marked scales.
  gGlow = (cIce * vGlow * (pow(rim,9.)*.55*smoothstep(.25,.8,vn(vec3(s*5.+rnd*40.,t*6.,rnd*8.)))
      + .012 + .34*pow(1.-smoothstep(-.02,.42,t),2.)) * uRage
    + cHot * heat * heat * (1.2 + 2. * rim)) * (1. - vI.y);
}`;
