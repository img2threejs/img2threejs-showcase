// The blade's shader, first half: the uniforms it borrows from the page, two small helpers, and the
// surface colour and roughness. The chunks are spliced into the patched physical material.
import { LK, W0, W1 } from './blade-section.js';

export const BLADE_DECL = `
uniform sampler2D uSoulTex;
uniform vec2 uRes;
uniform vec3 uCamObj;
uniform vec4 uEyeP, uRake, uFrost;
`;

export const BLADE_FN = `
// The temper line's height across the blade at s: a wandering wave, flattening at the yokote.
float temperLine(float s, float d) {
  float w1 = fb(vec3(s * .31, 1., 2.)), w2 = fb(vec3(s * .9, 5., 1.));
  float h = .7 + (w1 - .5) * .36
    + .105 * sin(s * 2.15 + w1 * 9.)
    + .055 * sin(s * 5.3 + w2 * 7.) * smoothstep(.35, .65, vn(vec3(s * .4, 9., 1.)))
    + (fb(vec3(s * 6., d * 7., 1.)) - .5) * .075
    + (vn(vec3(s * 19., d * 24., 4.)) - .5) * .022;
  return mix(h, .52, smoothstep(${LK - 1.1}, ${LK + .3}, s));
}
// The width of the blade at s, for the shader's own geometry-free maths.
float bladeWidth(float s) {
  return mix(${W0}, ${W1}, clamp(s / ${LK}, 0., 1.));
}
`;

