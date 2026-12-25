// Mechanical timeline: every moving part as a pure function of action 0..1.
// Each move eases out over its own window and eases back over a later window.
import { U } from './weapon-mat.js';
import { ss } from './weapon-geo.js';

const PI = Math.PI;
// [out start, out end, back start, back end] in action 0..1.
const COCK_WINDOW = [.02, .13, .89, .96];
const SWING_WINDOW = [.13, .33, .68, .87];
const SLIDE_WINDOW = [.32, .47, .53, .68];
const SPIN_WINDOW = [.20, .47, .53, .80];
const HAMMER_COCK = .62, TRIGGER_SLIDE = .03;
const CRANE_SWING = 1.68, CYLINDER_FOLLOW = .3;
const CARTRIDGE_OUT = .27, CARTRIDGE_WOBBLE = .05, CARTRIDGE_WOBBLE_RATE = 2.4;
const JAW_REST = .20, JAW_HEAT = .30, JAW_HEAT_POWER = .8;
const JAW_TREMOR = .012, JAW_TREMOR_RATE = 9;
const HEAT_STEP = .002;

const phase = ([a, b, c, d], x) => ss(a, b, x) - ss(c, d, x);

export function createTimeline({ hammer, frameParts, crane, cylinderParts, head, neckPose }) {
  let lastHeat = -1;
  return (time, { heat, action, glow = heat }) => {
    U.uHeat.value = glow;
    U.uTime.value = time;
    const cock = phase(COCK_WINDOW, action);   // hammer cocks, trigger slides
    const out = phase(SWING_WINDOW, action);   // crane swings the cylinder out
    const pop = phase(SLIDE_WINDOW, action);   // cartridges slide backwards
    const spin = ss(SPIN_WINDOW[0], SPIN_WINDOW[1], action) + ss(SPIN_WINDOW[2], SPIN_WINDOW[3], action);
    hammer.rotation.z = cock * HAMMER_COCK;
    frameParts.trigger.position.x = -cock * TRIGGER_SLIDE;
    crane.rotation.x = out * CRANE_SWING;
    cylinderParts.g.rotation.x = spin * PI * 2 + out * CYLINDER_FOLLOW;
    cylinderParts.cart.forEach((c, i) => { c.position.x = c.userData.x - pop * (CARTRIDGE_OUT + CARTRIDGE_WOBBLE * Math.sin(i * CARTRIDGE_WOBBLE_RATE)); });
    head.jaw.rotation.z = -(JAW_REST + JAW_HEAT * Math.pow(heat, JAW_HEAT_POWER) + JAW_TREMOR * heat * Math.sin(time * JAW_TREMOR_RATE));
    if (Math.abs(heat - lastHeat) > HEAT_STEP) { neckPose(heat); lastHeat = heat; }
  };
}
