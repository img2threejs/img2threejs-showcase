/** The common coordinate system is in millimetres. Z=0 is the EF-M seat.
 * A positive Z translation always moves a lens away from the sensor. */
export const lenses = ['prime', 'kit', 'macro'] as const;
export type Lens = (typeof lenses)[number];
export type Assembly = Lens | 'camera';
export type Part =
  | 'body'
  | 'battery'
  | 'microphone'
  | 'terminals'
  | 'flash'
  | 'power'
  | 'release'
  | 'switches'
  | 'electronics'
  | 'base'
  | 'grip'
  | 'lcd'
  | 'finder'
  | 'shoe'
  | 'dial'
  | 'exposure'
  | 'shutter'
  | 'controls'
  | 'mount'
  | 'sensor'
  | 'adapter'
  | 'barrel'
  | 'focus'
  | 'front'
  | 'hood'
  | 'zoom'
  | 'scale';
export type Joint =
  | 'housing'
  | 'rearPlate'
  | 'sole'
  | 'bay'
  | 'door'
  | 'latch'
  | 'cell'
  | 'card'
  | 'catch'
  | 'audio'
  | 'audioCap'
  | 'remote'
  | 'remoteCap'
  | 'wifi'
  | 'flashKey'
  | 'flashLeg'
  | 'flashArm'
  | 'flashHead'
  | 'flashBase'
  | 'power'
  | 'function'
  | 'release'
  | 'releaseRing'
  | 'eject'
  | 'dioptre'
  | 'ae'
  | 'af'
  | 'record'
  | 'info'
  | 'play'
  | 'menu'
  | 'set'
  | 'wheel'
  | 'board'
  | 'curtain'
  | 'lensKey'
  | 'afSwitch'
  | 'limiter'
  | 'zoomLock'
  | 'deck'
  | 'buttons'
  | 'screen'
  | 'grip'
  | 'finder'
  | 'shoe'
  | 'mode'
  | 'ev'
  | 'shutter'
  | 'shutterRing'
  | 'socket'
  | 'sensor'
  | 'adapter'
  | 'barrel'
  | 'tail'
  | 'ring'
  | 'zoom'
  | 'window'
  | 'crown'
  | 'front'
  | 'glass'
  | 'core'
  | 'hood';
