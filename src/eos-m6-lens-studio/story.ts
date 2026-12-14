import { chapter, marks, assemblyLength, lastAssemblyShot } from './assembly-plan';
import { type Pose } from './rig';
import { type Lens, type Point, type Keypad, keys, optics, mix, ease, between, clamp } from './parts';
import type { Look } from './composition';

export const storyLength = 83;
export const exposureTime = 73.57;
const cuts: [number, string][] = [
  [41, 'Align & mount'],
  [44, 'Lens release'],
  [47.4, 'Battery & SD card'],
  [54.3, 'Microphone & USB'],
  [57.7, 'HDMI & remote'],
  [61, 'Pop-up flash'],
  [64.5, 'Power & mode'],
  [67.9, 'Rear controls'],
  [70.36, 'Manual focus'],
  [72.3, 'Take a photograph'],
  [74, 'Image playback'],
  [77.6, 'Fine details'],
  [81, 'EOS M6'],
];
export const storyStops = [...marks.slice(0, -1), ...cuts.map((c) => c[0])];
export function titleAt(t: number) {
  if (t < assemblyLength) return chapter(t);
  return cuts.filter(([s]) => s <= t).slice(-1)[0][1];
}
export type Framing = { target: Point; width: number; height: number; weight: number };
type Cue = [
  time: number,
  x: number,
  y: number,
  z: number,
  yaw: number,
  pitch: number,
  width: number,
  height: number,
];
/** One time source drives mechanical contacts, framing, the actual shutter,
 * playback and captions. Sampling a cue in reverse has no side effects. */
