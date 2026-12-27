// The blade's shader, second half: the light it gives off. It runs after the surface, in the same
// scope, so it reads the colour and roughness the surface chose.
import { LK } from './blade-section.js';

export const BLADE_GLOW = `{
  float s_ = vData.x, d_ = vData.y, reg_ = vData.z, across = clamp(vData.w / 1.02, 0., 1.);
  // The mirror-polished upper flat: a studio sweep, bright above the ridge and black at the spine,
  // drifting along the steel as the light or the eye moves past.
  float flat2 = step(.5, reg_) * (1. - step(1.5, reg_));
  float drift = s_ * .082 - uGlint * .055;
  float along = .16 + .8 * pow(max(0., .5 + .5 * sin(drift)), 2.)
    + .55 * pow(max(0., .5 + .5 * sin(drift * 2.7 + 1.9)), 10.);
  totalEmissiveRadiance += uStudio * (1. - win * .9) * vec3(.5, .66, .98) * flat2 * along
    * (pow(1. - across, 2.4) * .55 + .04 * (1. - across));
  totalEmissiveRadiance *= 1. - flat2 * smoothstep(.55, .95, across) * .6 * (1. - win);
  // Crisp ridge line: a hair of light where the two planes meet up.
  float ridgeLine = (1. - smoothstep(0., fwidth(vData.w) * 1.1 + .005, abs(vData.w))) * step(reg_, 1.5);
  totalEmissiveRadiance += uStudio * vec3(.78, .87, 1.) * ridgeLine * (.16 + .45 * along) * (1. - win * .45);
  float yokoteLine = (1. - smoothstep(fwidth(s_) * .5, fwidth(s_) * 1.3 + .004, abs(s_ - ${LK}))) * step(reg_, .5);
  totalEmissiveRadiance += uStudio * vec3(.8, .88, 1.) * yokoteLine * (.14 + .3 * along);
  float lips = isGroove * exp(-pow((abs(gx) - .96) / (.05 + fwidth(gx)), 2.));
  totalEmissiveRadiance += uStudio * vec3(.72, .83, 1.) * lips * (.16 + .42 * along) * mix(.45, 1., step(0., -gx));
  // The lower wall faces up into the light; the bed and the upper wall fall into shadow.
  totalEmissiveRadiance += uStudio * vec3(.42, .55, .85) * isGroove * smoothstep(-.95, -.45, gx)
    * (1. - smoothstep(-.45, .25, gx)) * (.05 + .3 * along);
  // The hardened steel is a mirror too: a soft reflected sweep, never a flat grey stripe.
  float hz = (1. - step(.5, reg_)) * (1. - smoothstep(hl - .02, hl + .01, d_));
  float drift2 = s_ * .13 - uGlint * .09;
  totalEmissiveRadiance += uStudio * vec3(.34, .44, .66) * hz * (.035 + .2 * pow(max(0., .5 + .5 * sin(drift2)), 3.)
    + .07 * pow(max(0., 1. - d_ / max(hl, .1)), 2.));
  // The temper line catches the light as a thin, bright mist.
  totalEmissiveRadiance += uStudio * vec3(.62, .74, 1.)
    * (nioi * (.09 + .42 * sweep) + veil * (.025 + .11 * sweep) + sun * .1 * sweep + ash * .08);
  totalEmissiveRadiance += uStudio * vec3(.84, .91, 1.) * nie * (.1 + 1.5 * smoothstep(.72, 1., tw));
  // The razor edge, and the glint travelling along it.
  float edge = 1. - smoothstep(0., max(fwidth(d_) * 1.15, .006), d_);
  float g1 = exp(-pow((s_ - uGlint) / 1.3, 2.));
  float g2 = exp(-pow((s_ - uGlint) / 8., 2.));
  float g3 = exp(-pow((s_ - uGlint + 31.) / .8, 2.));
  totalEmissiveRadiance += uStudio * vec3(.82, .91, 1.) * edge * (.7 + uGlintK * (3.2 * g1 + .6 * g2 + .7 * g3));
  totalEmissiveRadiance += uStudio * vec3(.72, .83, 1.) * (uGlintK * g1 * .35) * exp(-d_ / .045);
  totalEmissiveRadiance += uStudio * diffuseColor.rgb * .012;
  // Inside the steel.
  vec4 soul = texture2D(uSoulTex, gl_FragCoord.xy / uRes);
  totalEmissiveRadiance += (soul.rgb + inner * (1. - soul.a)) * win;
  // Light spilling from the eye onto the polish around it all.
  {
    float dn_ = d_ - bladeWidth(s_) * .5;
    vec2 de = vec2(s_ - uEyeP.x, (dn_ - uEyeP.y) * 1.2);
    float r2 = dot(de, de), r = sqrt(r2);
    float brush = .85 + .3 * smoothstep(.45, .85, vn(vec3(s_ * 2.6 + dn_ * 1.4, dn_ * 30., 2.)));
    totalEmissiveRadiance += uSpiritCol * uEyeP.z * (exp(-r2 * 3.4) * .05 + exp(-r * 2.2) * .022)
      * brush * (1. - soul.a * win * .85);
    totalEmissiveRadiance += uSpiritCol * uEyeP.z * edge * exp(-r2 * .35) * .8;
  }
  // Serpent-scale light spreading over the steel, then dying away.
  if (uFrost.z > .001) {
    float dn_ = d_ - bladeWidth(s_) * .5;
    vec2 fq = vec2(s_ / .62, dn_ / .42);
    float row = floor(fq.y);
    fq.x += mod(row, 2.) * .5;
    vec2 ff = vec2(fract(fq.x) - .5, fract(fq.y) - .5);
    float ring = abs(length(ff * vec2(1., 1.15)) - .46);
    float aa = clamp(1. - fwidth(fq.x) * 1.5, 0., 1.);
    float scale_ = (1. - smoothstep(0., .07 + fwidth(fq.x), ring)) * aa * step(ff.x, .22);
    float dist = abs(s_ - uFrost.x) + (fb(vec3(s_ * .8, dn_ * 3., 1.)) - .5) * 4.;
    float front = exp(-pow((dist - uFrost.y) / 1.5, 2.));
    float wake = (1. - smoothstep(uFrost.y - .5, uFrost.y + .5, dist)) * exp(-(uFrost.y - dist) / 11.);
    // Real frost: needles branching at sixty degrees, growing out of a field of grains behind the front line.
    vec2 fp = vec2(s_, dn_);
    float nd = 0.;
    for (int i = 0; i < 3; i++) {
      float an = .35 + 1.0472 * float(i), c0 = cos(an), s0 = sin(an);
      vec2 r = vec2(c0 * fp.x + s0 * fp.y, c0 * fp.y - s0 * fp.x);
      float lane = r.y * 3.4 + (vn(vec3(r * 1.1, float(i))) - .5) * 1.2;
      float li = floor(lane), lx = abs(fract(lane) - .5);
      float on = step(.42, h31(vec3(li, float(i), 5.)));
      float barb = abs(fract(r.x * 5.5 + lx * 4.6 * (1. + .5 * h31(vec3(li, 2., 2.)))) - .5);
      float wv = fwidth(r.y) * 3.4;
      float gate_ = smoothstep(.35, .6, vn(vec3(r.x * .9, li * 3.1, float(i) + 9.)));
      nd = max(nd, on * gate_ * max(1. - smoothstep(.02, .06 + wv, lx),
        .7 * (1. - smoothstep(.06, .17 + fwidth(r.x) * 5.5, barb)) * (1. - smoothstep(.12, .42, lx))));
    }
    float gn = h31(vec3(floor(fp * 34.), 2.));
    float rime = smoothstep(.45, .75, fb(vec3(fp * 2.6, 3.))) * (.35 + .65 * gn * gn * gn);
    float cov = clamp(front * 1.4 + wake, 0., 1.3);
    totalEmissiveRadiance += uFrost.z * (mix(uSpiritCol, vec3(.75, .9, 1.1), .55)
      * (nd * (front * 1.5 + wake * .55) + rime * cov * .16)
      + uSpiritCol * (scale_ * (front * .75 + wake * .22) + front * .10));
    totalEmissiveRadiance += uFrost.z * vec3(1.2, 1.4, 1.6) * step(.985, gn) * cov * clamp(1. - fw * 20., 0., 1.);
  }
  // Where the spirit rakes the edge: a line of white hot light.
  if (uRake.y > .001) {
    float k = exp(-pow((s_ - uRake.x) / 2.4, 2.)) + .35 * exp(-max(uRake.x - s_, 0.) / 11.) * step(s_, uRake.x);
    totalEmissiveRadiance += vec3(.8, .92, 1.) * uRake.y * k * (edge * 5. + exp(-d_ / .09) * .9);
  }
  totalEmissiveRadiance += uSpiritCol * max(sf.x * 1.4, 0.) * (isGroove * .5 + edge * .6 + nioi * .5);
}`;