export const keys = [
  'function',
  'wifi',
  'release',
  'eject',
  'ae',
  'af',
  'info',
  'record',
  'play',
  'menu',
  'set',
  'wheel',
  'lensKey',
  'flashKey',
] as const satisfies readonly Joint[];
export type Keypad = (typeof keys)[number];
export const keypad = (j: Joint): j is Keypad => (keys as readonly Joint[]).includes(j);
export const keyLabels: Record<Keypad, string> = {
  function: 'M-Fn',
  wifi: 'Wi-Fi',
  release: 'Release',
  eject: 'Unlock',
  ae: 'AE lock',
  af: 'AF frame',
  info: 'Info',
  record: 'Movie',
  play: 'Playback',
  menu: 'Menu',
  set: 'Q / SET',
  wheel: 'ISO',
  lensKey: 'EF catch',
  flashKey: 'Flash',
};
export type Point = [number, number, number];
export const groups: Record<Joint, Part> = {
  housing: 'body',
  rearPlate: 'body',
  sole: 'base',
  bay: 'battery',
  door: 'battery',
  latch: 'battery',
  cell: 'battery',
  card: 'battery',
  catch: 'battery',
  audio: 'microphone',
  audioCap: 'microphone',
  remote: 'terminals',
  remoteCap: 'terminals',
  wifi: 'terminals',
  flashKey: 'flash',
  flashLeg: 'flash',
  flashArm: 'flash',
  flashHead: 'flash',
  flashBase: 'flash',
  power: 'power',
  function: 'power',
  release: 'release',
  releaseRing: 'release',
  eject: 'finder',
  dioptre: 'finder',
  ae: 'controls',
  af: 'controls',
  record: 'controls',
  info: 'controls',
  play: 'controls',
  menu: 'controls',
  set: 'controls',
  wheel: 'controls',
  board: 'electronics',
  curtain: 'electronics',
  lensKey: 'adapter',
  afSwitch: 'switches',
  limiter: 'switches',
  zoomLock: 'zoom',
  deck: 'body',
  buttons: 'controls',
  grip: 'grip',
  screen: 'lcd',
  finder: 'finder',
  shoe: 'shoe',
  mode: 'dial',
  ev: 'exposure',
  shutter: 'shutter',
  shutterRing: 'shutter',
  socket: 'mount',
  sensor: 'sensor',
  adapter: 'adapter',
  barrel: 'barrel',
  tail: 'barrel',
  ring: 'focus',
  zoom: 'zoom',
  window: 'scale',
  crown: 'barrel',
  front: 'front',
  glass: 'front',
  core: 'front',
  hood: 'hood',
};
export interface LensSpec {
  name: string;
  label: string;
  focal: number;
  aperture: number;
  filter: number;
  radius: number;
  length: number;
  extension: number;
  adapter: number;
  end: number;
  front: number;
  ring: number;
  ringRadius: number;
  glassRadius: number;
  gap: number;
  hoodDepth: number;
  hoodRadius: number;
  minFocus: number;
}
export const optics: Record<Lens, LensSpec> = {
  prime: {
    name: 'EF-M 22mm f/2 STM',
    label: '22mm',
    focal: 22,
    aperture: 2,
    filter: 43,
    radius: 30.45,
    length: 23.7,
    extension: 0,
    adapter: 0,
    end: 23.7,
    front: 22.6,
    ring: 18.45,
    ringRadius: 30.45,
    glassRadius: 7.75,
    gap: 52,
    hoodDepth: 10.8,
    hoodRadius: 26.9,
    minFocus: 0.15,
  },
  kit: {
    name: 'EF-M 15–45mm f/3.5–6.3 IS STM',
    label: '15–45mm',
    focal: 15,
    aperture: 3.5,
    filter: 49,
    radius: 30.45,
    length: 44.5,
    extension: 20.87,
    adapter: 0,
    end: 65.37,
    front: 64.1,
    ring: 39.7,
    ringRadius: 30.45,
    glassRadius: 13.6,
    gap: 58,
    hoodDepth: 21.3,
    hoodRadius: 35.2,
    minFocus: 0.25,
  },
  macro: {
    name: 'EF 180mm f/3.5L Macro USM',
    label: '180mm',
    focal: 180,
    aperture: 3.5,
    filter: 72,
    radius: 41.25,
    length: 186.6,
    extension: 0,
    adapter: 26,
    end: 212.6,
    front: 209.76,
    ring: 132.14,
    ringRadius: 39.2,
    glassRadius: 28.965,
    gap: 83,
    hoodDepth: 71,
    hoodRadius: 47.2,
    minFocus: 0.48,
  },
};
export const FLANGE = 18,
  DEG = Math.PI / 180;