export function story(
  p: Pose,
  lens: Lens,
  time: number,
  home: Look,
  reduced: boolean,
): Framing | undefined {
  const t = clamp(time, 0, storyLength);
  p.tilt = 0;
  p.mount = 0;
  if (t < lastAssemblyShot) return;
  const move = (a: number, b: number) => (reduced ? +(t >= (a + b) / 2) : ease(between(t, a, b)));
  const pulse = (a: number, b: number, c: number, d: number) => move(a, b) - move(c, d);
  const linear = (a: number, b: number) => (reduced ? move(a, b) : between(t, a, b));
  p.mount = linear(41.75, 42.95) - linear(44.73, 45.92) + linear(46.02, 47.22);
  p.release = pulse(44.37, 44.69, 45.28, 45.62);
  p.door = pulse(48.71, 50.09, 53.11, 54.19);
  p.cell = pulse(50.19, 51.12, 51.69, 52.39);
  p.card = pulse(51.91, 52.39, 52.64, 53.02);
  p.audio = pulse(55.29, 56.02, 56.99, 57.53);
  p.remote = pulse(58.76, 59.31, 60.24, 60.84);
  p.flash = pulse(62.03, 62.72, 63.76, 64.33);
  p.power = 1 - pulse(64.97, 65.23, 65.66, 65.94);
  p.mode += 40 * move(66.08, 66.65);
  p.ev += (360 / 21) * move(66.6, 67.09);
  p.tilt = 42 * pulse(69.57, 70.18, 75.91, 76.79);
  const spec = optics[lens];
  p.af = 1 - move(70.27, 70.6);
  p.focus = mix(p.focus, 0.84, move(70.41, 71.04));
  p.focus = mix(p.focus, 0.38, move(71.09, 72.13));
  p.wheel = 45 * move(69.03, 69.47);
  const button = (key: Keypad, at: number) => {
    if (t < at) return;
    p.readout = p.keypad = keys.indexOf(key);
    p.stroke = pulse(at, at + 0.127, at + 0.24, at + 0.388);
  };
  button('function', 67.15);
  button('info', 68.33);
  button('set', 68.97);
  button('play', 75.69);
  p.press = pulse(73.12, 73.44, 73.59, 73.84);
  p.curtain = pulse(73.34, 73.49, 73.58, 73.71);
  p.playback = Number(t >= exposureTime);
  const cues: Cue[] = [
    [lastAssemblyShot, 0, 0, 0, -47, 12.7, 188, 123],
    [41, 0, 0, 0, home.yaw, home.pitch, 188, 123],
    [42.95, 3, 0, 0, -60, 18, 170, 112],
    [44.33, 36, 0, -2, 72, 11, 57, 44],
    [45.12, 37, 0, 3, 63, 6, 58, 53],
    [45.93, 20, 0, 36, 81, 19, 160, 99],
    [47.34, 5, 0, 12, 75, 6, 110, 95],
    [48.54, -38, -31, -14, 169, -76, 60, 39],
    [49.37, -39, -31, -14, 176, -81, 55, 36],
    [49.84, -38, -41, -14, 181, -68, 83, 64],
    [49.84, -36, -43, -14, -19, -57, 84, 64],
    [50.45, -34, -44, -15, -26, -49, 93, 71],
    [51.49, -33, -53, -10, -28, -36, 98, 83],
    [52.57, -36, -47, -16, -13, -48, 94, 78],
    [53.7, -36, -32, -14, 11, -64, 91, 67],
    [55.19, 49, 0, -16, 79, 6, 58, 52],
    [56.5, 48, 0, -16, 85, 0, 40, 36],
    [57.64, 48, 2, -16, 104, 8, 63, 56],
    [57.7, 48, 2, -16, 108, 9, 66, 59],
    [57.7, -62, 4, -16, 238, 10, 75, 69],
    [58.78, -62, 5, -17, 269, 6, 62, 51],
    [59.75, -62, 5, -17, 275, 1, 42, 40],
    [60.96, -62, 8, -17, 267, 9, 76, 64],
    [61, -62, 8, -17, 265, 10, 78, 66],
    [61, 42, 20, -17, 449, 13, 68, 58],
    [61.98, 38, 25, -15, 422, 12, 77, 71],
    [63.33, 26, 41, -11, 386, 9, 68, 51],
    [64.4, 23, 30, -14, 400, 28, 100, 72],
    [64.5, 23, 30, -14, 401, 31, 103, 75],
    [64.5, -26, 34, -19, 193, 41, 88, 61],
    [65.43, -29, 34, -19, 207, 49, 71, 49],
    [66.5, -34, 35, -16, 224, 57, 72, 53],
    [67.45, -46, 33, -8, 262, 49, 61, 45],
    [68.34, -44, -3, -30, 189, 9, 63, 58],
    [69.39, -42, -6, -32, 181, 5, 58, 47],
    [70.32, -2, 0, -37, 158, 22, 136, 92],
    [71.29, 0, 0, spec.ring, 79, 16, spec.radius * 3.49, spec.radius * 2.6],
    [72.11, 0, 0, spec.ring, 49, 21, spec.radius * 3.23, spec.radius * 2.41],
    [73.04, -39, 34, -1, -34, 46, 54, 41],
    [73.78, -40, 35, 0, -45, 39, 48, 37],
    [74, -39, 35, 0, -49, 36, 51, 39],
    [74, 2, 2, -49, -157, 34, 135, 92],
    [74.91, 6, 6, -50, -175, 39, 109, 79],
    [76.04, 7, 5, -51, -180, 42, 77, 56],
    [76.99, 7, -2, -32, -183, 7, 84, 65],
    [78.45, -27, 35, -15, -132, 66, 52, 39],
    [79.33, -28, 35, -14, -69, 43, 42, 34],
    [80.56, 0, 0, spec.front, -14, 9, spec.radius * 1.91, spec.radius * 1.68],
    [81.14, 0, 0, spec.front, -9, 8, spec.radius * 1.62, spec.radius * 1.46],
    [82.93, 0, 5, spec.end * 0.4, home.yaw, home.pitch, 188, 123],
  ];
  // Coincident keyframes are a hard cut between opposite sides of the
  // product. Always pick the incoming view at the chapter boundary.
  let k = 1;
  while (k < cues.length - 1 && t >= cues[k][0]) k++;
  const a = cues[k - 1],
    b = cues[k],
    f = move(a[0], b[0]);
  const [, x, y, z, yaw, pitch, width, height] = a.map((v, i) => mix(v, b[i], f));
  const weight = pulse(42.92, 44.26, 81.16, 82.96);
  Object.assign(p, { yaw, pitch, roll: home.roll * (1 - weight) });
  return { target: [x, y, z], width, height, weight };
}
