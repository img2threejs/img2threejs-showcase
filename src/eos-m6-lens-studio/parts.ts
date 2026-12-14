/** The common coordinate system is in millimetres. Z=0 is the EF-M seat.
 * A positive Z translation always moves a lens away from the sensor. */
export const lenses = ['prime', 'kit', 'macro'] as const;
export type Lens = (typeof lenses)[number];
export type Assembly = Lens | 'camera';
export type Part =
  | 'body'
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
export type Point = [number, number, number];
export const groups: Record<Joint, Part> = {
  housing: 'body',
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
  'body',
  'grip',
  'lcd',
  'controls',
  'mount',
  'sensor',
  ...(lens === 'macro' ? ['adapter' as const, 'scale' as const] : lens === 'kit' ? ['zoom' as const] : []),
  'barrel',
  'focus',
  'front',
  'hood',
];
export const names: Record<Part, string> = {
  body: 'Camera body',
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
