// The colours and patterns shared by every serpent material: the coat of the body, the palette it is
// tinted with, and the slow pulse of light that runs along the marks.
// The coat: blue-black ground, steel saddles with dark borders, side diamonds.
// It returns x = lightness, y = glow line, z = pale fleck.
export const COAT = `
vec3 coat(float u, float a) {
  float A = abs(a), w = 6.2832 * u / 12.5;
  float n = vn(vec3(u * .35, a * 1.4, 3.)) - .5;
  float sad = A - (.66 + .36 * cos(w) + n * .22);
  float dia = abs(A - 1.62 - .1 * n) - (.34 * max(0., -cos(w)) + .02);
  float d = min(sad, dia);
  float tone = smoothstep(.06, -.1, d) * .75 + smoothstep(.16, .34, d) * .2;
  float line = exp(-pow(d / .045, 2.));
  return vec3(tone, line, smoothstep(.03, .1, d) * smoothstep(.2, .12, d));
}
`;

export const PALETTE = `
const vec3 cInk = vec3(.0055, .0085, .017);
const vec3 cGround = vec3(.013, .021, .038);
const vec3 cSteel = vec3(.044, .064, .098);
const vec3 cPale = vec3(.15, .20, .27);
const vec3 cIce = vec3(.16, .52, 1.25);
const vec3 cHot = vec3(.75, 1.25, 1.7);
const vec3 cFlesh = vec3(.080, .027, .030);
`;

// The coat's three channels as a colour: steel light, ink borders, a pale fleck on some scales.
export const COAT_COL = `
vec3 coatCol(vec3 k, float a, float rnd) {
  vec3 c = mix(cGround, cSteel, k.x);
  c = mix(c, cInk, k.y * .75);
  c = mix(c, cPale, k.z * .55 * step(.35, rnd));
  c = mix(c, cPale * .55, smoothstep(1.75, 2.3, abs(a)) * .6);
  return c * (.84 + .32 * rnd);
}
`;

// The light that runs along the marks: a slow wave with a sharp crest.
export const PULSE = 'float pulse(float u){return .32+.68*pow(max(0.,.5+.5*sin(u*.16-uTime*3.1)),4.);}';

// The varyings the scale surface reads: the scale's own (across, along, rim, keel), its randoms, its colour.
export const SCALE_VARY = 'varying vec4 vS,vI;varying vec3 vCol;varying float vOcc,vGlow;';

// The growing edge: a scale or a horn appears out of the dark as uForm rises,
// and glows white at the rim. It needs vL (the local position) and uForm.
export const FORM = `{float n=vn(vL*2.6)*.85+.1, e=uForm-n;
  if(e<0.)discard;
  gGlow+=cHot*smoothstep(.09,0.,e)*step(uForm,.985)*2.6;}`;
