// The spine texture: NS rows, one per sample along the body. Row 0: position + visibility, row 1: tangent +
// radius, row 2: back + hood, row 3: curvature + rattle. The vertex shaders read it with texelFetch.
export const U0 = -3, NS = 1024, U1 = 195;
export const DU = (U1 - U0) / (NS - 1);

// Shared by the vertex shaders and, in serpent-form.js, mirrored on the CPU for the clearance checks.
export const SPINE_GLSL = `
uniform highp sampler2D uSp;
struct Sp { vec3 P, T, B; float vis, r, hood, u; vec4 k; };
Sp spAt(float u) {
  float x = clamp((u - (${U0.toFixed(1)})) / ${DU.toFixed(7)}, 0., ${(NS - 1.001).toFixed(3)});
  int i = int(x); float f = x - float(i);
  vec4 a = mix(texelFetch(uSp, ivec2(i, 0), 0), texelFetch(uSp, ivec2(i + 1, 0), 0), f);
  vec4 b = mix(texelFetch(uSp, ivec2(i, 1), 0), texelFetch(uSp, ivec2(i + 1, 1), 0), f);
  vec4 c = mix(texelFetch(uSp, ivec2(i, 2), 0), texelFetch(uSp, ivec2(i + 1, 2), 0), f);
  Sp s;
  s.P = a.xyz; s.vis = a.w; s.T = normalize(b.xyz); s.r = b.w;
  s.B = normalize(c.xyz); s.hood = c.w; s.u = u;
  s.k = mix(texelFetch(uSp, ivec2(i, 3), 0), texelFetch(uSp, ivec2(i + 1, 3), 0), f);
  return s;
}
// The cross-section at angle a (0 = spine, pi = belly): the spine ridge,
// the long back muscle, the flank, the belly keel and the hood.
vec2 sect(float a, Sp s) {
  float ca = cos(a), sa = sin(a), A = abs(a), r = s.r;
  float form = .11 * exp(-pow(a / .2, 2.))
             + .05 * exp(-pow((A - .58) / .24, 2.))
             - .045 * exp(-pow((A - .98) / .15, 2.))
             + .05 * exp(-pow((A - 2.2) / .17, 2.));
  float push = clamp((ca * s.k.y + sa * s.k.x) * r, -.7, .7);
  float bend = max(push, 0.);
  float fold = bend * (.10 - .16 * pow(abs(sin(s.u * 2.6 + .7 * sin(a * 2.))), .55));
  r *= 1. + form + fold + s.k.z * exp(-pow((A - 1.2) / .62, 2.));
  float w = s.hood, h = w / (w + s.r + 1e-4);
  vec2 q = vec2(sa * 1.04, ca * (ca > 0. ? .97 : .84)) * r;
  q.y *= 1. - .5 * h * smoothstep(.1, .9, abs(sa));
  q.x += sign(sa) * w * pow(abs(sa), .8);
  q.y -= w * (.2 * sa * sa) - .05 * w * h * sin(s.u * 2.2) * smoothstep(.5, 1., abs(sa));
  return q;
}
vec3 skinP(float a, Sp s) {
  vec2 q = sect(a, s);
  return s.P + s.B * q.y + cross(s.T, s.B) * q.x;
}
`;