export const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (x: number) => {
  const t = clamp(x);
  return t * t * (3 - 2 * t);
};
export const ease = (x: number) => {
  const t = clamp(x);
  return t * t * t * (t * (t * 6 - 15) + 10);
};
export const between = (x: number, a: number, b: number) => clamp((x - a) / (b - a));
export const allParts = (lens: Lens): Part[] => [
  'finder',
  'shoe',
  'dial',
  'exposure',
  'shutter',
  'power',
  'flash',
  'battery',
  'base',
  'microphone',
  'terminals',
  'release',
  'electronics',
  'body',
  'grip',
  'lcd',
  'controls',
  'mount',
  'sensor',
  ...(lens === 'macro'
    ? ['adapter' as const, 'scale' as const, 'switches' as const]
    : lens === 'kit'
      ? ['zoom' as const]
      : []),
  'barrel',
  'focus',
  'front',
  'hood',
];
export const names: Record<Part, string> = {
  body: 'Camera body',
  base: 'Base & fasteners',
  battery: 'Battery & card',
  microphone: 'Mic & USB',
  terminals: 'HDMI & remote',
  flash: 'Pop-up flash',
  power: 'Power & M-Fn',
  release: 'Lens release',
  electronics: 'Main board',
  switches: 'Focus switches',
  grip: 'Grip',
  lcd: 'Tilting display',
  finder: 'Electronic viewfinder',
  shoe: 'Hot shoe',
  dial: 'Mode dial',
  exposure: 'Exposure dial',
  shutter: 'Shutter button',
  controls: 'Rear controls',
  mount: 'EF-M mount',
  sensor: 'Image sensor',
  adapter: 'Mount adapter',
  barrel: 'Lens barrel',
  focus: 'Focus ring',
  front: 'Front element',
  hood: 'Lens hood',
  zoom: 'Zoom ring',
  scale: 'Distance scale',
};
export function editorial(key: number, finish: number): [Assembly, Joint] {
  // The rolled rubber panel shares the outer shell's key. Its own surface
  // follows the front cheek and wraps around the shutter side of the case.
  if (key === 5 || key === 191 || (key >= 206 && key <= 213)) return ['camera', 'rearPlate'];
  if (key === 101) return ['camera', 'function'];
  if (key >= 152 && key <= 157) return ['camera', 'power'];
  if (key >= 170 && key <= 175) return ['camera', 'flashKey'];
  if (key === 268) return ['camera', 'release'];
  if (key === 266 || key === 267) return ['camera', 'releaseRing'];
  if (key === 324 || key === 325) return ['camera', 'dioptre'];
  if (key === 316 || key === 317) return ['camera', 'eject'];
  if (key === 194 || key === 219) return ['camera', 'info'];
  if (key === 195 || key === 221) return ['camera', 'menu'];
  if (key === 217 || key === 224) return ['camera', 'record'];
  if (key === 223 || key === 254) return ['camera', 'play'];
  if (key === 245 || key === 198 || key === 199) return ['camera', 'set'];
  if (key === 197 || (key >= 240 && key <= 244) || (key >= 246 && key <= 253) || (key >= 255 && key <= 262))
    return ['camera', 'wheel'];
  if (key === 355 || key === 354) return ['kit', 'zoomLock'];
  if (key >= 455 && key <= 461) return ['macro', 'lensKey'];
  if (key >= 519 && key <= 522) return ['macro', 'afSwitch'];
  if (key >= 524 && key <= 527) return ['macro', 'limiter'];
  if (key === 0 && finish === 2) return ['camera', 'grip'];
  if (key < 83) return ['camera', key === 2 || key === 1 ? 'deck' : 'housing'];
  if (key < 158) {
    if (key < 88 || (key >= 129 && key < 150)) return ['camera', 'ev'];
    if (key <= 92 || (key >= 120 && key <= 128)) return ['camera', 'mode'];
    if (key === 98) return ['camera', 'shutter'];
    if (key <= 97) return ['camera', 'shutterRing'];
    if (key >= 105 && key <= 119) return ['camera', 'shoe'];
    return ['camera', 'deck'];
  }
  if (key < 191) return ['camera', 'housing'];
  if (key < 263) {
    if (key === 192 || (key >= 202 && key <= 205) || key === 214 || key === 215)
      return ['camera', 'screen'];
    if (key === 191 || (key >= 206 && key <= 213)) return ['camera', 'housing'];
    return ['camera', 'buttons'];
  }
  if (key < 271) return ['camera', key === 269 ? 'deck' : key >= 266 && key <= 268 ? 'socket' : 'housing'];
  if (key < 311) return ['camera', key >= 303 && key <= 306 ? 'sensor' : 'socket'];
  if (key < 334) return ['camera', 'finder'];
  if (key < 413) {
    if (
      (key >= 341 && key <= 343) ||
      (key >= 353 && key <= 355) ||
      (key >= 405 && key <= 410) ||
      key === 412
    )
      return ['kit', 'zoom'];
    if (key >= 345 && key <= 347) return ['kit', 'ring'];
    if (key < 356 || key >= 403) return ['kit', 'barrel'];
    if (key < 365 || key === 400 || key === 401) return ['kit', 'crown'];
    if (key === 382) return ['kit', 'glass'];
    if (key >= 375 && key <= 390) return ['kit', 'core'];
    return ['kit', 'front'];
  }
  if (key < 462) return ['macro', 'adapter'];
  if ((key >= 490 && key <= 527 && key !== 498) || (key >= 554 && key <= 563)) return ['macro', 'tail'];
  if (key === 477) return ['macro', 'glass'];
  if (key === 498 || key === 488) return ['macro', 'ring'];
  if (key >= 464 && key < 477) return ['macro', 'front'];
  if ((key >= 528 && key <= 534) || (key >= 543 && key <= 553)) return ['macro', 'window'];
  if (key >= 564) return ['macro', 'core'];
  return ['macro', 'barrel'];
}
export const evPivot: Point = [-46.39, 0, -21.05],
  modePivot: Point = [-24.85, 0, -16.94],
  hinge: Point = [7.48, 26, -29.79];