export const BLADE_SURFACE = `
float s = vData.x, d = vData.y, reg = vData.z, rd = vData.w;
float wdt = bladeWidth(s), nMid = d - wdt * .5;
float fw = max(fwidth(d), 1e-4);
float fine = clamp(1. - fw * 11., 0., 1.);
float finer = clamp(1. - fw * 34., 0., 1.);
float isJi = 1. - step(.5, reg);
float isGroove = step(1.5, reg) * (1. - step(2.5, reg));
vec3 Vv = normalize(vViewPosition);
float NdV = clamp(dot(normal, Vv), 0., 1.);
vec3 rf = reflect(-Vv, normal);
// Light raking across the steel: it follows the view and drifts with the glint.
float sweep = pow(max(0., .5 + .5 * sin(s * .23 - uGlint * .13 + d * .9 + rf.x * 3.2)), 3.);
float hl = temperLine(s, d);
float hard = (1. - smoothstep(hl - fw, hl + fw, d)) * isJi;
float below = max(hl - d, 0.);
float nioi = exp(-pow((d - hl) / (.016 + fw * .9), 2.)) * isJi;
float veil = exp(-below / .085) * hard * smoothstep(.25, .75, fb(vec3(s * 5.5, d * 11., 2.)));
// Activity: fingers reaching for the edge, and fine streaks drifting along it.
float ash = pow(max(0., sin(s * 6.1 + fb(vec3(s * 2.3, 2., 3.)) * 19. + d * 9.)), 8.)
  * smoothstep(.0, .05, below)
  * (1. - smoothstep(.05, .22 + .2 * vn(vec3(s * 2.1, 1., 1.)), below))
  * smoothstep(.55, .8, vn(vec3(s * .9, 4., 4.))) * hard * .6;
float sun = smoothstep(.7, .86, vn(vec3(s * 1.7 + d * 2., d * 42. + fb(vec3(s * .8, d * 3., 1.)) * 5., 3.)))
  * hard * smoothstep(.04, .14, below) * smoothstep(.1, .2, d) * fine;
// Hada: fine flowing grain, only seen where light grazes the steel.
vec2 p = vec2(s * .55, d * 3.1);
float wp = fb(vec3(p * .75, 4.)) * 3.6 + fb(vec3(p * 2.1, 8.)) * 1.25 + fb(vec3(p * 6., 2.)) * .3;
float gr = abs(fract((p.y + wp) * 3.6) - .5) * 2.;
// Close to the lens the folded layers show plainly: burl and flowing wood grain, broad and fine lines.
float mac = clamp(1. - fw * 60., 0., 1.);
float gr2 = abs(fract((p.y * 1.3 + wp * 1.2) * 8.5 + fb(vec3(p * 9., 6.)) * .8) - .5) * 2.;
float graze = clamp(.08 + .34 * mac + sweep * .9 + pow(1. - NdV, 2.) * 1.6, 0., 1.);
float grain = (smoothstep(.55, 1., gr) - .26 + (smoothstep(.5, 1., gr2) - .3) * .55 * mac)
  * finer * graze * isJi * (1. - hard) * (1. + .9 * mac);
float cloud = fb(vec3(s * .35, d * 1.6, 2.)) - .5;
vec3 ji = vec3(.135, .166, .235) * (1. + grain * 1.15 + cloud * .3);
vec3 ha = vec3(.27, .31, .40) * (1. + cloud * .22 + (fb(vec3(s * 11., d * 19., 3.)) - .5) * .3 * finer);
vec3 flatc = vec3(.2, .235, .31) * (1. + (fb(vec3(s * .8, d * 26., 6.)) - .5) * .16 * finer);
vec3 col = mix(flatc, ji, isJi);
col = mix(col, ha, hard);
col = mix(col, vec3(.82, .87, .95), clamp(nioi * .85 + veil * .5 + ash * .55 + sun * .45, 0., 1.));
// Nie: tiny crystals along the temper line, winking as the view moves.
vec2 q = vec2(s, d) / .034, id = floor(q);
float hh = h31(vec3(id, 1.));
vec2 centre = .25 + .5 * vec2(h31(vec3(id, 2.)), h31(vec3(id, 3.)));
float tw = fract(hh * 13.7 + dot(Vv, vec3(19., 13., 7.)) + uGlint * .21);
float nie = step(.6, hh) * (1. - smoothstep(.07, .27, length(fract(q) - centre)))
  * exp(-pow((d - hl + .02) / .07, 2.)) * isJi * clamp(1. - fw * 19., 0., 1.);
col = mix(col, vec3(1.), nie * .5);
// Groove: a true channel, shaded down into its bed, with two crisp lips above it.
float gx = (rd / max(.34 * wdt, .01) - .5) / .30;
float gin = 1. - smoothstep(.72, 1., abs(gx));
col *= 1. - isGroove * gin * (.72 + .2 * smoothstep(-.2, .9, gx));
float rough = mix(.055, .075 + max(grain, 0.) * .22, isJi);
rough = mix(rough, .095, hard);
rough = mix(rough, .42, nioi * .75);
rough = mix(rough, .3, veil * .5);
rough = mix(rough, .46, isGroove);
// The window into the steel: under the polish the metal turns to deep clear ice.
float win = smoothstep(2.40, 4.30, s) * (1. - smoothstep(12.80, 17.40, s))
  * smoothstep(hl + .015, hl + .2, d) * (1. - smoothstep(wdt - .16, wdt - .015, d)) * (1. - step(2.5, reg));
vec3 inner = vec3(0.);
if (win > .001) {
  vec3 Vo = normalize(uCamObj - vObj);
  float th = (s - 22.) / 360., c = cos(th), sn = sin(th);
  vec3 Vs = vec3(Vo.x * c + Vo.y * sn, -Vo.x * sn + Vo.y * c, Vo.z);
  vec2 slope = -Vs.xy / max(abs(Vs.z), .28);
  vec2 P = vec2(s, nMid);
  // Frozen planes at three depths: fracture threads, drifting veils and far motes.
  vec2 a = P + slope * .16, b = P + slope * .55, e = P + slope * 1.25;
  float cr = abs(fb(vec3(a.x * 1.15 + a.y * .6, a.y * 2.6 - a.x * .25, 7.)) - .5);
  float crack = (1. - smoothstep(0., .012 + fw * 2., cr)) * smoothstep(.5, .75, vn(vec3(a * 1.7, 3.)));
  float mist = smoothstep(.42, .8, fb(vec3(b.x * .75 - uTime * .11, b.y * 2.1 + uTime * .05, 1.)));
  vec2 eq = e / .19, eid = floor(eq);
  float eh = h31(vec3(eid, 9.));
  float mote = step(.86, eh)
    * (1. - smoothstep(.05, .28, length(fract(eq) - .3 - .4 * vec2(h31(vec3(eid, 4.)), h31(vec3(eid, 5.))))))
    * (.4 + .6 * sin(uTime * 1.3 + eh * 40.));
  float live = .25 + .75 * uEyeP.w;
  inner = vec3(.006, .026, .066) * (.35 + 1.3 * smoothstep(-.9, .9, b.y)) * (.5 + .8 * mist) * live
    + vec3(.12, .34, .62) * crack * .16
    + vec3(.22, .5, .95) * max(mote, 0.) * .16 * live * clamp(1. - fw * 9., 0., 1.);
}
col = mix(col, vec3(.026, .037, .064), win);
rough = mix(rough, .03, win);
diffuseColor.rgb = col;
roughnessFactor = clamp(rough, .025, 1.);
metalnessFactor = 1. - nioi * .18 - veil * .1;
`;
