// The GLSL chunks shared by every patched material: value noise, the spirit light and the moving lamps.
// All noise is in object space, in centimetres, so it sticks to the part as it moves.

// How many view-space samples of the serpent's spine the spirit light is built from.
export const SPINE_N = 14;

// A hash, a trilinear value noise and four octaves of it.
export const NOISE = `
float h31(vec3 p) {
  p = fract(p * .3183099 + vec3(.1, .17, .23));
  p *= 17.;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float vn(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(
    mix(mix(h31(i), h31(i + vec3(1, 0, 0)), f.x),
        mix(h31(i + vec3(0, 1, 0)), h31(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(h31(i + vec3(0, 0, 1)), h31(i + vec3(1, 0, 1)), f.x),
        mix(h31(i + vec3(0, 1, 1)), h31(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
float fb(vec3 p) {
  float a = .5, s = 0.;
  for (int i = 0; i < 4; i++) { s += a * vn(p); p = p * 2.03 + 1.7; a *= .5; }
  return s / .9375;
}
`;

// The spirit light: a soft wash plus a glossy reflection of the glowing body.
// Each spine segment is a view-space point with a strength; the mirror ray is tested against every segment.
export const SPIRIT = `
uniform vec4 uSpine[${SPINE_N}];
uniform vec3 uSpiritCol;
// x: the soft wash, y: the glossy reflection of the glowing body (the mirror ray's closest approach to each segment).
vec2 spiritField(vec3 P, vec3 N, float gloss) {
  vec3 Rr = reflect(normalize(P), N);
  vec2 o = vec2(0.);
  for (int i = 0; i < ${SPINE_N - 1}; i++) {
    vec4 A = uSpine[i], B = uSpine[i + 1];
    float w = min(A.w, B.w);
    if (w <= 0.) continue;
    vec3 u = B.xyz - A.xyz, w0 = A.xyz - P;
    float b = dot(Rr, u), c = dot(u, u), d = dot(Rr, w0), e = dot(u, w0);
    float s = clamp((b * d - e) / max(c - b * b, 1e-3), 0., 1.);
    vec3 q = w0 + u * s;
    float r2 = dot(q, q);
    vec3 L = q * inversesqrt(r2 + 1e-4);
    o.y = max(o.y, w * pow(max(dot(Rr, L), 0.), gloss) / (1. + r2 / 500.));
    float h = clamp(-e / max(c, 1e-3), 0., 1.);
    vec3 m = w0 + u * h;
    float m2 = dot(m, m);
    o.x = max(o.x, w * (.3 + .7 * max(dot(N, m * inversesqrt(m2 + 1e-4)), 0.)) / (1. + m2 / 55.));
  }
  return o;
}
`;

// How many moving lamps the shader loop unrolls over.
export const FLASH_N = 8;

// The moving lamps: eyes, sparks, lightning, the blow. x is diffuse, y is gloss.
export const FLASH_GLSL = `
uniform vec4 uFlash[${FLASH_N}];
uniform float uFlashR[${FLASH_N}];
uniform vec3 uFlashCol;
vec2 flashAt(vec3 P, vec3 N, float rough) {
  vec2 o = vec2(0.);
  vec3 Vv = normalize(-P);
  float g = mix(140., 6., sqrt(clamp(rough, 0., 1.)));
  for (int i = 0; i < ${FLASH_N}; i++) {
    float w = uFlash[i].w;
    if (w <= 0.) continue;
    vec3 L = uFlash[i].xyz - P;
    float d2 = dot(L, L);
    L *= inversesqrt(d2 + 1e-4);
    float nl = max(dot(N, L), 0.), f = w / (1. + d2 / uFlashR[i]);
    o.x += f * nl;
    o.y += f * nl * pow(max(dot(N, normalize(L + Vv)), 0.), g) * (g * .1 + .6);
  }
  return min(o, vec2(9.));
}
`;
